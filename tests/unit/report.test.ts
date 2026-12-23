import { describe, expect, it } from 'vitest';
import { buildReport } from '../../src/report';
import { issue } from '../../src/score';
import { CATEGORY_IDS, type Issue, type PageReport } from '../../src/types';

function page(url: string, linkScore: number | null, issues: Issue[] = []): PageReport {
  return {
    url, status: 200, overall: null, links: [], linkStatuses: {},
    categories: CATEGORY_IDS.map((id) => (id === 'links' ? { id, score: linkScore, issues } : { id, score: 100, issues: [] })),
  };
}
const found = (count: number, severity: Issue['severity'], id = 'broken-links') =>
  issue({ id, title: id, why: '', fix: '', kind: 'bug', severity, penalty: 10, count, places: [`${id}-${count}`] });

describe('buildReport', () => {
  it('joins the same problem from several pages', () => {
    const report = buildReport('site', [page('https://a.example/', 60, [found(2, 'low')]), page('https://a.example/b', 80, [found(3, 'high')])]);
    const links = report.categories.find((category) => category.id === 'links');
    expect(links?.score).toBe(70);
    expect(links?.issues).toHaveLength(1);
    expect(links?.issues[0]).toMatchObject({
      count: 5, severity: 'high', 
      pages: [
        { url: 'https://a.example/', count: 2, places: [{ what: 'broken-links-2' }] },
        { url: 'https://a.example/b', count: 3, places: [{ what: 'broken-links-3' }] },
      ],
    });
    expect(report.overall).toBe(96); // 70 and seven areas at 100
  });

  it('puts the most serious problems first', () => {
    const report = buildReport('page', [page('https://a.example/', 60, [found(1, 'low', 'x'), found(1, 'high', 'y')])]);
    expect(report.categories.find((category) => category.id === 'links')?.issues.map(({ id }) => id)).toEqual(['y', 'x']);
  });

  it('keeps an unmeasured area unmeasured', () => {
    const report = buildReport('page', [page('https://a.example/', null)]);
    expect(report.categories.find((category) => category.id === 'links')?.score).toBeNull();
    expect(report.overall).toBe(100);
  });
});
