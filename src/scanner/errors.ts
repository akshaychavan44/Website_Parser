import { issue, repeatedPenalty, scoreFromIssues } from '../score';
import { READ_ERRORS, SEND_ERRORS, type CategoryResult, type Issue, type PageError } from '../types';
import { shortUrl } from './dom';
import { pageFiles } from './files';

/** Messages that browsers or cancelled requests produce on healthy pages. */
const HARMLESS = /^Script error\.?$|ResizeObserver loop|AbortError|NotAllowedError|The play\(\) request/i;
const CODE_FILE = /\.(?:m?js|css|woff2?|ttf|otf)$/i;

/** null when the page was already open, because its earlier errors are gone. */
function recordedErrors(): PageError[] | null {
  let answer: PageError[] | null = null;
  const receive = (event: Event) => {
    answer = JSON.parse(String((event as CustomEvent).detail)) as PageError[];
  };
  addEventListener(SEND_ERRORS, receive, { once: true });
  dispatchEvent(new CustomEvent(READ_ERRORS));
  removeEventListener(SEND_ERRORS, receive);
  return answer;
}

/** Errors in the site's own code. Added services and browser extensions are not the site's bugs. */
export function ownErrors(errors: PageError[], origin: string): PageError[] {
  const seen = new Set<string>();
  return errors.filter(({ message, file }) => {
    if (HARMLESS.test(message) || !file.startsWith(`${origin}/`) || seen.has(message)) return false;
    seen.add(message);
    return true;
  });
}

/** Files that certainly failed. Refused ones (401, 403, 429) can be on purpose, so they are left out. */
function failedFiles(): PerformanceResourceTiming[] {
  const failed = pageFiles().filter((file) => {
    const status = file.responseStatus;
    if (status >= 500) return true;
    // A 404 from a data request can be a normal "nothing found" answer.
    return (status === 404 || status === 410) && CODE_FILE.test(new URL(file.name).pathname);
  });
  return [...new Map(failed.map((file) => [file.name, file])).values()];
}

export function scanErrors(): CategoryResult {
  const issues: Issue[] = [];
  const recorded = recordedErrors();
  const own = ownErrors(recorded ?? [], location.origin);
  if (own.length > 0) {
    issues.push(issue({
      id: 'code-errors', kind: 'bug', severity: 'high', penalty: repeatedPenalty(20, own.length, 45), count: own.length,
      title: 'Something on the page crashes',
      why: 'A button, slider or form may not work, and no message says why.',
      fix: 'Ask your developer to correct this error.',
      developer: 'It happens while the page opens. Press F12 and choose Console: the same red error shows which file and line to correct.',
      places: own.map(({ message, file, line }) => ({ what: message, detail: `In ${shortUrl(file)}, line ${line}` })),
    }));
  }
  const failed = failedFiles();
  if (failed.length > 0) {
    issues.push(issue({
      id: 'failed-files', kind: 'bug', severity: 'high', penalty: repeatedPenalty(18, failed.length, 45),
      count: failed.length,
      title: 'Parts of the page do not load',
      why: 'The page may look wrong, or something on it may not work.',
      fix: 'Ask your developer to put the missing files back.',
      developer: 'The page asks for these files but the server answers with an error. Upload the file, correct its address, or check the server logs for errors 500 and above.',
      places: failed.map((file) => ({ what: shortUrl(file.name), detail: `Error ${file.responseStatus}` })),
    }));
  }
  if (recorded === null) {
    return {
      id: 'errors', issues,
      // Half of this check could not run, so finding nothing is not a pass.
      score: issues.length > 0 ? scoreFromIssues(issues) : null,
      note: 'Code errors happen while a page opens, so the page has to be opened once more to catch them.',
      needsReopening: true,
    };
  }
  return { id: 'errors', score: scoreFromIssues(issues), issues, note: 'Only errors in the website\'s own code are counted.' };
}
