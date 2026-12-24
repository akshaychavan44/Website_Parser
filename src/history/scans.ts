import { realBugs } from '../company-report';
import { CATEGORY_IDS, type Report } from '../types';

/** The short facts about one scan, enough for the list of websites. */
export interface ScanSummary {
  id: number;
  site: string;
  url: string;
  scope: Report['scope'];
  /** Milliseconds, so scans sort easily. */
  savedAt: number;
  overall: number | null;
  bugs: number;
  pagesChecked: number;
  /** See `Report`. Scores are only compared when this is the same. */
  rules?: number;
}

export interface Website {
  site: string;
  latest: ScanSummary;
  /** The scan before it of the same page or the whole website; others cannot be compared fairly. */
  previous: ScanSummary | undefined;
  scans: number;
}

export interface Changes {
  /** Titles of bugs that were not there before. */
  added: string[];
  /** Titles of bugs that are no longer found. */
  gone: string[];
}

export const siteName = (url: string): string => new URL(url).host.replace(/^www\./, '');

export function summarize(report: Report, savedAt: number): Omit<ScanSummary, 'id'> {
  return {
    site: siteName(report.url), url: report.url, scope: report.scope, savedAt,
    overall: report.overall, bugs: realBugs(report).length, pagesChecked: report.pagesChecked,
    ...(report.rules === undefined ? {} : { rules: report.rules }),
  };
}

/** Older scans were scored by other rules, so a higher or lower score says nothing about the website. */
export const isSameScoring = (a: ScanSummary, b: ScanSummary): boolean => (a.rules ?? 1) === (b.rules ?? 1);

const newestFirst = (a: ScanSummary, b: ScanSummary) => b.savedAt - a.savedAt || b.id - a.id;
const page = (url: string) => url.split('#')[0];

export function previousOf(scan: ScanSummary, scans: ScanSummary[]): ScanSummary | undefined {
  return scans.filter((other) => newestFirst(scan, other) < 0 && other.site === scan.site && other.scope === scan.scope &&
    (scan.scope === 'site' || page(other.url) === page(scan.url))).sort(newestFirst)[0];
}

export function groupByWebsite(scans: ScanSummary[]): Website[] {
  const sites = Map.groupBy([...scans].sort(newestFirst), ({ site }) => site);
  return [...sites].flatMap(([site, own]) => {
    const [latest] = own;
    return latest ? [{ site, latest, previous: previousOf(latest, own), scans: own.length }] : [];
  });
}

export function compareReports(now: Report, before: Report): Changes {
  const titles = (report: Report, other: Report) => new Map(report.categories
    // An area that was not measured in both scans says nothing about what changed.
    .filter(({ id }) => other.categories.find((category) => category.id === id)?.score != null)
    .flatMap(({ score, issues }) => (score === null ? [] : issues))
    .filter(({ kind }) => kind === 'bug').map(({ id, title }) => [id, title]));
  const current = titles(now, before);
  const earlier = titles(before, now);
  const missing = (from: Map<string, string>, to: Map<string, string>) => [...from].filter(([id]) => !to.has(id)).map(([, title]) => title);
  // A scan that was stopped early did not look everywhere.
  return { added: before.stoppedEarly ? [] : missing(current, earlier), gone: now.stoppedEarly ? [] : missing(earlier, current) };
}

// ---- Backup files -----------------------------------------------------------

const BACKUP_NAME = 'webaudit-ai-backup';

export interface SavedScan { savedAt: number; report: Report }

export const writeBackup = (scans: SavedScan[]): string => JSON.stringify({ kind: BACKUP_NAME, version: 1, scans });

type Fields = Record<string, unknown>;
const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isOptional = (value: unknown, check: (value: unknown) => boolean) => value === undefined || check(value);
const isListOf = (value: unknown, check: (item: unknown) => boolean) => Array.isArray(value) && value.every(check);
const isScore = (value: unknown) => value === null || (isCount(value) && value <= 100);
const SCREEN_IDS = /^(?:small-phone|phone|large-phone|tablet|laptop|desktop)$/;
const isScreenId = (value: unknown) => isText(value) && SCREEN_IDS.test(value);

/** Only web pages: a changed file must not be able to put any other kind of link on the page. */
const isWebAddress = (value: unknown) => isText(value) && URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);

const isPlace = (value: unknown) => isObject(value) && isText(value.what) && isOptional(value.where, isText) &&
  isOptional(value.detail, isText) && isOptional(value.selector, isText) && isOptional(value.text, isText) && isOptional(value.screens, (ids) => isListOf(ids, isScreenId));
const isIssuePage = (value: unknown) => isObject(value) && isWebAddress(value.url) && isCount(value.count) && isListOf(value.places, isPlace);
const isIssue = (value: unknown) => isObject(value) && [value.id, value.title, value.why, value.fix].every(isText) && isOptional(value.developer, isText) &&
  (value.kind === 'bug' || value.kind === 'tip') && /^(?:high|medium|low)$/.test(String(value.severity)) &&
  isCount(value.penalty) && isCount(value.count) && isListOf(value.pages, isIssuePage);
const isScreen = (value: unknown) => isObject(value) && isScreenId(value.id) && (value.problems === null || isCount(value.problems));
const isCategory = (value: unknown) => isObject(value) && (CATEGORY_IDS as readonly unknown[]).includes(value.id) && isScore(value.score) &&
  isListOf(value.issues, isIssue) && isOptional(value.note, isText) && isOptional(value.screens, (screens) => isListOf(screens, isScreen));

const isReport = (value: unknown): value is Report => isObject(value) && (value.scope === 'page' || value.scope === 'site') &&
  isWebAddress(value.url) && isScore(value.overall) && isListOf(value.categories, isCategory) && isCount(value.pagesChecked) &&
  isCount(value.pagesSkipped) && typeof value.stoppedEarly === 'boolean' && isOptional(value.rules, isCount);

/** null when the file is not a complete backup, so nothing is half restored. */
export function readBackup(text: string): SavedScan[] | null {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(file) || file.kind !== BACKUP_NAME || file.version !== 1 || !Array.isArray(file.scans)) return null;
  const scans = file.scans.flatMap((scan: unknown) =>
    (isObject(scan) && isCount(scan.savedAt) && isReport(scan.report) ? [{ savedAt: scan.savedAt, report: scan.report }] : []));
  return scans.length === file.scans.length ? scans : null;
}
