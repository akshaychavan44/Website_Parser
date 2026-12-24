import { buildCompanyReport, realBugs } from '../company-report';
import type { Picture } from '../picture';
import { buildReport } from '../report';
import { SCREENS } from '../screens';
import {
  FIND_ERRORS, OPEN_DASHBOARD, OPEN_REPORT, PANEL_TAG, REQUEST_ACCESS, SAVE_SCAN, SITE_SCAN_PORT,
  type ErrorsAnswer, type OpenReportRequest, type PageReport, type PanelToWorker, type Report, type SaveAnswer, type SaveScanRequest, type WorkerToPanel,
} from '../types';
import { aiActions } from './ai-actions';
import { FADE_IN_MS, SLIDER_WAIT_MS, Spotlight } from './spotlight';
import { styles } from './styles';
import { busyView, h, icon, messageView, reportView, type Actions, type PageActions } from './view';

declare const __SHADOW_MODE__: ShadowRootMode;

declare global {
  var __webauditPanel: { close(): boolean } | undefined;
}

/** Chrome puts an extension's worker to sleep after 30 quiet seconds. */
const KEEP_AWAKE_MS = 20_000;
/** Keeps the report small enough to hold in memory. */
const MAX_PICTURES = 12;
/** Places tried per bug, as the first one may be in a closed menu or slider. */
const PLACES_TRIED = 3;
/** After this the results are shown with the pictures taken so far. */
const PICTURES_TIME_MS = 40_000;
/** The box is always the newest one, but Chrome keeps the old background part until the extension is reloaded. */
const OUT_OF_DATE = 'WebAudit AI was updated. Open chrome://extensions, press the reload arrow on WebAudit AI, then reload this page.';

const withErrors = (page: PageReport, errors: ErrorsAnswer): PageReport => (errors
  ? { ...page, categories: page.categories.map((category) => (category.id === 'errors' ? errors : category)) } : page);

