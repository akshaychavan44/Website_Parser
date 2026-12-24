import { issue, repeatedPenalty, scoreFromIssues } from '../score';
import type { CategoryResult, Issue } from '../types';
import { shortUrl } from './dom';
import { isFromPage, pageFiles } from './files';
import { placeOf, placesOf } from './place';

const KB = 1024;
const HEAVY_IMAGE_BYTES = 500 * KB;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} seconds`;
const size = (bytes: number) =>
  bytes >= KB * KB ? `${(bytes / KB / KB).toFixed(1)} MB` : `${Math.round(bytes / KB)} KB`;

interface LayoutShift extends PerformanceEntry {
  value: number;
  hadRecentInput: boolean;
}

/** What Chrome noted before our first scan of this page started. */
function recorded(type: string): Promise<PerformanceEntry[]> {
  return new Promise((resolve) => {
    const entries: PerformanceEntry[] = [];
    const observer = new PerformanceObserver((list) => entries.push(...list.getEntries()));
    observer.observe({ type, buffered: true });
    setTimeout(() => {
      entries.push(...observer.takeRecords());
      observer.disconnect();
      resolve(entries.filter(isFromPage));
    }, 150);
  });
}

function openedInBackground(): boolean {
  return performance.getEntriesByType('visibility-state')[0]?.name === 'hidden' || document.hidden;
}

/** On slow internet every website looks slow, so that is not proof of a bug. */
function hasFastConnection(): boolean {
  const { connection } = navigator as { connection?: { downlink: number; rtt: number } };
  return connection !== undefined && connection.downlink >= 5 && connection.rtt <= 150;
}

export async function scanSpeed(): Promise<CategoryResult> {
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (!navigation) {
    return { id: 'speed', score: null, issues: [], note: 'Chrome gave no loading times for this page.' };
  }

  const issues: Issue[] = [];
  const background = openedInBackground();
  const fairTest = hasFastConnection();
  // Not in TypeScript's types yet. Above zero when Chrome loaded the page ahead of the visit.
  const start = (navigation as { activationStart?: number }).activationStart ?? 0;
  const [paints, shifts] = await Promise.all([recorded('largest-contentful-paint'), recorded('layout-shift')]);

  const mainContent = background ? undefined : paints.at(-1)?.startTime;
  const loadTime = navigation.loadEventEnd > 0 ? navigation.loadEventEnd - start : undefined;
  if (mainContent !== undefined) {
    const shownAfter = mainContent - start;
    if (shownAfter > 2500) {
      const slow = shownAfter > 4000;
      issues.push(issue({
        id: 'slow-main-content', kind: slow && fairTest ? 'bug' : 'tip', severity: slow ? 'high' : 'medium', penalty: slow ? 30 : 15,
        title: 'The page appears slowly',
        why: `They wait ${seconds(shownAfter)} before the main part of the page appears. Under 2.5 seconds is good.`,
        fix: 'Ask your developer to make the top of the page load faster.',
        developer: 'Make the top image smaller, load it first, and delay code that is not needed right away.',
      }));
    }
  } else if (loadTime !== undefined && loadTime > 4000) {
    const slow = loadTime > 8000;
    issues.push(issue({
      id: 'slow-load', kind: slow && fairTest ? 'bug' : 'tip', severity: slow ? 'high' : 'medium', penalty: slow ? 25 : 12,
      title: 'The page loads slowly',
      why: `They wait ${seconds(loadTime)} until the page is complete.`,
      fix: 'Ask your developer to make the page lighter.',
      developer: 'Shrink images, remove unused code and load less at the start.',
    }));
  }

  const serverWait = navigation.responseStart - start;
  if (serverWait > 800) {
    const slow = serverWait > 1800;
    issues.push(issue({
      id: 'slow-server', kind: slow && fairTest ? 'bug' : 'tip', severity: slow ? 'high' : 'medium', penalty: slow ? 15 : 8,
      title: 'The website is slow to answer',
      why: `An empty screen for ${seconds(serverWait)} before anything can appear.`,
      fix: 'Ask your hosting company why the website answers slowly.',
      developer: 'The server is slow to send its first reply. Use caching or a CDN, and check for slow database work on this page.',
    }));
  }

  const moved = (shifts as LayoutShift[])
    .filter((shift) => !shift.hadRecentInput)
    .reduce((sum, shift) => sum + shift.value, 0);
  if (!background && moved > 0.1) {
    const bad = moved > 0.25;
    issues.push(issue({
      id: 'layout-shift', kind: bad ? 'bug' : 'tip', severity: bad ? 'high' : 'medium', penalty: bad ? 15 : 8,
      title: 'The page jumps while it opens',
      why: 'Things move just when they want to tap, so they tap the wrong thing.',
      fix: 'Ask your developer to keep space free for pictures and adverts.',
      developer: 'Set a width and height on images, ads and embeds so their space is kept.',
    }));
  }

  const files = pageFiles();
  const sizes = new Map(files.map((file) => [file.name, file.encodedBodySize]));
  const imageAddresses = new Set([...document.images].map((image) => image.currentSrc).filter(Boolean));
  const heavy = [...imageAddresses].filter((address) => (sizes.get(address) ?? 0) > HEAVY_IMAGE_BYTES);
  if (heavy.length > 0) {
    issues.push(issue({
      id: 'heavy-images', kind: 'bug', severity: 'medium', penalty: repeatedPenalty(10, heavy.length, 25), count: heavy.length,
      title: 'Picture files are too big',
      why: 'The pictures appear slowly, mostly on phones.',
      fix: 'Save these pictures as smaller files and upload them again.',
      developer: 'Compress them and save as WebP or AVIF. Aim for under 200 KB each.',
      places: heavy.map((address) => {
        const detail = `File size is ${size(sizes.get(address) ?? 0)}`;
        const image = [...document.images].find((candidate) => candidate.currentSrc === address);
        return image ? placeOf(image, detail) : { what: shortUrl(address), detail };
      }),
    }));
  }

  const oversized = [...document.images].filter((image) => {
    const shownWidth = image.getBoundingClientRect().width * devicePixelRatio;
    return image.naturalWidth > 1000 && shownWidth > 20 && image.naturalWidth > shownWidth * 2.5;
  });
  if (oversized.length > 0) {
    issues.push(issue({
      id: 'oversized-images', kind: 'tip', severity: 'low', count: oversized.length,
      penalty: repeatedPenalty(4, oversized.length, 12),
      title: 'Images are bigger than needed',
      why: 'Visitors download far more detail than the page shows.',
      fix: 'Resize the images, or use srcset so each screen gets the right size.',
      places: placesOf(oversized, (image) =>
        `The file is ${image.naturalWidth}px wide but shown at ${Math.round(image.getBoundingClientRect().width)}px`),
    }));
  }

  const scripts = files.filter((file) => file.initiatorType === 'script' || /\.m?js(?:\?|$)/.test(file.name));
  const scriptBytes = scripts.reduce((sum, file) => sum + file.encodedBodySize, 0);
  if (scriptBytes > 600 * KB) {
    const large = scriptBytes > 1500 * KB;
    issues.push(issue({
      id: 'too-much-script', kind: 'tip', severity: large ? 'high' : 'medium', penalty: large ? 18 : 9,
      title: 'Too much JavaScript',
      why: `The page downloads at least ${size(scriptBytes)} of code, which slow phones take long to run.`,
      fix: 'Remove unused libraries and load extra features only when they are needed.',
      places: scripts.toSorted((a, b) => b.encodedBodySize - a.encodedBodySize).slice(0, 5)
        .map((file) => `${shortUrl(file.name)} (${size(file.encodedBodySize)})`),
    }));
  }

  if (files.length > 150) {
    issues.push(issue({
      id: 'too-many-files', kind: 'tip', severity: 'low', penalty: 7,
      title: 'Page asks for too many files',
      why: `It requested ${files.length} files. Each one adds waiting time.`,
      fix: 'Combine or remove files, and load images further down only when visitors scroll to them.',
    }));
  }

  return {
    id: 'speed', score: scoreFromIssues(issues), issues,
    note: background
      ? 'Some pages were opened in the background, where Chrome cannot measure when content appears.'
      : 'Measured on your computer and internet, so scan twice before you tell anyone a site is slow.',
  };
}
