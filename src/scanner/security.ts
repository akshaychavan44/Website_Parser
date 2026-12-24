import { issue, repeatedPenalty, scoreFromIssues } from '../score';
import type { CategoryResult, Issue } from '../types';
import { shortUrl } from './dom';
import { placesOf } from './place';

const LOCAL_HOST = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\]|.+\.localhost)$/;

function directive(csp: string, name: string): string | undefined {
  return csp
    .split(/[;,]/)
    .map((part) => part.trim())
    .find((part) => part.toLowerCase().split(/\s+/)[0] === name);
}

export function checkHeaders(headers: Headers, isHttps: boolean, metaCsp: string): Issue[] {
  const issues: Issue[] = [];
  const headerCsp = headers.get('content-security-policy') ?? '';
  const csp = headerCsp || metaCsp;

  if (!csp) {
    issues.push(issue({
      id: 'no-csp', kind: 'tip', severity: 'medium', penalty: 15,
      title: 'No protection against injected code',
      why: 'If an attacker manages to add their own code to your page, nothing tells the browser to block it.',
      fix: 'Send a Content-Security-Policy header. Start with Content-Security-Policy-Report-Only to see what it would block.',
    }));
  } else {
    const scripts = directive(csp, 'script-src') ?? directive(csp, 'default-src') ?? '';
    if (/'unsafe-inline'/i.test(scripts) && !/'(?:nonce-|sha\d+-|strict-dynamic)/i.test(scripts)) {
      issues.push(issue({
        id: 'weak-csp', kind: 'tip', severity: 'low', penalty: 6,
        title: 'Protection against injected code is weak',
        why: "The 'unsafe-inline' setting removes most of the protection the policy gives.",
        fix: "Replace 'unsafe-inline' in script-src with nonces or hashes.",
      }));
    }
  }
  if (isHttps && !headers.has('strict-transport-security')) {
    issues.push(issue({
      id: 'no-hsts', kind: 'tip', severity: 'medium', penalty: 10,
      title: 'Browsers are not told to always use HTTPS',
      why: 'A first visit could still go over an unprotected connection.',
      fix: 'Send the header Strict-Transport-Security: max-age=31536000 once every page works over HTTPS.',
    }));
  }
  // Only the header version counts: browsers ignore frame-ancestors in a <meta> tag.
  if (!headers.has('x-frame-options') && !directive(headerCsp, 'frame-ancestors')) {
    issues.push(issue({
      id: 'no-frame-protection', kind: 'tip', severity: 'medium', penalty: 9,
      title: 'Other sites can show this page inside theirs',
      why: 'A fake site could place your page under its own buttons and trick visitors into clicking.',
      fix: "Send Content-Security-Policy: frame-ancestors 'self', or X-Frame-Options: SAMEORIGIN.",
    }));
  }
  if (headers.get('x-content-type-options')?.trim().toLowerCase() !== 'nosniff') {
    issues.push(issue({
      id: 'no-nosniff', kind: 'tip', severity: 'medium', penalty: 8,
      title: 'Browsers may guess file types',
      why: 'An uploaded file could be treated as code instead of a plain file.',
      fix: 'Send the header X-Content-Type-Options: nosniff.',
    }));
  }
  if (!headers.has('referrer-policy') && !document.querySelector('meta[name="referrer" i]')) {
    issues.push(issue({
      id: 'no-referrer-policy', kind: 'tip', severity: 'low', penalty: 3,
      title: 'No rule for sharing your page addresses',
      why: 'You are relying on each browser to decide how much of your page address other sites get to see.',
      fix: 'Send the header Referrer-Policy: strict-origin-when-cross-origin.',
    }));
  }
  const versions = ['server', 'x-powered-by', 'x-aspnet-version']
    .map((name) => ({ name, value: headers.get(name) ?? '' }))
    .filter(({ value }) => /\d+\.\d+/.test(value));
  if (versions.length > 0) {
    issues.push(issue({
      id: 'version-exposed', kind: 'tip', severity: 'low', penalty: 4, count: versions.length,
      title: 'Server software version is visible',
      why: 'It helps attackers look up known weaknesses for that exact version.',
      fix: 'Turn off version details in your server settings.',
      places: versions.map(({ name, value }) => `${name}: ${value}`),
    }));
  }
  return issues;
}

/** Last day of official safety updates, from php.net/eol.php and php.net/supported-versions.php (checked December 2026). */
const PHP_SUPPORT_ENDS: Record<string, string> = {
  '5.2': '2011-01-06', '5.3': '2014-08-14', '5.4': '2015-09-03', '5.5': '2016-07-21', '5.6': '2018-12-31',
  '7.0': '2019-01-10', '7.1': '2019-12-01', '7.2': '2020-11-30', '7.3': '2021-12-06', '7.4': '2022-11-28',
  '8.0': '2023-11-26', '8.1': '2025-12-31', '8.2': '2026-12-31', '8.3': '2027-12-31', '8.4': '2028-12-31',
  '8.5': '2029-12-31', '8.6': '2030-12-31',
};

/** The PHP version a server names, if its official safety updates have ended. */
export function endedPhp(header: string, today: Date): { version: string; ended: Date } | null {
  const [, version = '', branch = '', maker] = /\bPHP\/((\d+\.\d+)(?:\.\d+)?)([-+~][^\s,;]*)?/i.exec(header) ?? [];
  const lastDay = PHP_SUPPORT_ENDS[branch];
  // Ubuntu and Debian add their own name, as in 7.4.3-4ubuntu2.29, and keep repairing old versions themselves.
  if (!lastDay || maker) return null;
  const ended = new Date(`${lastDay}T23:59:59Z`);
  return ended < today ? { version, ended } : null;
}

