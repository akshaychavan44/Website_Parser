import { opacityOfColor } from './scanner/dom';
import type { Screen } from './screens';
import { ALLOW_COPY, type AllowCopyRequest } from './types';
import { isRiskyUrl } from './urls';

const LOADING_POLL_MS = 200;
const LOAD_TIMEOUT_MS = 10_000;

export type OpenFrame = { frame: HTMLIFrameElement; view: Window };

export function resizeFrame(frame: HTMLIFrameElement, { width, height }: Pick<Screen, 'width' | 'height'>): void {
  frame.style.setProperty('width', `${width}px`);
  frame.style.setProperty('height', `${height}px`);
}

/** What is known about this website's rule against being shown inside another page. */
let rule: 'none seen' | 'can be lifted' | 'cannot be lifted' = 'none seen';

const allowCopy = (isAllowed: boolean) =>
  chrome.runtime.sendMessage<AllowCopyRequest, boolean>({ type: ALLOW_COPY, isAllowed }).catch(() => false);

/** Opens the current page again at another screen size. null when the site blocks that or is too slow. */
export async function openFrame(parent: Node, screen: Screen, withForms = false): Promise<OpenFrame | null> {
  if (isRiskyUrl(new URL(location.href)) || rule === 'cannot be lifted') return null;
  if (rule === 'none seen') {
    const opened = await tryToOpen(parent, screen, withForms);
    if (opened !== 'refused') return opened;
  }
  // The rule protects against other websites. Here the website is only shown inside itself, in this tab, for a moment.
  try {
    const opened = await allowCopy(true) ? await tryToOpen(parent, screen, withForms) : 'refused';
    rule = opened === 'refused' ? 'cannot be lifted' : 'can be lifted';
    return opened === 'refused' ? null : opened;
  } finally {
    void allowCopy(false);
  }
}

async function tryToOpen(parent: Node, screen: Screen, withForms: boolean): Promise<OpenFrame | 'refused' | null> {
  const frame = document.createElement('iframe');
  // No pop-ups, alerts, sound or taking over the tab.
  frame.setAttribute('sandbox', `allow-scripts allow-same-origin${withForms ? ' allow-forms' : ''}`);
  frame.allow = "autoplay 'none'; camera 'none'; microphone 'none'; geolocation 'none'";
  frame.title = `${screen.name} view`;
  frame.style.setProperty('border', '0');
  frame.style.setProperty('display', 'block');
  resizeFrame(frame, screen);
  // A slow picture or advert must not stop the check, so after a while the page is used as it is.
  const loaded = new Promise<void>((resolve) => {
    frame.addEventListener('load', () => resolve(), { once: true });
    setTimeout(resolve, LOAD_TIMEOUT_MS);
  });
  frame.src = location.href;
  parent.appendChild(frame);
  try {
    await loaded;
    const view = frame.contentWindow;
    if (view && view.location.origin === location.origin && view.document.readyState !== 'loading' &&
      view.document.body?.childElementCount) {
      // Phones do not lose width to a scroll bar.
      view.document.documentElement.style.setProperty('scrollbar-width', 'none');
      return { frame, view };
    }
  } catch {
    // Only the error page Chrome shows instead of a refused page cannot be read.
    frame.remove();
    return 'refused';
  }
  frame.remove();
  return null;
}

/** A layer that hides the whole screen, such as a spinning logo while the website starts. */
function hasLoadingScreen(view: Window): boolean {
  const { innerWidth: width, innerHeight: height, document: page } = view;
  for (let layer = page.elementFromPoint(width / 2, height / 2); layer && layer !== page.body; layer = layer.parentElement) {
    const style = view.getComputedStyle(layer);
    const box = layer.getBoundingClientRect();
    if (style.position === 'fixed' && opacityOfColor(style.backgroundColor) > 0.9 &&
      box.width >= width * 0.95 && box.height >= height * 0.95) return true;
  }
  return false;
}

/** Gives a page time to draw itself, and longer while a loading screen is up. False when that screen never left. */
export async function waitUntilDrawn(view: Window, settleMs: number, loadingMs: number): Promise<boolean> {
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  await wait(settleMs);
  if (!hasLoadingScreen(view)) return true;
  const deadline = Date.now() + loadingMs;
  while (hasLoadingScreen(view)) {
    if (Date.now() > deadline) return false;
    await wait(LOADING_POLL_MS);
  }
  await wait(settleMs); // Loading screens fade out, and the page often moves in behind them.
  return true;
}