function openPanel(): void {
  // Left over if the extension was updated while a box was open.
  document.querySelectorAll(PANEL_TAG).forEach((old) => old.remove());

  const host = document.createElement(PANEL_TAG);
  const root = host.attachShadow({ mode: __SHADOW_MODE__ });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  root.adoptedStyleSheets = [sheet];

  const siteName = h('div', { class: 'host' });
  const closeButton = h('button', { type: 'button', class: 'close', 'aria-label': 'Close' }, icon('M18 6 6 18M6 6l12 12'));
  const body = h('div', { class: 'body' });
  const footer = h('footer');
  root.append(
    h('section', { class: 'box', role: 'dialog', 'aria-label': 'WebAudit AI results' },
      h('header', {}, h('div', { class: 'site' }, h('div', { class: 'name' }, 'WebAudit AI'), siteName), closeButton),
      body, footer),
  );

  let port: chrome.runtime.Port | undefined;
  let keepAwake: ReturnType<typeof setInterval> | undefined;
  let open = true;

  const spotlight = new Spotlight(host, root);

  function download(address: string, title: string): void {
    const slug = `${location.hostname}-${title}`.toLowerCase().replace(/[^a-z0-9.]+/g, '-');
    const link = h('a', { href: address, download: `${slug}.png`, hidden: '' });
    root.append(link);
    link.click();
    link.remove();
  }

  const pageActions: PageActions = {
    findErrors: () => void reopenForErrors(),
    showPlace: (place) => spotlight.show(place),
    openScreen: (screen) => spotlight.openScreen(screen),
    async savePicture(place, title) {
      const picture = await spotlight.picture(place, 'png', SLIDER_WAIT_MS);
      if (picture) download(picture.image, title);
      return picture !== null;
    },
  };

  const actions: Actions = { ai: aiActions(), page: pageActions };

  /** A message above the results, instead of a button that seems to do nothing. */
  function tell(message: string): void {
    body.querySelector('.told')?.remove();
    const told = messageView(message);
    told.classList.add('told');
    body.prepend(told);
    body.scrollTop = 0;
  }

  async function openDashboard(): Promise<void> {
    const isOpen = await chrome.runtime.sendMessage({ type: OPEN_DASHBOARD }).catch(() => false) as boolean | undefined;
    if (!isOpen) tell(OUT_OF_DATE);
  }

  /** null without permission to open the website, or when it did not work. */
  const findErrors = () => chrome.runtime.sendMessage<{ type: string }, ErrorsAnswer | undefined>({ type: FIND_ERRORS })
    .then((errors) => errors ?? null, () => null);


  /** Results shown now, and where each was saved in "My websites". */
  let current: Report | undefined;
  let shownPage: PageReport | undefined;
  const saved = new WeakMap<Report, Promise<number | null>>();
  /** By problem. */
  const pictures = new WeakMap<Report, Map<string, Picture>>();

  /** `replaces` is the same scan before something was added to it. */
  function keep(report: Report, replaces?: Report): void {
    const send = async () => {
      const old = replaces ? (await saved.get(replaces)) ?? null : null;
      const message: SaveScanRequest = { type: SAVE_SCAN, report, replaces: old, pictures: Object.fromEntries(pictures.get(report) ?? []) };
      return chrome.runtime.sendMessage<typeof message, SaveAnswer | undefined>(message);
    };
    const saving = send().then((answer) => {
      if (!answer) throw new Error('The background part does not know this message');
      if ('error' in answer) throw new Error(answer.error);
      return answer.id;
    });
    saved.set(report, saving.catch((error: unknown) => {
      console.error('WebAudit AI could not save this scan', error);
      if (open && current === report) tell(`These results could not be saved in "My websites". ${chrome.runtime?.id ? '' : OUT_OF_DATE}`.trim());
      return null;
    }));
  }

  /** Photographs every problem that has none yet. Each picture is optional: without one the card shows a drawing. */
  async function takePictures(report: Report): Promise<void> {
    const taken = new Map(pictures.get(report));
    pictures.set(report, taken);
    // Only the open page can be photographed, and only while it is in front.
    if (document.hidden) return;
    const wanted = realBugs(report).slice(0, MAX_PICTURES).flatMap(({ id, pages }) => {
      const page = pages.find(({ url }) => url.split('#')[0] === location.href.split('#')[0]);
      const places = page?.places.filter(({ selector, screens }) => selector || screens).slice(0, PLACES_TRIED) ?? [];
      const screen = SCREENS.findIndex((candidate) => candidate.id === places[0]?.screens?.[0]);
      return places.length > 0 && !taken.has(id) ? [{ id, places, screen }] : [];
    });
    if (wanted.length === 0) return;
    // Opening another screen size takes long, so everything on the same one is photographed together.
    wanted.sort((a, b) => a.screen - b.screen);
    const before = scrollY;
    const deadline = Date.now() + PICTURES_TIME_MS;
    spotlight.canTakePictures = true;
    for (const [index, { id, places }] of wanted.entries()) {
      show([busyView(`Taking picture ${index + 1} of ${wanted.length}`, 'Keep this tab in front.', (index / wanted.length) * 100)], []);
      for (const place of places) {
        if (Date.now() > deadline || !spotlight.canTakePictures) break;
        const picture = await spotlight.picture(place, 'jpeg', FADE_IN_MS).catch(() => null);
        if (!open) return;
        if (!picture) continue;
        taken.set(id, picture);
        break;
      }
    }
    spotlight.clear();
    scrollTo({ top: before, behavior: 'instant' });
  }

  /** Shows new results with their pictures, and saves them. */
  async function finish(report: Report, firstPage: PageReport): Promise<void> {
    await takePictures(report);
    if (!open) return;
    showReport(report, firstPage);
    keep(report);
  }

  async function makeReport(report: Report, firstPage: PageReport): Promise<void> {
    const had = pictures.get(report)?.size ?? 0;
    // Something that was hidden after the scan may be visible now.
    await takePictures(report);
    if (!open) return;
    const taken = pictures.get(report) ?? new Map<string, Picture>();
    let problem: string | undefined;
    try {
      const images = new Map([...taken].map(([id, { image }]) => [id, image]));
      const message: OpenReportRequest = {
        type: OPEN_REPORT, report: buildCompanyReport(report, images, new Date()), scan: (await saved.get(report)) ?? null,
        pictures: taken.size > had ? Object.fromEntries(taken) : null,
      };
      problem = (await chrome.runtime.sendMessage<typeof message, { error?: string }>(message)).error;
    } catch (error) {
      problem = String(error);
    }
    if (problem) console.error('WebAudit AI could not open the report', problem);
    if (open) showReport(report, firstPage, problem ? 'The report could not be opened. Reload this page and try again.' : undefined);
  }

  function disconnect(): void {
    clearInterval(keepAwake);
    port?.disconnect();
    port = undefined;
  }

  function close(): boolean {
    open = false;
    disconnect();
    spotlight.clear();
    host.remove();
    globalThis.__webauditPanel = undefined;
    return true;
  }

  function button(text: string, className: string, onClick: () => void): HTMLButtonElement {
    const element = h('button', { type: 'button', class: className }, text);
    element.addEventListener('click', (event) => {
      if (event.isTrusted) onClick(); // Ignore clicks faked by the page.
    });
    return element;
  }

  function show(content: Node[], buttons: HTMLElement[]): void {
    body.replaceChildren(...content);
    footer.replaceChildren(...buttons);
    footer.hidden = buttons.length === 0;
    body.scrollTop = 0;
  }

  function showReport(report: Report, firstPage: PageReport, message?: string): void {
    current = report;
    shownPage = firstPage;
    const siteButton = button(
      report.scope === 'site' ? 'Scan website again' : 'Scan whole website', 'main',
      () => void scanSite(report, firstPage),
    );
    show(
      [...(message ? [messageView(message)] : []), ...reportView(report, actions, pictures.get(report) ?? new Map())],
      [
        siteButton, button(report.scope === 'site' ? 'This page' : 'Scan again', 'side', () => void scanPage()),
        ...(realBugs(report).length > 0
          ? [button('Make company report', 'side grow', () => void makeReport(report, firstPage))]
          : []),
        button('My websites', 'side grow', () => void openDashboard()),
      ],
    );
  }

  async function scanPage(): Promise<void> {
    spotlight.clear();
    siteName.textContent = location.host;
    show([busyView('Checking this page', 'Trying it on six screen sizes too. This can take up to half a minute.')], []);
    try {
      if (!globalThis.__webauditScan) throw new Error('Scanner is not loaded');
      const scanned = await globalThis.__webauditScan();
      if (!open) return;
      const page = withErrors(scanned, await findErrors());
      if (!open) return;
      const report = buildReport('page', [page]);
      if (page.status < 400) {
        await finish(report, page);
        return;
      }
      const reason = page.status === 401 || page.status === 403
        ? `This website refused to show the page (error ${page.status})`
        : `This address shows an error page (${page.status})`;
      show([messageView(`${reason}, so there is nothing fair to score.`)], [
        button('Try again', 'main', () => void scanPage()),
        button('Score it anyway', 'side', () => showReport(report, page)),
      ]);
    } catch (error) {
      console.error('WebAudit AI page scan failed', error);
      if (open) {
        show([messageView('This page could not be checked. Reload it and try again.')],
          [button('Try again', 'main', () => void scanPage())]);
      }
    }
  }

  async function reopenForErrors(): Promise<void> {
    if (!current || !shownPage) return;
    const [report, page] = [current, shownPage];
    // Ask first and at once: Chrome links the permission question to this click.
    const access = chrome.runtime.sendMessage<string, { granted: boolean } | undefined>(REQUEST_ACCESS).catch(() => undefined);
    show([busyView('Waiting for your permission', 'Chrome may ask to let WebAudit AI open this website by itself.')], []);
    const answer = await access;
    if (!open) return;
    if (!answer?.granted) {
      showReport(report, page, answer ? 'Permission was not given, so page errors were not checked.' : OUT_OF_DATE);
      return;
    }
    show([busyView('Looking for page errors', 'The page opens once more in a background tab, which closes by itself.')], []);
    const errors = await findErrors();
    if (!open) return;
    if (!errors) {
      showReport(report, page, 'The page could not be opened again, so page errors were not checked.');
      return;
    }
    const checked = withErrors(page, errors);
    const complete = buildReport('page', [checked]);
    pictures.set(complete, new Map(pictures.get(report)));
    showReport(complete, checked);
    keep(complete, report);
  }

  async function scanSite(previous: Report, firstPage: PageReport): Promise<void> {
    // Ask first and at once: Chrome links the permission question to this click.
    const access = chrome.runtime.sendMessage<string, { granted: boolean }>(REQUEST_ACCESS);
    show([busyView('Waiting for your permission', "Chrome may ask to let WebAudit AI open this site's other pages.")], []);
    let granted = false;
    try {
      granted = (await access).granted;
    } catch (error) {
      console.warn('WebAudit AI lost contact with its background worker', error);
      if (open) showReport(previous, firstPage, 'The extension was updated. Reload this page and try again.');
      return;
    }
    if (!open) return;
    if (!granted) {
      showReport(previous, firstPage, 'Permission was not given, so the other pages were not checked.');
      return;
    }

    if (previous.scope === 'site') {
      // Check this page afresh so links fixed since the last scan are not still shown as broken.
      show([busyView('Checking this page', 'The other pages come next.')], []);
      firstPage = (await globalThis.__webauditScan?.()) ?? firstPage;
      if (!open) return;
    }

    const connection = chrome.runtime.connect({ name: SITE_SCAN_PORT });
    const send = (message: PanelToWorker) => connection.postMessage(message);
    port = connection;
    keepAwake = setInterval(() => send({ type: 'ping' }), KEEP_AWAKE_MS);

    const stopButton = button('Stop and show results', 'side', () => {
      stopButton.disabled = true;
      stopButton.textContent = 'Stopping…';
      send({ type: 'stop' });
    });
    show([busyView('Looking for pages', 'Keep this page open until the scan ends.')], [stopButton]);

    connection.onMessage.addListener((message: WorkerToPanel) => {
      if (message.type === 'progress') {
        const percent = Math.round(((message.current - 1) / message.total) * 100);
        const title = `Checking page ${message.current} of ${message.total}`;
        body.replaceChildren(busyView(title, new URL(message.url).pathname, percent));
        return;
      }
      disconnect();
      if (message.type === 'done') void finish(message.report, firstPage);
      else showReport(previous, firstPage, message.message);
    });
    connection.onDisconnect.addListener(() => {
      if (port !== connection) return; // We ended it ourselves.
      disconnect();
      showReport(previous, firstPage, 'The website scan was interrupted. Please try again.');
    });
    send({ type: 'start', firstPage });
  }

  closeButton.addEventListener('click', close);
  root.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key !== 'Escape') return;
    if (root.querySelector('.preview')) spotlight.clear();
    else close();
  });

  globalThis.__webauditPanel = { close };
  document.documentElement.append(host);
  void scanPage();
}

openPanel();
