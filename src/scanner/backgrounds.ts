// Finds large background pictures that do not load. Browsers show nothing in their place, not even a broken picture icon.
import { issue, repeatedPenalty } from '../score';
import type { Issue } from '../types';
import { isVisible, shortUrl } from './dom';
import { placeOf } from './place';

/** Smaller ones are icons and decoration that nobody would miss. */
const MIN_SIDE = 100;
const MAX_CHECKED = 40;
const LOAD_MS = 6_000;

/** The web addresses in a background, as browsers write them: url("https://…"). */
export const addressesIn = (background: string): string[] =>
  [...background.matchAll(/url\("((?:[^"\\]|\\.)+)"\)/g)].flatMap(([, address = '']) => (/^https?:/.test(address) ? [address] : []));

/** No answer in time is not proof of anything, so only a clear failure counts. */
function fails(address: string): Promise<boolean> {
  return new Promise((resolve) => {
    const picture = new Image();
    picture.onload = () => resolve(false);
    picture.onerror = () => resolve(true);
    setTimeout(() => resolve(false), LOAD_MS);
    picture.src = address;
  });
}

/** What the server answered when the page asked for it; 0 when Chrome does not say. */
const answerFor = (address: string) =>
  (performance.getEntriesByName(address, 'resource').at(-1) as PerformanceResourceTiming | undefined)?.responseStatus ?? 0;

export async function findMissingBackgrounds(): Promise<Issue[]> {
  const seen = new Map<string, Element>();
  for (const element of [document.body, ...document.body.querySelectorAll('*')]) {
    const addresses = addressesIn(getComputedStyle(element).backgroundImage);
    if (addresses.length === 0 || !isVisible(element)) continue;
    const { width, height } = element.getBoundingClientRect();
    if (width < MIN_SIDE || height < MIN_SIDE) continue;
    for (const address of addresses) if (!seen.has(address)) seen.set(address, element);
  }
  const suspects = [...seen].filter(([address]) => {
    const status = answerFor(address);
    return status === 0 || status >= 400;
  }).slice(0, MAX_CHECKED);
  const missing = (await Promise.all(suspects.map(async ([address, element]) =>
    // It must fail twice, so a short hiccup is not reported.
    ((await fails(address)) && (await fails(address)) ? [{ address, element }] : [])))).flat();
  if (missing.length === 0) return [];
  return [issue({
    id: 'missing-backgrounds', kind: 'bug', severity: 'medium', penalty: repeatedPenalty(12, missing.length, 30), count: missing.length,
    title: 'Background pictures are missing',
    why: 'Only a plain colour where your background picture should be.',
    fix: 'Upload these pictures again, or choose new ones.',
    developer: 'These files are used as a CSS background-image but do not load. Upload them again, correct the address or remove the rule.',
    places: missing.slice(0, 8).map(({ address, element }) => {
      const status = answerFor(address);
      return { ...placeOf(element, `${shortUrl(address)}${status >= 400 ? ` (error ${status})` : ''}`), what: 'Background picture' };
    }),
  })];
}
