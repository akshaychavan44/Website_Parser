import { describe, expect, it } from 'vitest';
import { buildCompanyReport, buildMessage } from '../../src/company-report';
import { buildReport } from '../../src/report';
import { issue } from '../../src/score';
import { screenNames } from '../../src/screens';
import type { Issue, PageReport, ScreenResult } from '../../src/types';

const make = (id: string, kind: Issue['kind'], severity: Issue['severity']) =>
  issue({ id, kind, severity, title: `Problem ${id}`, why: '', fix: '', penalty: 10, places: [{ what: 'Button', screens: ['phone'] }] });
const page = (url: string, issues: Issue[], screens?: ScreenResult[]): PageReport => ({
  url, status: 200, overall: 90, links: [], linkStatuses: {},
  categories: [{ id: 'mobile', score: 90, issues, ...(screens ? { screens } : {}) }],
});
const report = buildReport('site', [
  page('https://www.shop.example/', [make('small', 'bug', 'low'), make('tip', 'tip', 'high'), make('big', 'bug', 'high')]),
  page('https://www.shop.example/about', [make('big', 'bug', 'high')]),
]);

describe('company report', () => {
  const made = buildCompanyReport(report, new Map([['big', 'data:x']]), new Date('2026-12-22'));

  it('lists real bugs only, most serious first, with their pictures', () => {
    expect(made.site).toBe('shop.example');
    expect(made.bugs.map(({ id, picture }) => [id, picture])).toEqual([['big', 'data:x'], ['small', undefined]]);
  });

  it('writes a message with the top bugs and the sender', () => {
    const message = buildMessage(made, { name: 'Asha', details: 'asha@studio.example' });
    expect(message).toContain('Hello shop.example team,');
    expect(message).toContain('1. Problem big, on 2 pages (phone)');
    expect(message).toContain('2. Problem small, on the home page (phone)');
    expect(message.endsWith('Asha\nasha@studio.example')).toBe(true);
  });

  it('mentions at most three bugs and says how many more there are', () => {
    const bugs = Array.from({ length: 5 }, (_, index) => ({ ...made.bugs[0]!, id: `${index}` }));
    const message = buildMessage({ site: 'a.example', bugs }, { name: '', details: '' });
    expect(message).toContain('these and 2 more');
    expect(message).not.toContain('4. ');
    expect(message).toContain('[Your name]');
  });
});

describe('screen results', () => {
  it('never calls a size fine when one page could not be checked', () => {
    const merged = buildReport('site', [
      page('https://a.example/', [], [{ id: 'phone', problems: 0 }, { id: 'tablet', problems: 2 }]),
      page('https://a.example/b', [], [{ id: 'phone', problems: null }, { id: 'tablet', problems: null }]),
    ]).categories.find(({ id }) => id === 'mobile');
    expect(merged?.screens).toEqual([{ id: 'phone', problems: null }, { id: 'tablet', problems: 2 }]);
  });

  it('names the sizes in plain words', () => {
    expect(screenNames(['tablet', 'phone'])).toBe('phone, tablet');
    expect(screenNames(['small-phone', 'phone', 'large-phone', 'tablet', 'laptop', 'desktop'])).toBe('every screen size');
  });
});
