import { AI_KEY, ASK_AI, CHECK_KEY, HAS_KEY, OPEN_SETTINGS, type AiReply, type AiRequest, type KeyReply } from './ai/messages';
import { askAi, checkKey } from './ai/ask';
import { CrawlQueue } from './crawl';
import { deleteScans, savePictures, saveScan } from './history/store';
import { keepReport } from './keep-report';
import { listenForPhones } from './phone-tab';
import { buildReport } from './report';
import { isRiskyUrl } from './urls';
import type { CompanyReport } from './company-report';
import {
  ALLOW_COPY, CAPTURE, FIND_ERRORS, OPEN_DASHBOARD, OPEN_REPORT, REQUEST_ACCESS, SAVE_SCAN, SITE_SCAN_PORT, START_GUARD,
  type AllowCopyRequest, type CaptureAnswer, type CaptureRequest, type ErrorsAnswer, type LinkStatuses, type PageReport, type PanelToWorker, type Report, type SaveAnswer, type ScanOptions, type WorkerToPanel,
} from './types';

const PAGE_LOAD_TIMEOUT_MS = 20_000;
const PAGE_SCAN_TIMEOUT_MS = 90_000;
/** Lets pages that draw themselves with JavaScript finish before they are checked. */
const SETTLE_MS = 700;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ---- Opening the box -------------------------------------------------------

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
  const target = { tabId: tab.id };
  try {
    const [closed] = await chrome.scripting.executeScript({
      target,
      func: () => globalThis.__webauditPanel?.close() ?? false,
    });
    if (!closed?.result) await chrome.scripting.executeScript({ target, files: ['scanner.js', 'panel.js'] });
    await chrome.action.setBadgeText({ ...target, text: '' });
  } catch (error) {
    // Chrome blocks extensions on its own pages, the Web Store and similar.
    console.warn('WebAudit AI cannot run on this page', error);
    await chrome.action.setBadgeText({ ...target, text: '!' });
    await chrome.action.setTitle({ ...target, title: 'Chrome does not allow WebAudit AI on this page' });
  }
});

// ---- Permission to open the site's other pages -----------------------------

function sitePattern(origin: string): string {
  const { protocol, hostname } = new URL(origin);
  return `${protocol}//${hostname}/*`;
}

chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
  if (message !== REQUEST_ACCESS || !sender.origin) return false;
  // Must be called straight away: Chrome only allows it as a direct result of the click.
  chrome.permissions.request({ origins: [sitePattern(sender.origin)] }).then(
    (granted) => respond({ granted }),
    (error: unknown) => {
      console.warn('WebAudit AI could not ask for permission', error);
      respond({ granted: false });
    },
  );
  return true;
});

// ---- Pictures and the company report ----------------------------------------

/** Chrome allows two pictures a second. */
const CAPTURE_GAP_MS = 550;
let lastCapture = 0;

async function toAddress(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let start = 0; start < bytes.length; start += 0x8000) text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return `data:${blob.type};base64,${btoa(text)}`;
}

async function capture({ format, area, viewWidth }: CaptureRequest, tabId: number): Promise<string> {
  await wait(Math.max(0, lastCapture + CAPTURE_GAP_MS - Date.now()));
  lastCapture = Date.now();
  // Chrome photographs whichever tab is in front, so never take one of another website.
  const tab = await chrome.tabs.get(tabId);
  if (!tab.active) throw new Error('The website is not the tab in front');
  const whole = await chrome.tabs.captureVisibleTab(tab.windowId, { format, quality: 85 });
  if (!(await chrome.tabs.get(tabId)).active) throw new Error('The tab was changed while taking the picture');
  if (!area || !viewWidth) return whole;

  const image = await createImageBitmap(await (await fetch(whole)).blob());
  const scale = image.width / viewWidth;
  const canvas = new OffscreenCanvas(Math.round(area.width * scale), Math.round(area.height * scale));
  canvas.getContext('2d')?.drawImage(image, -Math.round(area.x * scale), -Math.round(area.y * scale));
  return toAddress(await canvas.convertToBlob({ type: `image/${format}`, quality: 0.85 }));
}

interface OpenReportRequest {
  type: typeof OPEN_REPORT;
  report: CompanyReport;
  /** The saved scan it was made from, which gets its pictures. */
  scan: number | null;
}

