/** Anything requested after the first scan began may be one of our own checks. */
let firstScanAt: number | undefined;

export function markScanStart(): void {
  firstScanAt ??= performance.now();
}

/** Whether it happened before our first check. Our own scrolling and pictures must not count against the website. */
export const isFromPage = ({ startTime }: PerformanceEntry): boolean => startTime < (firstScanAt ?? Infinity);

/** Files the page itself asked for. */
export function pageFiles(): PerformanceResourceTiming[] {
  return (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(isFromPage);
}
