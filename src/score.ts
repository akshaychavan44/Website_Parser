import type { CategoryResult, Issue, Place } from './types';

const MAX_PLACES = 8;

/** The first occurrence costs the most; repeats add a little, up to `max`. */
export function repeatedPenalty(base: number, count: number, max: number): number {
  if (count <= 0) return 0;
  return Math.min(max, Math.round(base + (count - 1) * base * 0.15));
}

/** Tips alone can never push a score below "good": orange and red always mean a real bug. */
const MAX_LOST_TO_TIPS = 20;

export function scoreFromIssues(issues: Pick<Issue, 'penalty' | 'kind'>[]): number {
  const lost = (kind: Issue['kind']) =>
    issues.filter((issue) => issue.kind === kind).reduce((sum, issue) => sum + issue.penalty, 0);
  return Math.max(0, Math.round(100 - lost('bug') - Math.min(MAX_LOST_TO_TIPS, lost('tip'))));
}

/** Averages only what was measured; null when nothing was. */
export function average(scores: (number | null)[]): number | null {
  const measured = scores.filter((score): score is number => score !== null);
  if (measured.length === 0) return null;
  return Math.round(measured.reduce((sum, score) => sum + score, 0) / measured.length);
}

export function overallScore(categories: Pick<CategoryResult, 'score'>[]): number | null {
  return average(categories.map((category) => category.score));
}

export type Rating = 'good' | 'fair' | 'poor' | 'unknown';

export function rate(score: number | null): Rating {
  if (score === null) return 'unknown';
  if (score >= 80) return 'good';
  return score >= 50 ? 'fair' : 'poor';
}

type IssueInput = Omit<Issue, 'count' | 'places'> & { count?: number; places?: (Place | string)[] };

export function issue(input: IssueInput): Issue {
  const places = [...new Set(input.places ?? [])]
    .slice(0, MAX_PLACES)
    .map((place) => (typeof place === 'string' ? { what: place } : place));
  return { ...input, count: input.count ?? 1, places };
}
