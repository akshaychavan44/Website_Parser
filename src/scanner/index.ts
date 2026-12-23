import { overallScore } from '../score';
import type { CategoryId, CategoryResult, PageReport, ScanOptions } from '../types';
import { scanAccessibility } from './accessibility';
import { scanErrors } from './errors';
import { markScanStart } from './files';
import { scanDesign } from './design';
import { scanLinks } from './links';
import { scanMobile } from './mobile';
import { scanSecurity } from './security';
import { scanSpeed } from './speed';
import { scanUse } from './use';

declare global {
  // Shared between the two injected files, and called by the background worker in opened tabs.
  var __webauditScan: ((options?: ScanOptions) => Promise<PageReport>) | undefined;
}

/** One failing check must not hide the others, and must never look like a pass. */
async function attempt(id: CategoryId, run: () => CategoryResult | Promise<CategoryResult>): Promise<CategoryResult> {
  try {
    return await run();
  } catch (error) {
    console.warn(`WebAudit AI could not finish the ${id} check`, error);
    return { id, score: null, issues: [], note: 'This check could not finish on this page.' };
  }
}

function pageLoaded(): Promise<void> {
  if (document.readyState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    addEventListener('load', () => setTimeout(resolve, 0), { once: true });
    setTimeout(resolve, 10_000);
  });
}

globalThis.__webauditScan = async (options = {}) => {
  await pageLoaded();
  const url = location.href;
  if (options.onlyErrors) {
    markScanStart();
    return { url, status: 0, overall: null, categories: [await attempt('errors', scanErrors)], links: [], linkStatuses: {} };
  }
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const status = navigation?.responseStatus ?? 0;
  let links: string[] = [];
  let linkStatuses: PageReport['linkStatuses'] = {};

  // Speed goes first so our own work does not slow the page down while it is measured.
  markScanStart();
  const speed = await attempt('speed', scanSpeed);
  const design = await attempt('design', scanDesign);
  const errors = await attempt('errors', scanErrors);
  const [mobile, security, accessibility, use, linkResult] = await Promise.all([
    attempt('mobile', scanMobile),
    attempt('security', scanSecurity),
    attempt('accessibility', scanAccessibility),
    attempt('use', () => scanUse(options.press)),
    attempt('links', async () => {
      const outcome = await scanLinks(options.knownLinks ?? {});
      links = outcome.links;
      linkStatuses = outcome.statuses;
      return outcome.result;
    }),
  ]);

  const categories = [linkResult, use, errors, mobile, design, speed, security, accessibility];
  return { url, status, overall: overallScore(categories), categories, links, linkStatuses };
};
