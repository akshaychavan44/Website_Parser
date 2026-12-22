/** Anything requested after the first scan began may be one of our own checks. */
let firstScanAt: number | undefined;

export function markScanStart(): void {
  firstScanAt ??= performance.now();
}

/** Files the page itself asked for. */
export function pageFiles(): PerformanceResourceTiming[] {
  const limit = firstScanAt ?? Infinity;
  return (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).filter(
    (file) => file.startTime < limit,
  );
}
