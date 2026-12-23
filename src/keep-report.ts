import type { CompanyReport } from './company-report';
import { REPORT_KEY } from './types';

const REPORTS_KEPT = 3;

/** Holds a company report until Chrome is closed and returns the address of its page. */
export async function keepReport(report: CompanyReport): Promise<string> {
  const old = Object.keys(await chrome.storage.session.get(null)).filter((key) => key.startsWith(REPORT_KEY)).sort();
  await chrome.storage.session.remove(old.slice(0, Math.max(0, old.length - REPORTS_KEPT + 1)));
  const id = `${Date.now()}`;
  await chrome.storage.session.set({ [REPORT_KEY + id]: report });
  return chrome.runtime.getURL(`report.html#${id}`);
}
