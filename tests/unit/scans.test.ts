import { describe, expect, it } from 'vitest';
import { compareReports, groupByWebsite, isSameScoring, previousOf, readBackup, summarize, writeBackup, type ScanSummary } from '../../src/history/scans';
import type { Report, ReportCategory } from '../../src/types';

const bug = (id: string, kind: 'bug' | 'tip' = 'bug') => ({
  id, kind, title: `Title of ${id}`, why: 'w', fix: 'f', severity: 'high' as const, penalty: 5, count: 1,
  pages: [{ url: 'https://www.lace.example/', count: 1, places: [{ what: 'Link', selector: 'a' }] }],
});
const links = (score: number | null, ...ids: string[]): ReportCategory => ({ id: 'links', score, issues: ids.map((id) => bug(id)) });
const report = (categories: ReportCategory[], more: Partial<Report> = {}): Report => ({
  scope: 'page', url: 'https://www.lace.example/', overall: 80, categories, pagesChecked: 1, pagesSkipped: 0, stoppedEarly: false, ...more,
});
const scan = (id: number, more: Partial<ScanSummary> = {}): ScanSummary => ({
  id, site: 'lace.example', url: 'https://lace.example/', scope: 'page', savedAt: id * 1000, overall: 80, bugs: 1, pagesChecked: 1, ...more,
});

it('counts real bugs only', () => {
  const summary = summarize(report([{ id: 'links', score: 80, issues: [bug('a'), bug('b', 'tip')] }]), 5);
  expect(summary).toMatchObject({ site: 'lace.example', bugs: 1, savedAt: 5 });
});

it('compares a scan only with an earlier one of the same kind and page', () => {
  const scans = [scan(1), scan(2, { scope: 'site' }), scan(3, { url: 'https://lace.example/other' }), scan(4, { url: 'https://lace.example/#top' }), scan(5)];
  expect(previousOf(scan(4, { url: 'https://lace.example/#top' }), scans)?.id).toBe(1);
  expect(previousOf(scan(2, { scope: 'site' }), scans)).toBeUndefined();
  expect(previousOf(scan(1), scans)).toBeUndefined();
});

it('lists each website once, the last scanned first', () => {
  const sites = groupByWebsite([scan(1), scan(2, { site: 'silk.example' }), scan(3)]);
  expect(sites.map(({ site, latest, previous, scans }) => [site, latest.id, previous?.id, scans])).toEqual([
    ['lace.example', 3, 1, 2], ['silk.example', 2, undefined, 1],
  ]);
});

it('does not compare scores that were worked out differently', () => {
  expect(summarize(report([], { rules: 2 }), 5).rules).toBe(2);
  expect(isSameScoring(scan(1), scan(2))).toBe(true);
  expect(isSameScoring(scan(1), scan(2, { rules: 2 }))).toBe(false);
});

describe('what changed', () => {
  it('names new and missing bugs', () => {
    expect(compareReports(report([links(80, 'a', 'b')]), report([links(80, 'b', 'c')]))).toEqual({ added: ['Title of a'], gone: ['Title of c'] });
  });
  it('claims nothing about areas that were not measured both times', () => {
    expect(compareReports(report([links(null)]), report([links(80, 'c')]))).toEqual({ added: [], gone: [] });
    expect(compareReports(report([links(80, 'c')]), report([links(null)]))).toEqual({ added: [], gone: [] });
  });
  it('does not call a bug gone when the scan was stopped early', () => {
    expect(compareReports(report([links(100)], { stoppedEarly: true }), report([links(80, 'c')])).gone).toEqual([]);
  });
});

describe('backup files', () => {
  const scans = [{ savedAt: 5, report: report([{ ...links(80, 'a'), note: 'n', screens: [{ id: 'phone', problems: null }] }]) }];
  it('reads back what was written', () => expect(readBackup(writeBackup(scans))).toEqual(scans));
  it('keeps the newer details too', () => {
    const [category] = [links(80, 'a')];
    const [found] = category?.issues ?? [];
    if (!category || !found) throw new Error('No bug');
    Object.assign(found, { developer: 'Set the address.' });
    Object.assign(found.pages[0]?.places[0] ?? {}, { text: 'import Script' });
    const newer = [{ savedAt: 6, report: report([category], { rules: 2 }) }];
    expect(readBackup(writeBackup(newer))).toEqual(newer);
    expect(readBackup(writeBackup(newer).replace('"Set the address."', '5'))).toBeNull();
  });
  it.each([
    ['other text', 'hello'],
    ['another JSON file', '{"scans":[]}'],
    ['a missing part', writeBackup(scans).replace('"pagesChecked":1,', '')],
    ['a dangerous link', writeBackup(scans).replace('https://www.lace.example/', 'javascript:alert(1)')],
    ['a dangerous link in a bug', writeBackup(scans).replace('"pages":[{"url":"https://www.lace.example/"', '"pages":[{"url":"javascript:alert(1)"')],
    ['an impossible score', writeBackup(scans).replace('"overall":80', '"overall":800')],
  ])('refuses %s', (_, text) => {
    expect(text).not.toBe(writeBackup(scans));
    expect(readBackup(text)).toBeNull();
  });
});
