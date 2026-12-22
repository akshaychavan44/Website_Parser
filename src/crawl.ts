import { looksLikeFile, toSafeSameSiteUrl } from './urls';

export const MAX_PAGES = 25;
/** Stops one page with many ?filter= or ?page= links from using up the whole limit. */
const MAX_VARIATIONS_PER_PATH = 2;

function pathKey(url: URL): string {
  return url.pathname.replace(/\/+$/, '') || '/';
}

/** Decides which pages to visit: same site only, nearest links first, no repeats. */
export class CrawlQueue {
  private readonly waiting: string[] = [];
  private readonly seen = new Set<string>();
  private readonly variations = new Map<string, number>();
  private readonly origin: string;
  private taken = 1;

  constructor(startUrl: string, private readonly limit = MAX_PAGES) {
    this.origin = new URL(startUrl).origin;
    this.remember(new URL(startUrl));
  }

  private remember(url: URL): boolean {
    const path = pathKey(url);
    const key = path + url.search;
    const used = this.variations.get(path) ?? 0;
    if (this.seen.has(key) || used >= MAX_VARIATIONS_PER_PATH) return false;
    this.seen.add(key);
    this.variations.set(path, used + 1);
    return true;
  }

  add(links: string[]): void {
    for (const link of links) {
      const safe = toSafeSameSiteUrl(link, this.origin);
      if (!safe || looksLikeFile(safe)) continue;
      if (this.remember(new URL(safe))) this.waiting.push(safe);
    }
  }

  /** `isBroken` lets the caller drop pages already known not to open. */
  next(isBroken: (url: string) => boolean = () => false): string | null {
    while (this.taken < this.limit) {
      const url = this.waiting.shift();
      if (url === undefined) return null;
      if (isBroken(url)) continue;
      this.taken += 1;
      return url;
    }
    return null;
  }

  /** Number of the page being checked now; the starting page is 1. */
  get current(): number {
    return this.taken;
  }

  get total(): number {
    return Math.min(this.limit, this.taken + this.waiting.length);
  }
}
