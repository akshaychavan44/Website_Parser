// Finds things a developer forgot to finish: sample text, sample links and values that failed to fill in.
import { issue, repeatedPenalty } from '../score';
import type { Issue } from '../types';
import { shortUrl, type TextBlock } from './dom';
import { placesOf } from './place';

const DEFAULT_TITLES =
  /^(?:react app|vite(?: \+ \w+)*|create next app|next\.?js(?: app)?|document|untitled(?: document| page)?|new page|home page title|my wordpress(?: blog| site)?|just another wordpress site|index|page title|website title|localhost.*)$/i;
const SOCIAL_HOSTS =
  /^(?:www\.|m\.)?(?:facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com|tiktok\.com|pinterest\.com|wa\.me)$/i;
const SOCIAL_NAMES = /\b(?:facebook|instagram|twitter|linkedin|youtube|tiktok|pinterest|whatsapp)\b/i;
const OWN_COMPUTER = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0)$/i;
const SAMPLE_EMAIL = /@(?:example|yourdomain|yourcompany|yoursite|domain|email|test)\.(?:com|org|net)$|^(?:your|name|email)@/i;

export const isDefaultTitle = (title: string): boolean => DEFAULT_TITLES.test(title.trim());

/** Values that show when data is missing, e.g. "₹NaN" or "Hello undefined". */
export function isUnfilledValue(text: string): boolean {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (/\[object Object\]|\{\{\s*[\w.]+\s*\}\}|\bInvalid Date\b/.test(clean)) return clean.length < 200;
  return clean.length <= 40 && /(?:^|[\s₹$€£(:])(?:undefined|NaN)(?:$|[\s%).,!])/.test(clean);
}

export function isSamplePhone(address: string): boolean {
  const digits = address.replace(/^tel:/i, '').replace(/\D/g, '');
  return digits.length < 3 || /^(\d)\1{6,}$/.test(digits) || /^(?:0|1|91|44|234)?(?:0?1234567890|123456789|0123456789)$/.test(digits);
}

export function isSampleEmail(address: string): boolean {
  let email = address.replace(/^mailto:/i, '').split('?')[0]?.trim() ?? '';
  try {
    email = decodeURIComponent(email);
  } catch {
    // Judge it as written.
  }
  // "mailto:?subject=..." is a correct "share by email" link.
  if (!email) return !address.includes('?');
  return !email.includes('@') || SAMPLE_EMAIL.test(email);
}

/** The year shown if it is out of date. In January to March last year is still fine. */
export function oldCopyrightYear(text: string, today: Date): number | null {
  const match = /(?:©|\(c\)|copyright)[^\d]{0,30}((?:19|20)\d\d)(?:\s*[-–—]\s*((?:19|20)\d\d|present|now|today))?/i.exec(text);
  if (!match || (match[2] && !/^\d/.test(match[2]))) return null;
  const year = Number(match[2] ?? match[1]);
  const oldest = today.getFullYear() - (today.getMonth() < 3 ? 1 : 0);
  return year < oldest ? year : null;
}

export function findTextLeftovers(blocks: TextBlock[]): Issue[] {
  const issues: Issue[] = [];
  const title = document.title.trim();
  if (!title || isDefaultTitle(title)) {
    issues.push(issue({
      id: 'default-title', kind: 'bug', severity: 'medium', penalty: 14,
      title: title ? 'Page still has a sample title' : 'Page has no title',
      why: 'This name shows in the browser tab and in Google results.',
      fix: 'Write a real title, for example "Company name | What you do".',
      places: [title ? `Browser tab says "${title}"` : 'Browser tab shows only the address'],
    }));
  }

  // The full opening words, so a page that only mentions "Lorem Ipsum" is not flagged.
  const lorem = blocks.filter(({ element }) =>
    /lorem ipsum dolor/i.test(element.textContent ?? '') && !element.closest('a, cite, q, blockquote, code, pre'));
  if (lorem.length > 0) {
    issues.push(issue({
      id: 'sample-text', kind: 'bug', severity: 'high', penalty: repeatedPenalty(18, lorem.length, 35), count: lorem.length,
      title: 'Sample text is still on the page',
      why: '"Lorem ipsum" is filler text that was meant to be replaced before going live.',
      fix: 'Replace it with real text, or remove that part.',
      places: placesOf(lorem.map(({ element }) => element)),
    }));
  }

  // Coding guides write about these words on purpose.
  const isCodingGuide = document.querySelector('pre code, pre.highlight') !== null;
  const unfilled = isCodingGuide ? [] : blocks.filter(({ element }) =>
    !element.closest('code, pre, kbd, samp, [contenteditable]') && isUnfilledValue(element.textContent ?? ''));
  if (unfilled.length > 0) {
    issues.push(issue({
      id: 'unfilled-values', kind: 'bug', severity: 'high', penalty: repeatedPenalty(18, unfilled.length, 35),
      count: unfilled.length,
      title: 'Broken values are shown to visitors',
      why: 'Words like "undefined" or "NaN" appear where a real name, price or date should be.',
      fix: 'Find where this value comes from, and show something sensible when it is empty.',
      places: placesOf(unfilled.map(({ element }) => element)),
    }));
  }

  const footers = [...document.querySelectorAll('footer, [class*="footer" i], [class*="copyright" i]')];
  const today = new Date();
  const dated = footers.findLast((footer) =>
    footer.checkVisibility() && oldCopyrightYear(footer.textContent ?? '', today) !== null);
  if (dated) {
    issues.push(issue({
      id: 'old-copyright', kind: 'bug', severity: 'low', penalty: 5,
      title: 'Copyright year is out of date',
      why: 'It makes the website look abandoned.',
      fix: 'Update the year, or let the code fill in the current year.',
      places: placesOf([dated], (footer) => `Shows ${oldCopyrightYear(footer.textContent ?? '', today)}`)
        .map((place) => ({ ...place, what: 'Copyright line' })),
    }));
  }
  return issues;
}

