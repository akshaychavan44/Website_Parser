// Opens a page the way a phone does, with the same phone mode as Chrome's developer tools: phone size, touch, and a
// website that is told it is on a phone. A narrow window has none of that, so many websites show their computer page in it.
import type { PhonePage } from './phone-page';
import { SCREENS, screenById, type Screen } from './screens';
import {
  CHECK_PHONES, PHONE_PORT, type CheckPhonesRequest, type PanelToPhone, type PhoneLook, type PhoneToPanel, type ScreenLook,
} from './types';
import { isRiskyUrl } from './urls';

const LOAD_TIMEOUT_MS = 10_000;
const SETTLE_MS = 800;
const RESIZE_MS = 300;
const LOADING_MS = 4_000;
const TIME_LIMIT_MS = 25_000;
/** Pictures of the live view are only asked for this often, to keep the computer quiet. */
const FRAME_GAP_MS = 50;
const OPEN_TABS = 'phone-tabs';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const version = /Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? '140';

/** The phone version of a website often has its own address, such as m.shop.example. */
const siteOf = (address: string) => new URL(address).hostname.replace(/^(?:www|m|mobile|touch)\./, '');

let isReady: Promise<void> | undefined;
const open = new Set<number>();
const remember = () => chrome.storage.session.set({ [OPEN_TABS]: [...open] });

/** Closes tabs left behind when Chrome stopped this file halfway. */
function closeLeftovers(): Promise<void> {
  isReady ??= chrome.storage.session.get(OPEN_TABS).then(async ({ [OPEN_TABS]: left }) => {
    if (Array.isArray(left)) await Promise.all(left.map((id: number) => chrome.tabs.remove(id).catch(() => undefined)));
  });
  return isReady;
}