async function openReport({ report, scan }: OpenReportRequest, tab: chrome.tabs.Tab): Promise<void> {
  await chrome.tabs.create({ url: await keepReport(report), windowId: tab.windowId, index: tab.index + 1 });
  const pictures = report.bugs.flatMap(({ id, picture }) => (picture ? [[id, picture] as const] : []));
  if (scan === null || pictures.length === 0) return;
  // The report is already open, so a failure here only means fewer pictures in "My websites".
  await savePictures(scan, Object.fromEntries(pictures)).catch((error: unknown) => console.warn('WebAudit AI could not keep the pictures', error));
}

chrome.runtime.onMessage.addListener((message: CaptureRequest | OpenReportRequest, sender, respond) => {
  const { tab } = sender;
  if (sender.id !== chrome.runtime.id || !tab?.id) return false;
  const answer = (value: CaptureAnswer) => respond(value);
  const fail = (error: unknown) => answer({ error: error instanceof Error ? error.message : String(error) });
  if (message.type === CAPTURE) {
    capture(message, tab.id).then((picture) => answer({ picture }), fail);
    return true;
  }
  if (message.type === OPEN_REPORT) {
    openReport(message, tab).then(() => answer({}), fail);
    return true;
  }
  return false;
});

// ---- My websites --------------------------------------------------------------

chrome.runtime.onMessage.addListener((message: { type: typeof SAVE_SCAN; report: Report; replaces?: number | null } | { type: typeof OPEN_DASHBOARD }, sender, respond) => {
  const { tab } = sender;
  if (sender.id !== chrome.runtime.id || !tab) return false;
  if (message.type === SAVE_SCAN) {
    // A private window promises to leave nothing behind.
    const { report, replaces } = message;
    const save = async () => {
      const id = await saveScan(report);
      if (typeof replaces === 'number') await deleteScans([replaces]);
      return id;
    };
    const saving = tab.incognito ? Promise.resolve(null) : save();
    saving.then((id) => respond({ id } satisfies SaveAnswer), (error: unknown) => respond({ error: String(error) } satisfies SaveAnswer));
    return true;
  }
  if (message.type === OPEN_DASHBOARD) {
    chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html'), windowId: tab.windowId, index: tab.index + 1 }).then(
      () => respond(true),
      (error: unknown) => {
        console.warn('WebAudit AI could not open My websites', error);
        respond(false);
      },
    );
    return true;
  }
  return false;
});

// ---- AI help ----------------------------------------------------------------

// Saved things, such as the AI key, are only for this extension's own pages. Code running in websites cannot read them.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.runtime.onMessage.addListener((message: AiRequest, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (message.type === ASK_AI) {
    chrome.storage.local.get(AI_KEY).then(async (saved): Promise<AiReply> => {
      const key: unknown = saved[AI_KEY];
      return typeof key === 'string' && key ? askAi(key, message.question) : { problem: 'no-key' };
    }).then(respond, () => respond({ problem: 'failed' } satisfies AiReply));
    return true;
  }
  if (message.type === HAS_KEY) {
    chrome.storage.local.get(AI_KEY).then((saved) => respond(Boolean(saved[AI_KEY])), () => respond(false));
    return true;
  }
  if (message.type === CHECK_KEY) {
    checkKey(message.key).then((problem) => respond({ problem } satisfies KeyReply));
    return true;
  }
  if (message.type === OPEN_SETTINGS) void chrome.runtime.openOptionsPage();
  return false;
});

// ---- Trying buttons safely --------------------------------------------------

chrome.runtime.onMessage.addListener((message: { type?: string }, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.tab?.id || message.type !== START_GUARD) return false;
  // It starts in every frame but only acts in the hidden copy. Without it the scanner presses nothing.
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id, allFrames: true }, files: ['guard.js'], world: 'MAIN', injectImmediately: true,
  }).then(() => respond(true), (error: unknown) => {
    console.warn('WebAudit AI could not start the guard', error);
    respond(false);
  });
  return true;
});

// ---- Websites that do not allow a hidden copy ----------------------------------

// Such a website tells browsers not to show it inside another page. That protects its visitors from other websites,
// so it is only lifted for the website inside itself, in the tab being checked, while the copy loads.
const copiesLoading = new Map<number, number>();
const COPY_LOAD_LIMIT_MS = 30_000;

