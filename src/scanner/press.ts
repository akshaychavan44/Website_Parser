import { openFrame, waitUntilDrawn, type OpenFrame } from '../frame';
import type { Screen } from '../screens';
import { GUARD_FORMS, GUARD_MARK, GUARD_READY, START_GUARD, USE_EVENT, type PageError, type UseSignal } from '../types';
import { ownErrors } from './errors';

const SETTLE_MS = 800;
const LOADING_MS = 4_000;
const GUARD_TIMEOUT_MS = 4_000;
const POLL_MS = 50;
/** After the first sign of life, time for a crash to show up too. */
const CRASH_MS = 150;

/** Crashes caused by the limits of the hidden copy, not by the website. */
const COPY_LIMITS = /SecurityError|sandbox|permission|cross-origin|Failed to fetch|NetworkError|Content Security Policy/i;

/** Parts that every page of a website has. */
export const SHARED_PARTS = 'header, nav, footer';

export const nameOf = (element: Element) =>
  (element.textContent?.trim() || element.getAttribute('aria-label') || element.getAttribute('title') || (element as HTMLInputElement).value || '');

export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface Reaction {
  /** Anything at all happened. */
  reacted: boolean;
  /** Where it tried to go. */
  movedTo: string | null;
  crashes: PageError[];
  /** How a form was sent, if it was. */
  sent: 'by code' | 'by browser' | null;
  /** Something other than sending a form happened. */
  didMore: boolean;
}

export const siteCrashes = ({ crashes }: Reaction): PageError[] =>
  ownErrors(crashes, location.origin).filter(({ message }) => !COPY_LIMITS.test(message));

/** Copies that could not be made safe, one after another. Each one can cost many seconds. */
let failures = 0;
const MAX_FAILURES = 2;

/** A new scan gets a new chance. */
export const forgetFailures = () => { failures = 0; };

/** Opens a hidden copy in which pressing is safe; null when that cannot be guaranteed. */
export async function openSafeCopy(parent: Node, screen: Screen, withForms = false): Promise<OpenFrame | null> {
  if (failures >= MAX_FAILURES) return null;
  const copy = await makeSafeCopy(parent, screen, withForms);
  failures = copy ? 0 : failures + 1;
  return copy;
}

async function makeSafeCopy(parent: Node, screen: Screen, withForms: boolean): Promise<OpenFrame | null> {
  const opened = await openFrame(parent, screen, withForms);
  if (!opened) return null;
  const { frame, view } = opened;
  await waitUntilDrawn(view, SETTLE_MS, LOADING_MS);
  const root = view.document.documentElement;
  root.setAttribute(GUARD_MARK, withForms ? GUARD_FORMS : '');
  try {
    await Promise.race([chrome.runtime.sendMessage({ type: START_GUARD }), wait(GUARD_TIMEOUT_MS)]);
    const deadline = Date.now() + GUARD_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (root.getAttribute(GUARD_MARK) === GUARD_READY) return opened;
      await wait(POLL_MS);
    }
  } catch (error) {
    console.warn('WebAudit AI could not make pressing safe, so nothing is pressed', error);
  }
  frame.remove();
  return null;
}

/** False once the copy shows another page, which has no guard. */
export function isStillSafe({ view }: OpenFrame): boolean {
  return view.document.documentElement?.getAttribute(GUARD_MARK) === GUARD_READY;
}

function openShadowRoots(page: Document): ShadowRoot[] {
  return [...page.querySelectorAll('*')].flatMap((element) => (element.shadowRoot ? [element.shadowRoot] : []));
}

/** Presses an item the way a mouse or finger does, and watches for anything that happens. */
export async function press(view: Window, element: Element, waitMs: number): Promise<Reaction> {
  const page = view.document;
  const before = element.getBoundingClientRect();
  view.scrollTo({ top: view.scrollY + before.top - view.innerHeight / 2, behavior: 'instant' });
  // Chrome stretches every wait in a background tab to a second, so only the needed one is kept there.
  if (!document.hidden) await wait(POLL_MS);

  const reaction: Reaction = { reacted: false, movedTo: null, crashes: [], sent: null, didMore: false };
  let wasStopped = false;
  const react = () => { reaction.reacted = reaction.didMore = true; };
  const receive = (event: Event) => {
    const signal = JSON.parse(String((event as CustomEvent).detail)) as UseSignal;
    if (signal.kind === 'crash') {
      reaction.crashes.push(signal.error);
      return;
    }
    if (signal.kind === 'sent') {
      reaction.reacted = true;
      reaction.sent = signal.byCode ? 'by code' : 'by browser';
      return;
    }
    if (signal.kind !== 'acted') wasStopped = true;
    react();
    if (signal.kind === 'moved') reaction.movedTo ??= signal.url;
  };
  const observer = new MutationObserver(react);
  for (const root of [page, ...openShadowRoots(page)]) {
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
  }
  page.addEventListener(USE_EVENT, receive);
  const signs = ['toggle', 'scroll', 'focusin'];
  for (const name of signs) page.addEventListener(name, react, true);

  const box = element.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const top = page.elementFromPoint(x, y);
  const target = top && element.contains(top) ? top : element;
  const mouse = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, detail: 1 };
  const pointer = { ...mouse, pointerId: 1, pointerType: 'mouse', isPrimary: true };
  target.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
  target.dispatchEvent(new MouseEvent('mousedown', { ...mouse, buttons: 1 }));
  target.dispatchEvent(new PointerEvent('pointerup', pointer));
  target.dispatchEvent(new MouseEvent('mouseup', mouse));
  target.dispatchEvent(new PointerEvent('click', pointer));

  const deadline = Date.now() + waitMs;
  // At least one pause, because changes are reported just after they happen.
  do await wait(POLL_MS); while (!reaction.reacted && Date.now() < deadline);
  if (!document.hidden) await wait(CRASH_MS);

  observer.disconnect();
  page.removeEventListener(USE_EVENT, receive);
  for (const name of signs) page.removeEventListener(name, react, true);
  // Code that trips over something we stopped would have worked for a visitor.
  if (wasStopped) reaction.crashes = [];
  return reaction;
}
