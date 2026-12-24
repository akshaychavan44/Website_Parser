import { average, overallScore, SCORE_RULES } from './score';
import { SCREENS } from './screens';
import {
  CATEGORY_IDS,
  type PageReport, type Report, type ReportCategory, type ReportIssue, type ScreenResult,
} from './types';

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

function bySeverity(a: ReportIssue, b: ReportIssue): number {
  return (
    Number(a.kind === 'tip') - Number(b.kind === 'tip') ||
    SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
    b.pages.length - a.pages.length ||
    b.penalty - a.penalty
  );
}

function mergeScreens(results: ScreenResult[]): ScreenResult[] {
  return SCREENS.flatMap(({ id }) => {
    const own = results.filter((result) => result.id === id);
    if (own.length === 0) return [];
    const known = own.flatMap(({ problems }) => (problems === null ? [] : [problems]));
    const total = known.reduce((sum, problems) => sum + problems, 0);
    // One unchecked page is enough to stop calling the size fine.
    return [{ id, problems: total === 0 && known.length < own.length ? null : total }];
  });
}

function mergeCategory(id: (typeof CATEGORY_IDS)[number], pages: PageReport[]): ReportCategory {
  const merged = new Map<string, ReportIssue>();
  const scores: (number | null)[] = [];
  let note: string | undefined;
  let needsReopening = false;

  for (const page of pages) {
    const category = page.categories.find((candidate) => candidate.id === id);
    scores.push(category?.score ?? null);
    note ??= category?.note;
    needsReopening ||= category?.needsReopening ?? false;
    for (const { places, ...found } of category?.issues ?? []) {
      const onPage = { url: page.url, count: found.count, places };
      const key = `${found.kind}:${found.id}`;
      const existing = merged.get(key);
      if (!existing) {
        merged.set(key, { ...found, pages: [onPage] });
        continue;
      }
      existing.count += found.count;
      existing.penalty = Math.max(existing.penalty, found.penalty);
      if (SEVERITY_ORDER[found.severity] < SEVERITY_ORDER[existing.severity]) existing.severity = found.severity;
      existing.pages.push(onPage);
    }
  }

  const screens = mergeScreens(pages.flatMap((page) => page.categories.find((candidate) => candidate.id === id)?.screens ?? []));
  return {
    id, score: average(scores), issues: [...merged.values()].sort(bySeverity), note,
    ...(screens.length > 0 ? { screens } : {}),
    ...(needsReopening ? { needsReopening } : {}),
  };
}

export function buildReport(
  scope: Report['scope'],
  pages: PageReport[],
  extra: { pagesSkipped?: number; stoppedEarly?: boolean } = {},
): Report {
  const categories = CATEGORY_IDS.map((id) => mergeCategory(id, pages));
  return {
    scope,
    url: pages[0]?.url ?? '',
    overall: overallScore(categories),
    categories,
    pagesChecked: pages.length,
    pagesSkipped: extra.pagesSkipped ?? 0,
    stoppedEarly: extra.stoppedEarly ?? false,
    rules: SCORE_RULES,
  };
}