async function allowCopy(tabId: number, hostname: string, isAllowed: boolean): Promise<void> {
  const loading = Math.max(0, (copiesLoading.get(tabId) ?? 0) + (isAllowed ? 1 : -1));
  copiesLoading.set(tabId, loading);
  if (loading > 1 || (loading === 1 && !isAllowed)) return;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [tabId],
    addRules: loading === 0 ? [] : [{
      id: tabId,
      condition: { tabIds: [tabId], resourceTypes: ['sub_frame'], requestDomains: [hostname], initiatorDomains: [hostname] },
      action: {
        type: 'modifyHeaders',
        responseHeaders: ['x-frame-options', 'content-security-policy'].map((header) => ({ header, operation: 'remove' as const })),
      },
    }],
  });
}

// Nothing is loading when this file starts, so whatever is left is from a check that was cut off.
void chrome.declarativeNetRequest.getSessionRules().then((left) =>
  (left.length > 0 && copiesLoading.size === 0 ? chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: left.map(({ id }) => id) }) : undefined));

chrome.runtime.onMessage.addListener((message: AllowCopyRequest, sender, respond) => {
  const tabId = sender.tab?.id;
  if (sender.id !== chrome.runtime.id || !tabId || !sender.origin || message.type !== ALLOW_COPY) return false;
  const { hostname } = new URL(sender.origin);
  allowCopy(tabId, hostname, message.isAllowed).then(() => respond(true), (error: unknown) => {
    console.warn('WebAudit AI could not open a hidden copy', error);
    respond(false);
  });
  if (message.isAllowed) {
    // In case the page is closed before it says that it is done.
    setTimeout(() => {
      if (!copiesLoading.get(tabId)) return;
      copiesLoading.set(tabId, 1);
      void allowCopy(tabId, hostname, false);
    }, COPY_LOAD_LIMIT_MS);
  }
  return true;
});

// ---- Phone mode ----------------------------------------------------------------

listenForPhones();

// ---- Whole website scan ----------------------------------------------------

async function waitUntilLoaded(tabId: number, origin: string, isCancelled: () => boolean): Promise<void> {
  const deadline = Date.now() + PAGE_LOAD_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (isCancelled()) throw new Error('Scan cancelled');
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete' && !tab.pendingUrl) {
      // The address is only visible for the site we were given access to.
      if (!tab.url || new URL(tab.url).origin !== origin) throw new Error('Page led to another website');
      return;
    }
    await wait(200);
  }
  throw new Error('Page took too long to load');
}

async function scanInNewTab(
  url: string, windowId: number, index: number, options: ScanOptions, isCancelled: () => boolean,
): Promise<PageReport> {
  const tab = await chrome.tabs.create({ url, active: false, windowId, index });
  const tabId = tab.id;
  if (tabId === undefined) throw new Error('Chrome did not open the page');
  try {
    await chrome.tabs.update(tabId, { muted: true });
    await waitUntilLoaded(tabId, new URL(url).origin, isCancelled);
    await wait(SETTLE_MS);
    const target = { tabId };
    await chrome.scripting.executeScript({ target, files: ['scanner.js'] });
    const [outcome] = await Promise.race([
      chrome.scripting.executeScript({
        target,
        func: (scanOptions: ScanOptions) => globalThis.__webauditScan?.(scanOptions),
        args: [options],
      }),
      wait(PAGE_SCAN_TIMEOUT_MS).then(() => {
        throw new Error('Page took too long to check');
      }),
    ]);
    if (!outcome?.result) throw new Error('Page returned no result');
    return outcome.result as PageReport;
  } finally {
    await chrome.tabs.remove(tabId).catch(() => undefined); // The user may have closed it already.
  }
}

/** Notes the errors of every page of the website that opens while `work` runs. */
async function withRecorder<T>(tabId: number, origin: string, work: () => Promise<T>): Promise<T> {
  const id = `recorder-${tabId}`;
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => undefined); // Left by a crash.
    await chrome.scripting.registerContentScripts([{
      id, matches: [sitePattern(origin)], js: ['recorder.js'],
      runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false,
    }]);
    return await work();
  } finally {
    await chrome.scripting.unregisterContentScripts({ ids: [id] }).catch(() => undefined);
  }
}