class PhoneTab {
  private world: number | undefined;
  private script: Promise<string> | undefined;
  private readonly listeners = new Set<(method: string, params: Record<string, unknown>) => void>();
  private readonly onEvent = (source: chrome.debugger.Debuggee, method: string, params?: object) => {
    if (source.tabId !== this.id) return;
    const details = (params ?? {}) as Record<string, unknown>;
    if (method === 'Page.frameNavigated' && !(details.frame as { parentId?: string }).parentId) this.world = undefined;
    // Nobody can answer a question from a page in the background, and it would stop the page.
    if (method === 'Page.javascriptDialogOpening') void this.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => undefined);
    for (const listener of this.listeners) listener(method, details);
  };

  private constructor(private readonly id: number) {}

  static async open(near: chrome.tabs.Tab): Promise<PhoneTab> {
    await closeLeftovers();
    const { id } = await chrome.tabs.create({ url: 'about:blank', active: false, windowId: near.windowId, index: near.index + 1 });
    if (id === undefined) throw new Error('Chrome did not open the phone tab');
    open.add(id);
    const phone = new PhoneTab(id);
    try {
      await remember();
      await chrome.tabs.update(id, { muted: true });
      await chrome.debugger.attach({ tabId: id }, '1.3');
      chrome.debugger.onEvent.addListener(phone.onEvent);
      await phone.send('Page.enable');
      await phone.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await phone.send('Emulation.setUserAgentOverride', {
        userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 Mobile Safari/537.36`,
        platform: 'Linux armv81',
        userAgentMetadata: {
          brands: [{ brand: 'Chromium', version }, { brand: 'Google Chrome', version }],
          platform: 'Android', platformVersion: '14.0.0', architecture: '', model: 'Pixel 8', mobile: true,
        },
      });
      // Otherwise Chrome lets a page in the background sleep, and parts that fade in would stay hidden.
      await phone.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      return phone;
    } catch (error) {
      await phone.close();
      throw error;
    }
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    return chrome.debugger.sendCommand({ tabId: this.id }, method, params) as Promise<Record<string, unknown>>;
  }

  listen(listener: (method: string, params: Record<string, unknown>) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async resize({ width, height }: Screen): Promise<void> {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width, height, screenWidth: width, screenHeight: height, deviceScaleFactor: 2, mobile: true,
    });
  }

  /** False when the website's loading screen never left. */
  async load(url: string, screen: Screen, loadingMs = LOADING_MS): Promise<boolean> {
    await this.resize(screen);
    let stopListening = () => {};
    const loaded = new Promise<void>((resolve) => {
      stopListening = this.listen((method) => {
        if (method === 'Page.loadEventFired') resolve();
      });
      // A slow picture or advert must not stop the check, so after a while the page is used as it is.
      setTimeout(resolve, LOAD_TIMEOUT_MS);
    });
    try {
      const { errorText } = await this.send('Page.navigate', { url });
      if (errorText) throw new Error(`The page did not open: ${String(errorText)}`);
      await loaded;
    } finally {
      stopListening();
    }
    const isDrawn = await this.settle(loadingMs);
    const address = (await this.evaluate('location.href')) as string;
    if (!/^https?:/.test(address) || siteOf(address) !== siteOf(url)) throw new Error('The page led to another website');
    return isDrawn;
  }

  /** Many websites first open one page and then jump to their phone page, so this waits until the last one has content. */
  private async settle(loadingMs: number): Promise<boolean> {
    const deadline = Date.now() + LOAD_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (await this.run('hasContent')) {
        const isDrawn = await this.run('isDrawn', SETTLE_MS, loadingMs);
        if (await this.run('hasContent')) return isDrawn;
      }
      await wait(RESIZE_MS);
    }
    throw new Error('The page stayed empty');
  }

  /** Runs a function of `phone-page.ts` in the page. */
  async run<Name extends keyof PhonePage>(
    name: Name, ...args: Parameters<PhonePage[Name]>
  ): Promise<Awaited<ReturnType<PhonePage[Name]>>> {
    const call = `__webauditPhone.${name}(${args.map((arg) => JSON.stringify(arg)).join(',')})`;
    try {
      return (await this.evaluate(call)) as Awaited<ReturnType<PhonePage[Name]>>;
    } catch (error) {
      // Some websites open their phone page only after the first one has loaded.
      if (this.world !== undefined && !/context|navigated/i.test(String(error))) throw error;
      this.world = undefined;
      return (await this.evaluate(call)) as Awaited<ReturnType<PhonePage[Name]>>;
    }
  }

  private async evaluate(expression: string): Promise<unknown> {
    // A world of its own, so the website cannot see or change our code.
    if (this.world === undefined) {
      const { frameTree } = await this.send('Page.getFrameTree') as { frameTree: { frame: { id: string } } };
      const { executionContextId } = await this.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'webaudit' });
      this.script ??= fetch(chrome.runtime.getURL('phone.js')).then((file) => file.text());
      await this.evaluateIn(executionContextId as number, await this.script);
      this.world = executionContextId as number;
    }
    return this.evaluateIn(this.world, expression);
  }

  private async evaluateIn(contextId: number, expression: string): Promise<unknown> {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression, contextId, returnByValue: true, awaitPromise: true,
    }) as { result: { value?: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } } };
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  async close(): Promise<void> {
    chrome.debugger.onEvent.removeListener(this.onEvent);
    await chrome.debugger.detach({ tabId: this.id }).catch(() => undefined);
    await chrome.tabs.remove(this.id).catch(() => undefined); // The user may have closed it already.
    open.delete(this.id);
    await remember();
  }
}

/** Only the page the request comes from, and never an address that could change something. */
function mayOpen(url: string, sender: chrome.runtime.MessageSender): sender is chrome.runtime.MessageSender & { tab: chrome.tabs.Tab } {
  return sender.id === chrome.runtime.id && Boolean(sender.tab) && new URL(url).origin === sender.origin && !isRiskyUrl(new URL(url));
}

// ---- Checking the phone sizes --------------------------------------------------

const looksWrong = ({ problems, menu }: ScreenLook) => problems.length > 0 || (menu.links <= 1 && !menu.canOpen);

async function checkPhones(url: string, near: chrome.tabs.Tab): Promise<PhoneLook[]> {
  const deadline = Date.now() + TIME_LIMIT_MS;
  const screens = SCREENS.filter(({ isPhone }) => isPhone);
  const [first] = screens;
  if (!first) return [];
  const phone = await PhoneTab.open(near);
  try {
    // When the layer never leaves it is not a loading screen, so there is no point in waiting for it again.
    const loadingMs = (await phone.load(url, first)) ? LOADING_MS : 0;
    const looks: PhoneLook[] = [];
    for (const screen of screens) {
      await phone.resize(screen);
      await wait(RESIZE_MS);
      looks.push({ id: screen.id, first: await phone.run('look'), again: null });
    }
    // What looks wrong must look wrong twice, the second time opened from the start at that size.
    for (const look of looks) {
      if (!looksWrong(look.first) || Date.now() > deadline) continue;
      await phone.load(url, screenById(look.id), loadingMs);
      look.again = await phone.run('look');
    }
    return looks;
  } finally {
    await phone.close();
  }
}

// ---- The live phone view ---------------------------------------------------------

async function showLive(port: chrome.runtime.Port, near: chrome.tabs.Tab, url: string, screen: Screen): Promise<void> {
  let isWanted = true;
  let phone: PhoneTab | undefined;
  const post = (message: PhoneToPanel) => {
    if (isWanted) port.postMessage(message);
  };
  port.onDisconnect.addListener(() => {
    isWanted = false;
    void phone?.close();
  });
  try {
    phone = await PhoneTab.open(near);
    if (!isWanted) return void (await phone.close());
    const tab = phone;
    // Links that open a new tab would leave the phone, so they open inside it.
    await tab.send('Page.addScriptToEvaluateOnNewDocument', {
      source: "addEventListener('click', (event) => { const link = event.target.closest?.('a[target]'); if (link) link.target = '_self'; }, true);",
    });
    await tab.load(url, screen);
    tab.listen((method, params) => {
      if (method !== 'Page.screencastFrame') return;
      const { deviceWidth, deviceHeight } = params.metadata as { deviceWidth: number; deviceHeight: number };
      post({ type: 'frame', data: String(params.data), width: deviceWidth, height: deviceHeight });
      void wait(FRAME_GAP_MS).then(() => tab.send('Page.screencastFrameAck', { sessionId: params.sessionId })).catch(() => undefined);
    });
    port.onMessage.addListener((message: PanelToPhone) => {
      const fail = (error: unknown) => console.warn('WebAudit AI: the phone view did not react', error);
      if (message.type === 'touch') {
        const { kind, x, y } = message;
        tab.send('Input.dispatchTouchEvent', { type: kind, touchPoints: kind === 'touchEnd' ? [] : [{ x, y }] }).catch(fail);
      } else if (message.type === 'wheel') {
        const { x, y, deltaX, deltaY } = message;
        tab.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY }).catch(fail);
      } else if (message.type === 'point') {
        tab.run('point', message.selector, message.appearMs, message.isCalm).catch(() => false)
          .then((value) => post({ type: 'answer', id: message.id, value }));
      } else if (message.type === 'is-shown') {
        tab.run('isShown').catch(() => false).then((value) => post({ type: 'answer', id: message.id, value }));
      } else if (message.type === 'stop') {
        tab.run('stop').catch(fail);
      }
    });
    await tab.send('Page.startScreencast', { format: 'jpeg', quality: 85 });
    post({ type: 'ready' });
  } catch (error) {
    console.warn('WebAudit AI could not use the phone mode of Chrome', error);
    post({ type: 'failed' });
    await phone?.close();
  }
}

export function listenForPhones(): void {
  void closeLeftovers();

  chrome.runtime.onMessage.addListener((message: CheckPhonesRequest, sender, respond) => {
    if (message?.type !== CHECK_PHONES || !mayOpen(message.url, sender)) return false;
    checkPhones(message.url, sender.tab).then(respond, (error: unknown) => {
      console.warn('WebAudit AI could not use the phone mode of Chrome', error);
      respond(null);
    });
    return true;
  });

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== PHONE_PORT) return;
    const { sender } = port;
    const start = (message: PanelToPhone) => {
      if (message.type !== 'open') return;
      port.onMessage.removeListener(start);
      if (sender && mayOpen(message.url, sender)) void showLive(port, sender.tab, message.url, screenById(message.screen));
      else port.postMessage({ type: 'failed' } satisfies PhoneToPanel);
    };
    port.onMessage.addListener(start);
  });
}
