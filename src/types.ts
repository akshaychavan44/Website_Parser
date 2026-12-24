import type { LayoutProblem } from './scanner/layout';
import type { CompanyReport } from './company-report';
import type { Box, Picture } from './picture';
import type { ScreenId } from './screens';

export const CATEGORY_IDS = ['links', 'use', 'errors', 'mobile', 'design', 'speed', 'security', 'accessibility'] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

/** A bug is a real problem that was proven. A tip is a small suggestion, kept apart and never part of the score. */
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
  /** The first words of a line that lies directly inside a big item, such as the page itself. Then only that line is meant. */
  text?: string;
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
  /** For a bug: what visitors see. For a tip: why it matters. Always in words that anyone understands. */
  why: string;
  /** For a bug: what the owner of the website can do or ask for, without technical words. */
  fix: string;
  /** The technical fix. Missing for tips, and in scans saved before it existed. */
  developer?: string;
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
  /** The rest of this check needs the page to be opened again. */
  needsReopening?: boolean;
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
  /** Which way of scoring was used, as scores can only be compared when it is the same. Missing in the oldest scans. */
  rules?: number;
}

export interface ScanOptions {
  knownLinks?: LinkStatuses;
  /** What to press. The top and bottom are shared by all pages, so a website scan tries them only on the first. */
  press?: 'everything' | 'main-part';
  /** Only looks for errors that happened while the page opened. */
  onlyErrors?: boolean;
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
export const FIND_ERRORS = 'find-page-errors';
/** null when Chrome has no permission to open the website by itself. */
export type ErrorsAnswer = CategoryResult | null;
export const ALLOW_COPY = 'allow-hidden-copy';
export interface AllowCopyRequest { type: typeof ALLOW_COPY; isAllowed: boolean }

export const CHECK_PHONES = 'check-phones';
export interface CheckPhonesRequest { type: typeof CHECK_PHONES; url: string }
/** What was measured at one screen size. */
export interface ScreenLook {
  problems: LayoutProblem[];
  menu: { links: number; canOpen: boolean; place: Place | null };
  /** False when phones would show a tiny copy of the computer page. */
  isSetUpForPhones: boolean;
}
export interface PhoneLook {
  id: ScreenId;
  first: ScreenLook;
  /** Opened once more from the start; null when nothing looked wrong or there was no time. */
  again: ScreenLook | null;
}
/** null when Chrome's phone mode cannot be used. */
export type PhonesAnswer = PhoneLook[] | null;

export const PHONE_PORT = 'phone-view';
export type PanelToPhone =
  | { type: 'open'; url: string; screen: ScreenId }
  | { type: 'touch'; kind: 'touchStart' | 'touchMove' | 'touchEnd'; x: number; y: number }
  | { type: 'wheel'; x: number; y: number; deltaX: number; deltaY: number }
  | { type: 'point'; id: number; selector: string; appearMs: number; isCalm: boolean }
  | { type: 'where'; id: number }
  | { type: 'stop' };
export type PhoneToPanel =
  | { type: 'ready' }
  | { type: 'failed' }
  /** A JPEG in base64. Chrome sometimes photographs the whole window, `width` by `height`, with the phone in its top left corner. */
  | { type: 'frame'; data: string; width: number; height: number }
  /** To "point" whether the item can be seen, and to "where" its spot on the phone, or null while it cannot be seen. */
  | { type: 'answer'; id: number; value: boolean | Box | null };

export interface SaveScanRequest {
  type: typeof SAVE_SCAN;
  report: Report;
  /** The same scan before something was added to it. */
  replaces: number | null;
  /** By problem. */
  pictures: Record<string, Picture>;
}
export interface OpenReportRequest {
  type: typeof OPEN_REPORT;
  report: CompanyReport;
  /** The saved scan it was made from. */
  scan: number | null;
  /** All pictures of that scan when some are new, otherwise null. */
  pictures: Record<string, Picture> | null;
}
/** `id` is null when nothing is kept on purpose, as in a private window. */
export type SaveAnswer = { id: number | null } | { error: string };
/** Start of the name a report is stored under until Chrome is closed. */
export const REPORT_KEY = 'report-';

export interface CaptureRequest {
  type: typeof CAPTURE;
  format: 'png' | 'jpeg';
  /** Part of the window to keep, in page pixels. Needs `viewWidth` to match them to the picture. */
  area?: Box;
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
/** The mark of a copy in which forms are filled in, which is locked even tighter. */
export const GUARD_FORMS = 'forms';
export const GUARD_READY = 'ready';
export const USE_EVENT = 'webaudit-use';

/** Asks the guard to fill in and send the form with this number. */
export const FILL_FORM = 'webaudit-fill-form';
export const FORM_RESULT = 'webaudit-form-result';

export interface FormResult {
  /** "nowhere" when the answers only end up in the address of the same page. */
  state: 'works' | 'does nothing' | 'crashes' | 'nowhere';
  crash?: PageError;
}

/** What the guard saw happen in the hidden copy. */
export type UseSignal =
  /** The website used something that still works in the copy. */
  | { kind: 'acted' }
  /** The website used something that is not allowed in the copy. */
  | { kind: 'stopped' }
  /** A form was sent, as far as the copy allows. `byCode` when the website's own code took over. */
  | { kind: 'sent'; byCode: boolean }
  /** The address is missing when it was a form. */
  | { kind: 'moved'; url: string | null }
  | { kind: 'crash'; error: PageError };