/** The open page has already loaded, so its errors can only be caught by opening it again. Needs `withRecorder`. */
async function findErrors(url: string, tab: chrome.tabs.Tab, isCancelled: () => boolean): Promise<ErrorsAnswer> {
  const again = await scanInNewTab(url, tab.windowId, tab.index + 1, { onlyErrors: true }, isCancelled);
  return again.categories.find(({ id }) => id === 'errors') ?? null;
}

chrome.runtime.onMessage.addListener((message: { type: typeof FIND_ERRORS }, sender, respond) => {
  const { tab, origin, url } = sender;
  if (sender.id !== chrome.runtime.id || message.type !== FIND_ERRORS || !tab?.id || !origin || !url) return false;
  const tabId = tab.id;
  const find = async (): Promise<ErrorsAnswer> => {
    if (isRiskyUrl(new URL(url)) || !(await chrome.permissions.contains({ origins: [sitePattern(origin)] }))) return null;
    return withRecorder(tabId, origin, () => findErrors(url, tab, () => false));
  };
  find().then(respond, (error: unknown) => {
    console.warn('WebAudit AI could not check the open page for code errors', error);
    respond(null);
  });
  return true;
});

const isBroken = (statuses: LinkStatuses, url: string) => (statuses[url] ?? 0) >= 400;

chrome.runtime.onConnect.addListener((port) => {
  const tab = port.sender?.tab;
  const origin = port.sender?.origin;
  if (port.name !== SITE_SCAN_PORT || !tab || !origin) return;

  let connected = true;
  let stopped = false;
  let started = false;
  // Closing the box or leaving the page ends the scan.
  port.onDisconnect.addListener(() => {
    connected = false;
  });
  const send = (message: WorkerToPanel) => {
    if (connected) port.postMessage(message);
  };
  const isCancelled = () => stopped || !connected;

  async function run(firstPage: PageReport): Promise<void> {
    if (!tab?.id || !origin) return;
    await withRecorder(tab.id, origin, () => visitPages(firstPage));
  }

  async function visitPages(firstPage: PageReport): Promise<void> {
    if (!origin || !tab) return;
    if (new URL(firstPage.url).origin !== origin) throw new Error('First page is from another website');
    if (!(await chrome.permissions.contains({ origins: [sitePattern(origin)] }))) {
      throw new Error('Permission for this website is missing');
    }
    const queue = new CrawlQueue(firstPage.url);
    const statuses: LinkStatuses = { ...firstPage.linkStatuses };
    const pages = [firstPage];
    let pagesSkipped = 0;
    queue.add(firstPage.links);

    send({ type: 'progress', current: 1, total: queue.total, url: firstPage.url });
    try {
      const errors = await findErrors(firstPage.url, tab, isCancelled);
      firstPage.categories = firstPage.categories.map((category) => (category.id === 'errors' ? errors ?? category : category));
    } catch (error) {
      if (!isCancelled()) console.warn('WebAudit AI could not check the open page for code errors', error);
    }

    while (!isCancelled()) {
      const url = queue.next((candidate) => isBroken(statuses, candidate));
      if (url === null) break;
      send({ type: 'progress', current: queue.current, total: queue.total, url });
      try {
        const page = await scanInNewTab(url, tab.windowId, tab.index + 1, { knownLinks: statuses, press: 'main-part' }, isCancelled);
        if (page.status >= 400) {
          // An error page says nothing about the quality of the website.
          statuses[url] = page.status;
          pagesSkipped += 1;
          continue;
        }
        Object.assign(statuses, page.linkStatuses);
        pages.push(page);
        queue.add(page.links);
      } catch (error) {
        if (isCancelled()) break;
        console.warn(`WebAudit AI skipped ${url}`, error);
        pagesSkipped += 1;
      }
    }
    send({ type: 'done', report: buildReport('site', pages, { pagesSkipped, stoppedEarly: stopped }) });
  }

  port.onMessage.addListener((message: PanelToWorker) => {
    if (message.type === 'stop') stopped = true;
    if (message.type !== 'start' || started) return; // Pings only keep this worker awake.
    started = true;
    run(message.firstPage).catch((error: unknown) => {
      console.error('WebAudit AI site scan failed', error);
      send({ type: 'failed', message: 'The website scan stopped because of a problem. Please try again.' });
    });
  });
});
