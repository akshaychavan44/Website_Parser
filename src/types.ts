import type { ScreenId } from './screens';

export const CATEGORY_IDS = ['links', 'use', 'errors', 'mobile', 'design', 'speed', 'security', 'accessibility'] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

/** A bug is something anyone can see or check. A tip is good practice, and never shown as a bug. */
export type Kind = 'bug' | 'tip';

export type Severity = 'high' | 'medium' | 'low';

/** One spot where a problem was found. */
export interface Place {
  /** e.g. `Button "Buy now"`, or a file address or setting. */
  what: string;
  /** e.g. `In the top menu`. Missing for things that are not on the page itself. */
  where?: string;
  /** The exact fact behind the problem, e.g. the hidden name or the error number. */
  detail?: string;
  selector?: string;
  /** Screen sizes where it goes wrong. Missing for problems that do not depend on the size. */
  screens?: ScreenId[];
}

export interface ScreenResult {
  id: ScreenId;
  /** null when the size could not be checked, which must never be shown as a pass. */
  problems: number | null;
}

export interface Issue {
  id: string;
  kind: Kind;
  title: string;
  /** Why it matters, in plain words. */
  why: string;
  fix: string;
  severity: Severity;
  /** Points taken off the category's 100. */
  penalty: number;
  count: number;
  /** The first few spots; `count` is the full number. */
  places: Place[];
}

export interface CategoryResult {
  id: CategoryId;
  /** null means it could not be measured, which must never be shown as a pass. */
  score: number | null;
  issues: Issue[];
  note?: string;
  screens?: ScreenResult[];
}

/** Link address -> HTTP status; 0 means the check gave no answer. */
export type LinkStatuses = Record<string, number>;

export interface PageReport {
  url: string;
  /** HTTP status the page was served with; 0 when Chrome does not say. */
  status: number;
  overall: number | null;
  categories: CategoryResult[];
  links: string[];
  linkStatuses: LinkStatuses;
}

export interface IssuePage {
  url: string;
  count: number;
  places: Place[];
}

export interface ReportIssue extends Omit<Issue, 'places'> {
  pages: IssuePage[];
}

export interface ReportCategory extends Omit<CategoryResult, 'issues'> {
  issues: ReportIssue[];
}

export interface Report {
  scope: 'page' | 'site';
  url: string;
  overall: number | null;
  categories: ReportCategory[];
  pagesChecked: number;
  pagesSkipped: number;
  stoppedEarly: boolean;
}

export interface ScanOptions {
  knownLinks?: LinkStatuses;
  /** What to press. The top and bottom are shared by all pages, so a website scan tries them only on the first. */
  press?: 'everything' | 'main-part' | 'nothing';
}

export type PanelToWorker =
  | { type: 'start'; firstPage: PageReport }
  | { type: 'stop' }
  | { type: 'ping' };

export type WorkerToPanel =
  | { type: 'progress'; current: number; total: number; url: string }
  | { type: 'done'; report: Report }
  | { type: 'failed'; message: string };

export interface PageError {
  message: string;
  file: string;
  line: number;
}

export const READ_ERRORS = 'webaudit-read-errors';
export const SEND_ERRORS = 'webaudit-send-errors';
export const SITE_SCAN_PORT = 'site-scan';
export const REQUEST_ACCESS = 'request-site-access';
export const CAPTURE = 'capture-page';
export const OPEN_REPORT = 'open-report';
export const SAVE_SCAN = 'save-scan';
export const OPEN_DASHBOARD = 'open-dashboard';

/** `id` is null when nothing is kept on purpose, as in a private window. */
export type SaveAnswer = { id: number | null } | { error: string };
/** Start of the name a report is stored under until Chrome is closed. */
export const REPORT_KEY = 'report-';

export interface CaptureRequest {
  type: typeof CAPTURE;
  format: 'png' | 'jpeg';
  /** Part of the window to keep, in page pixels. Needs `viewWidth` to match them to the picture. */
  area?: { x: number; y: number; width: number; height: number };
  viewWidth?: number;
}

export interface CaptureAnswer {
  picture?: string;
  error?: string;
}

export const PANEL_TAG = 'webaudit-panel';

export const START_GUARD = 'webaudit-start-guard';
/** Marks the hidden copy that buttons are tried in; its value becomes GUARD_READY once pressing is safe. */
export const GUARD_MARK = 'data-webaudit-guard';
export const GUARD_READY = 'ready';
export const USE_EVENT = 'webaudit-use';

/** What the guard saw happen in the hidden copy. */
export type UseSignal =
  /** The website used something that still works in the copy. */
  | { kind: 'acted' }
  /** The website used something that is not allowed in the copy. */
  | { kind: 'stopped' }
  /** The address is missing when it was a form. */
  | { kind: 'moved'; url: string | null }
  | { kind: 'crash'; error: PageError };
