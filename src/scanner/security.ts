import { issue, repeatedPenalty, scoreFromIssues } from '../score';
import type { CategoryResult, Issue } from '../types';
import { shortUrl } from './dom';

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

const isHttpAddress = (address: string | null) => /^http:\/\//i.test(address?.trim() ?? '');

/** Browsers block unsafe code on a secure page, but quietly repair pictures and sound. */
function blockedFiles(): string[] {
  const elements = document.querySelectorAll('script[src], iframe[src], link[rel~="stylesheet"][href]');
  return [...elements]
    .map((element) => element.getAttribute('src') ?? element.getAttribute('href'))
    .filter((address): address is string => isHttpAddress(address));
}

export async function scanSecurity(): Promise<CategoryResult> {
  const issues: Issue[] = [];
  const isHttps = location.protocol === 'https:';
  const isLocal = LOCAL_HOST.test(location.hostname);

  if (!isHttps && !isLocal) {
    issues.push(issue({
      id: 'no-https', kind: 'bug', severity: 'high', penalty: 50,
      title: 'The connection is not secure',
      why: 'Without HTTPS, others on the same network can read or change what visitors see and type.',
      fix: 'Install an SSL certificate (many hosts offer it free) and redirect http:// to https://.',
    }));
  }
  if (isHttps) {
    const files = blockedFiles();
    if (files.length > 0) {
      issues.push(issue({
        id: 'mixed-content', kind: 'bug', severity: 'high', penalty: repeatedPenalty(20, files.length, 35), count: files.length,
        title: 'Browser blocks some of the page files',
        why: 'These files use an unsafe http:// address, so browsers refuse to load them on this secure page.',
        fix: 'Change their addresses from http:// to https://.',
        places: files.map(shortUrl),
      }));
    }
    const forms = [...document.forms].filter((form) => isHttpAddress(form.getAttribute('action')));
    if (forms.length > 0) {
      issues.push(issue({
        id: 'insecure-form', kind: 'bug', severity: 'high', penalty: 25, count: forms.length,
        title: 'A form sends data without protection',
        why: 'What visitors type is sent over http://, where it can be read by others.',
        fix: "Change the form's action address to https://.",
        places: forms.map((form) => shortUrl(form.getAttribute('action') ?? '')),
      }));
    }
  }

  const metaCsp =
    document.querySelector('meta[http-equiv="content-security-policy" i]')?.getAttribute('content') ?? '';
  try {
    const response = await fetch(location.href, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    void response.body?.cancel();
    issues.push(...checkHeaders(response.headers, isHttps && !isLocal, metaCsp));
  } catch {
    const known = issues.length > 0;
    return {
      id: 'security',
      score: known ? scoreFromIssues(issues) : null,
      issues,
      note: "The site's protection settings could not be read, so they are not part of this score.",
    };
  }
  return {
    id: 'security', score: scoreFromIssues(issues), issues,
    note: 'Covers common settings only. A high score does not prove the site is safe from attack.',
  };
}