export function findLinkLeftovers(anchors: HTMLAnchorElement[]): Issue[] {
  const issues: Issue[] = [];
  const visible = anchors.filter((anchor) => anchor.checkVisibility());
  const href = (anchor: HTMLAnchorElement) => anchor.getAttribute('href')?.trim() ?? '';

  const social = visible.filter((anchor) => {
    if (href(anchor) === '#' || href(anchor) === '') {
      const clues = `${anchor.textContent} ${anchor.getAttribute('aria-label')} ${anchor.title} ${anchor.innerHTML.slice(0, 500)}`;
      const hasCode = [...anchor.attributes].some(({ name }) => /^(?:role|on|data-)/.test(name));
      return !hasCode && (anchor.textContent?.trim().length ?? 0) < 25 && SOCIAL_NAMES.test(clues);
    }
    return SOCIAL_HOSTS.test(anchor.hostname) && anchor.hostname !== location.hostname &&
      anchor.pathname === '/' && !anchor.search;
  });
  if (social.length > 0) {
    issues.push(issue({
      id: 'social-links', kind: 'bug', severity: 'medium', penalty: repeatedPenalty(12, social.length, 25),
      count: social.length,
      title: "Social links do not open the company's page",
      why: 'They are still sample links, so visitors who want to follow the company cannot.',
      fix: 'Add the full address of the company profile, or remove the icon.',
      places: placesOf(social, (anchor) =>
        SOCIAL_HOSTS.test(anchor.hostname) ? `Only opens ${anchor.hostname}` : 'Has no address, so it goes nowhere'),
    }));
  }

  if (!OWN_COMPUTER.test(location.hostname)) {
    const files = [...document.querySelectorAll<HTMLImageElement | HTMLScriptElement>('img[src], script[src]')];
    const local = [...anchors, ...files].filter((element) => {
      const address = element instanceof HTMLAnchorElement ? element.href : element.src;
      return /^https?:/.test(address) && URL.canParse(address) && OWN_COMPUTER.test(new URL(address).hostname);
    });
    if (local.length > 0) {
      issues.push(issue({
        id: 'local-addresses', kind: 'bug', severity: 'high', penalty: repeatedPenalty(20, local.length, 40),
        count: local.length,
        title: "Addresses point to the developer's own computer",
        why: 'They worked while the site was being built, but they are broken for every visitor.',
        fix: 'Replace "localhost" with the real website address.',
        places: placesOf(local, (element) => shortUrl(element instanceof HTMLAnchorElement ? element.href : element.src)),
      }));
    }
  }

  const contact = visible.filter((anchor) =>
    (/^tel:/i.test(href(anchor)) && isSamplePhone(href(anchor))) ||
    (/^mailto:/i.test(href(anchor)) && isSampleEmail(href(anchor))));
  if (contact.length > 0) {
    issues.push(issue({
      id: 'sample-contact', kind: 'bug', severity: 'high', penalty: repeatedPenalty(18, contact.length, 30),
      count: contact.length,
      title: 'Phone or email link is wrong',
      why: 'Customers who tap it cannot reach the company.',
      fix: 'Put the real phone number or email address in the link.',
      places: placesOf(contact, (anchor) => `Link is "${href(anchor)}"`),
    }));
  }
  return issues;
}