function checkSoftware(headers: Headers): Issue[] {
  const header = ['x-powered-by', 'server'].map((name) => ({ name, value: headers.get(name) ?? '' }))
    .find(({ value }) => endedPhp(value, new Date()));
  const old = header && endedPhp(header.value, new Date());
  if (!old) return [];
  const say = (options: Intl.DateTimeFormatOptions) => old.ended.toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
  return [issue({
    id: 'old-software', kind: 'bug', severity: 'high', penalty: 25,
    title: 'Your website runs on old software',
    why: `Nothing yet. But this software stopped getting official safety updates in ${say({ month: 'long', year: 'numeric' })}, so new security holes may stay open for attackers.`,
    fix: 'Ask your hosting company to move your website to a newer version of PHP.',
    developer: `Official support for PHP ${old.version} ended on ${say({ day: 'numeric', month: 'long', year: 'numeric' })}. ` +
      'Test the website on a supported version first, then switch. Some hosting companies add safety fixes of their own, so ask them.',
    places: [{ what: 'Named by the server itself', detail: `${header.name}: ${header.value}` }],
  })];
}

/** An unsafe address on another computer. Browsers trust their own computer even without https. */
function isUnsafeAddress(address: string | null): address is string {
  const clean = address?.trim() ?? '';
  return /^http:\/\//i.test(clean) && URL.canParse(clean) && !LOCAL_HOST.test(new URL(clean).hostname);
}

const RUNS_AS_CODE = /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)?$/i;

/**
 * Files the browser refused to load. It always blocks unsafe code on a secure page, but quietly repairs pictures and sound.
 * Only call it when the website does not tell browsers to repair unsafe addresses, because then nothing is blocked.
 */
function blockedFiles(): string[] {
  const code = [...document.querySelectorAll<HTMLScriptElement>('script[src]')].filter(({ type }) => RUNS_AS_CODE.test(type));
  const frames = [...document.querySelectorAll('iframe[src]:not([loading="lazy"])')];
  const styles = [...document.querySelectorAll('link[rel~="stylesheet"][href]:not([disabled])')];
  return [...code, ...frames, ...styles].map((element) => element.getAttribute('src') ?? element.getAttribute('href')).filter(isUnsafeAddress);
}

function unsafeAddresses(): Issue[] {
  const issues: Issue[] = [];
  const files = blockedFiles();
  if (files.length > 0) {
    issues.push(issue({
      id: 'mixed-content', kind: 'bug', severity: 'high', penalty: repeatedPenalty(20, files.length, 35), count: files.length,
      title: 'The browser blocks parts of the page',
      why: 'Something is missing or looks wrong, because the browser refuses to open files that are not protected.',
      fix: 'Ask your developer to correct the addresses of these files.',
      developer: 'Change their addresses from http:// to https://.',
      places: files.map(shortUrl),
    }));
  }
  const forms = [...document.forms].filter((form) => isUnsafeAddress(form.getAttribute('action')));
  if (forms.length > 0) {
    issues.push(issue({
      id: 'insecure-form', kind: 'bug', severity: 'high', penalty: 25, count: forms.length,
      title: 'A form sends answers without protection',
      why: 'Nothing strange. But on the way to you, others can read what they typed.',
      fix: 'Ask your developer to send this form over a protected connection.',
      developer: "Change the form's action address from http:// to https://.",
      places: placesOf(forms, (form) => `Sends to ${shortUrl(form.getAttribute('action') ?? '')}`).map((place) => ({ ...place, what: 'Form' })),
    }));
  }
  return issues;
}

export async function scanSecurity(): Promise<CategoryResult> {
  const issues: Issue[] = [];
  const isHttps = location.protocol === 'https:';
  const isLocal = LOCAL_HOST.test(location.hostname);

  if (!isHttps && !isLocal) {
    issues.push(issue({
      id: 'no-https', kind: 'bug', severity: 'high', penalty: 50,
      title: 'The website is not secure',
      why: 'The browser says "Not secure" next to your address. Others on the same Wi-Fi can read what people type.',
      fix: 'Ask your hosting company to turn on HTTPS. Many offer it for free.',
      developer: 'Install an SSL certificate and redirect http:// to https://.',
    }));
  }

  const metaCsp =
    document.querySelector('meta[http-equiv="content-security-policy" i]')?.getAttribute('content') ?? '';
  let headers: Headers;
  try {
    const response = await fetch(location.href, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    void response.body?.cancel();
    headers = response.headers;
  } catch {
    const known = issues.length > 0;
    return {
      id: 'security',
      score: known ? scoreFromIssues(issues) : null,
      issues,
      note: "The site's protection settings could not be read, so they are not part of this score.",
    };
  }
  const policies = `${headers.get('content-security-policy') ?? ''};${metaCsp}`;
  // With this rule the browser turns http:// into https:// by itself, for files and for forms, so nothing goes wrong.
  if (isHttps && !directive(policies, 'upgrade-insecure-requests')) issues.push(...unsafeAddresses());
  issues.push(...checkSoftware(headers), ...checkHeaders(headers, isHttps && !isLocal, metaCsp));
  return {
    id: 'security', score: scoreFromIssues(issues), issues,
    note: 'Covers common settings only. A high score does not prove the site is safe from attack.',
  };
}
