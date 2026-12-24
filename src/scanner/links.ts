import { issue, repeatedPenalty, scoreFromIssues } from '../score';
import type { CategoryResult, Issue, LinkStatuses } from '../types';
import { toSafeSameSiteUrl } from '../urls';
import { findMissingBackgrounds } from './backgrounds';
import { shortUrl, withTimeout } from './dom';
import { findLinkLeftovers } from './leftovers';
import { placeOf, placesOf } from './place';

const MAX_LINKS_CHECKED = 40;
const REQUESTS_AT_ONCE = 6;
const LINK_TIMEOUT_MS = 8_000;

export const isBrokenStatus = (status: number | undefined): boolean =>
  status === 404 || status === 410 || (status !== undefined && status >= 500);

async function request(url: string, method: 'HEAD' | 'GET'): Promise<number> {
  // Some servers send programs a different answer, so ask for a page the way a browser does.
  const headers = { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };
  const response = await fetch(url, { method, headers, signal: AbortSignal.timeout(LINK_TIMEOUT_MS) });
  void response.body?.cancel();
  return response.status;
}

/** Returns 0 when there is no clear answer (timeout, redirect to another site), which is not reported as broken. */
export async function linkStatus(url: string): Promise<number> {
  try {
    const status = await request(url, 'HEAD');
    // Some servers answer HEAD wrongly, so a failure is confirmed with a normal request.
    return isBrokenStatus(status) ? await request(url, 'GET') : status;
  } catch {
    return 0;
  }
}

async function checkLinks(urls: string[]): Promise<LinkStatuses> {
  const statuses: LinkStatuses = {};
  const waiting = [...urls];
  const worker = async () => {
    for (let url = waiting.shift(); url !== undefined; url = waiting.shift()) statuses[url] = await linkStatus(url);
  };
  await Promise.all(Array.from({ length: REQUESTS_AT_ONCE }, worker));
  return statuses;
}

async function brokenImages(): Promise<HTMLImageElement[]> {
  const suspects = [...document.images].filter((image) => {
    if (!image.currentSrc || !image.complete || image.naturalWidth > 0) return false;
    // Skips hidden images and 1px tracking images, which ad blockers often stop.
    const declared = Math.max(Number(image.getAttribute('width') ?? 99), Number(image.getAttribute('height') ?? 99));
    return image.checkVisibility() && declared > 2;
  });
  const failed = await Promise.all(
    suspects.map((image) => withTimeout(image.decode().then(() => false, () => true), 2_000, false)),
  );
  return suspects.filter((_, index) => failed[index]);
}

export async function scanLinks(
  known: LinkStatuses,
): Promise<{ result: CategoryResult; links: string[]; statuses: LinkStatuses }> {
  const anchors = [...document.querySelectorAll('a[href]')].filter(
    (link): link is HTMLAnchorElement => link instanceof HTMLAnchorElement,
  );
  const here = toSafeSameSiteUrl(location.href, location.origin);
  const byAddress = new Map<string, HTMLAnchorElement>();
  for (const anchor of anchors) {
    const url = toSafeSameSiteUrl(anchor.href, location.origin);
    if (url && url !== here && !byAddress.has(url)) byAddress.set(url, anchor);
  }
  const links = [...byAddress.keys()];
  const unchecked = links.filter((url) => !(url in known));
  const [fresh, images, backgrounds] = await Promise.all([
    checkLinks(unchecked.slice(0, MAX_LINKS_CHECKED)), brokenImages(), findMissingBackgrounds()]);
  const statuses = { ...known, ...fresh };

  const issues: Issue[] = [];
  const broken = links.filter((url) => isBrokenStatus(statuses[url]));
  if (broken.length > 0) {
    issues.push(issue({
      id: 'broken-links', kind: 'bug', severity: 'high', penalty: repeatedPenalty(18, broken.length, 50), count: broken.length,
      title: 'Some links open an error page',
      why: 'They click the link and get a "page not found" message.',
      fix: 'Ask your developer to correct these links or remove them.',
      developer: 'Correct the address, remove the link, or redirect the old address to a page that works.',
      places: broken.map((url) => {
        const detail = `Goes to ${shortUrl(url)} (error ${statuses[url]})`;
        const anchor = byAddress.get(url);
        return anchor ? placeOf(anchor, detail) : { what: shortUrl(url), detail };
      }),
    }));
  }
  if (images.length > 0) {
    issues.push(issue({
      id: 'broken-images', kind: 'bug', severity: 'high', penalty: repeatedPenalty(15, images.length, 45), count: images.length,
      title: 'Some pictures are missing',
      why: 'An empty space or a broken picture icon.',
      fix: 'Upload these pictures again.',
      developer: 'Check that each file exists and its address is spelled correctly.',
      places: placesOf(images),
    }));
  }

  issues.push(...backgrounds, ...findLinkLeftovers(anchors));

  const missingSections = anchors.filter((anchor) => {
    const target = /^#([\w-]+)$/.exec(anchor.getAttribute('href') ?? '')?.[1];
    return target !== undefined && target !== 'top' && !anchor.hasAttribute('role') &&
      // Some sites, such as GitHub, add this prefix and connect the two with code.
      !document.getElementById(target) && !document.getElementById(`user-content-${target}`) &&
      !document.getElementsByName(target).length;
  });
  if (missingSections.length > 0) {
    issues.push(issue({
      id: 'missing-section', kind: 'tip', severity: 'low', penalty: repeatedPenalty(4, missingSections.length, 12),
      count: missingSections.length,
      title: 'Links to a section that is not there',
      why: 'Clicking them may do nothing.',
      fix: 'Give the target section a matching id, or correct the link.',
      places: placesOf(missingSections, (anchor) => `Points to ${anchor.getAttribute('href')}, which is not on the page`),
    }));
  }

  const empty = anchors.filter((anchor) => {
    const href = anchor.getAttribute('href')?.trim() ?? '';
    const actsAsButton = [...anchor.attributes].some(({ name }) => /^(?:role|on|aria-|data-)/.test(name));
    return (href === '#' || href === '') && !actsAsButton && anchor.checkVisibility() &&
      !/\btop\b/i.test(anchor.textContent ?? ''); // "#" is a correct address for "Back to top".
  });
  if (empty.length > 0) {
    issues.push(issue({
      id: 'empty-links', kind: 'tip', severity: 'low', penalty: repeatedPenalty(3, empty.length, 12), count: empty.length,
      title: 'Links that may go nowhere',
      why: 'They have no address. Some may still work through code, so click them to be sure.',
      fix: 'Add the real address, or use a <button> if it does something on the page.',
      places: placesOf(empty),
    }));
  }

  const notes: string[] = [];
  if (unchecked.length > MAX_LINKS_CHECKED) {
    notes.push(`Checked ${MAX_LINKS_CHECKED} of ${unchecked.length} new links on a page.`);
  }
  notes.push('Links to other websites are not checked.');
  return {
    result: { id: 'links', score: scoreFromIssues(issues), issues, note: notes.join(' ') },
    links,
    statuses: fresh,
  };
}
