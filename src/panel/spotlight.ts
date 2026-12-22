import { openFrame, waitUntilDrawn, type OpenFrame } from '../frame';
import { screenById, type ScreenId } from '../screens';
import { CAPTURE, type CaptureAnswer, type CaptureRequest, type Place } from '../types';
import { h, icon } from './view';

const HIGHLIGHT_MS = 4_000;
export const FADE_IN_MS = 2_000;
/** For a single picture it is worth waiting for a slider to come round again. */
export const SLIDER_WAIT_MS = 12_000;
const PICTURE_HOLD_MS = 60_000;
const PREVIEW_SETTLE_MS = 900;
const PREVIEW_LOADING_MS = 4_000;
/** Space around the phone view, and for its title bar. */
const MARGIN = 24;
const BAR = 48;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How much of the item is not cut away by a slider or scrolling box around it, from 0 to 1. */
function shownShare(target: Element, view: Window): number {
  const own = target.getBoundingClientRect();
  if (own.width === 0 || own.height === 0) return 0;
  let { left, top, right, bottom } = own;
  for (let around = target.parentElement; around && around !== view.document.body; around = around.parentElement) {
    const style = view.getComputedStyle(around);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const box = around.getBoundingClientRect();
    left = Math.max(left, box.left);
    top = Math.max(top, box.top);
    right = Math.min(right, box.right);
    bottom = Math.min(bottom, box.bottom);
  }
  return (Math.max(0, right - left) * Math.max(0, bottom - top)) / (own.width * own.height);
}

/** Remembers how sliders around an item are scrolled. Visitors cannot scroll them back themselves, so we must. */
function rememberSliders(target: Element, view: Window): () => void {
  const moved: { slider: Element; left: number; top: number }[] = [];
  for (let around = target.parentElement; around && around !== view.document.body; around = around.parentElement) {
    const { overflowX, overflowY } = view.getComputedStyle(around);
    if (overflowX === 'hidden' || overflowY === 'hidden') moved.push({ slider: around, left: around.scrollLeft, top: around.scrollTop });
  }
  return () => moved.forEach(({ slider, left, top }) => slider.scrollTo({ left, top, behavior: 'instant' }));
}

interface Preview {
  screen: ScreenId;
  overlay: HTMLElement;
  device: HTMLElement;
  opened: OpenFrame;
}

/** Points at bugs on the page, opens the page at other screen sizes, and takes pictures of both. */
export class Spotlight {
  private stopRing: (() => void) | undefined;
  private isItemShown: () => boolean = () => true;
  private preview: Preview | undefined;
  private busy: Promise<unknown> = Promise.resolve();

  constructor(private readonly host: HTMLElement, private readonly root: ShadowRoot) {}

  clear(): void {
    this.stopRing?.();
    this.preview?.overlay.remove();
    this.preview = undefined;
  }

  /** Runs one job at a time, so two quick clicks cannot mix up their pictures. */
  private queue<T>(job: () => Promise<T>): Promise<T> {
    const next = this.busy.then(job, job);
    this.busy = next.catch(() => undefined);
    return next;
  }

  show(place: Place): Promise<boolean> {
    return this.queue(() => this.pointAt(place, HIGHLIGHT_MS, FADE_IN_MS));
  }

  openScreen(screen: ScreenId): Promise<boolean> {
    return this.queue(async () => {
      this.stopRing?.();
      return (await this.openPreview(screen)) !== null;
    });
  }

  /**
   * A picture of the bug with the red box, as an image address; null when it cannot be shown or taken.
   * `appearMs` is how long a hidden item gets to come into view.
   */
  picture(place: Place, format: CaptureRequest['format'], appearMs: number): Promise<string | null> {
    return this.queue(async () => {
      try {
        if (!(await this.pointAt(place, PICTURE_HOLD_MS, appearMs))) return null;
        this.host.dataset.picture = 'on';
        await wait(350);
        // A slider may have moved on in the meantime.
        if (!this.isItemShown()) return null;
        const area = this.preview?.overlay.querySelector('.stage')?.getBoundingClientRect();
        const request: CaptureRequest = {
          type: CAPTURE, format,
          ...(area ? { area: { x: area.x, y: area.y, width: area.width, height: area.height }, viewWidth: innerWidth } : {}),
        };
        const answer = await chrome.runtime.sendMessage<CaptureRequest, CaptureAnswer>(request);
        // Checked again, as the slider may have moved while the picture was being taken.
        if (answer.picture && !this.isItemShown()) return null;
        if (!answer.picture) console.warn('WebAudit AI could not take a picture:', answer.error);
        return answer.picture ?? null;
      } finally {
        delete this.host.dataset.picture;
        this.stopRing?.();
      }
    });
  }

  private async pointAt(place: Place, forMs: number, appearMs: number): Promise<boolean> {
    this.stopRing?.();
    const [screen] = place.screens ?? [];
    if (!screen) {
      this.clear();
      return place.selector ? this.ring(place.selector, window, this.root, forMs, appearMs) : false;
    }
    const preview = await this.openPreview(screen);
    if (!preview) return false;
    if (!place.selector) {
      this.isItemShown = () => true;
      return true;
    }
    return this.ring(place.selector, preview.opened.view, preview.device, forMs, appearMs);
  }

  private async openPreview(id: ScreenId): Promise<Preview | null> {
    if (this.preview?.screen === id) return this.preview;
    this.clear();
    const screen = screenById(id);
    const close = h('button', { type: 'button', class: 'close', 'aria-label': 'Close this view' }, icon('M18 6 6 18M6 6l12 12'));
    const device = h('div', { class: 'device' });
    const slot = h('div', { class: 'slot' }, device);
    const overlay = h('div', { class: 'preview', role: 'dialog', 'aria-label': `${screen.name} view` },
      h('div', { class: 'stage' },
        h('div', { class: 'title' }, h('strong', {}, screen.name), h('span', {}, `${screen.width} × ${screen.height}`), close),
        slot));
    close.addEventListener('click', () => this.clear());
    // Fits beside the results box when there is room.
    const box = this.host.getBoundingClientRect();
    const roomWidth = Math.max(innerWidth - box.width - MARGIN * 4, innerWidth * 0.4);
    const scale = Math.min(1, (innerHeight - BAR - MARGIN * 2) / screen.height, roomWidth / screen.width);
    for (const [part, factor] of [[slot, scale], [device, 1]] as const) {
      part.style.setProperty('width', `${screen.width * factor}px`);
      part.style.setProperty('height', `${screen.height * factor}px`);
    }
    device.style.setProperty('transform', `scale(${scale})`);
    overlay.style.setProperty('padding-right', `${box.width + MARGIN * 2}px`);
    this.root.prepend(overlay);
    const opened = await openFrame(device, screen);
    if (!opened) {
      overlay.remove();
      return null;
    }
    await waitUntilDrawn(opened.view, PREVIEW_SETTLE_MS, PREVIEW_LOADING_MS);
    this.preview = { screen: id, overlay, device, opened };
    return this.preview;
  }

  /** `layer` shares its coordinates with `view`, so the box lands exactly on the item. */
  private async ring(selector: string, view: Window, layer: Node, forMs: number, appearMs: number): Promise<boolean> {
    const target = view.document.querySelector(selector);
    if (!target?.checkVisibility()) return false;
    const canBeSeen = () =>
      target.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && shownShare(target, view) > 0.6;
    this.isItemShown = canBeSeen;
    const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches || forMs > HIGHLIGHT_MS;
    const putSlidersBack = rememberSliders(target, view);
    target.scrollIntoView({ block: 'center', behavior: isCalm ? 'instant' : 'smooth' });

    const ring = h('div', { class: 'ring' });
    layer.appendChild(ring);
    let frame = 0;
    // Follows the item while the page scrolls.
    const follow = () => {
      ring.hidden = !canBeSeen();
      const spot = target.getBoundingClientRect();
      // Kept inside the screen, so all four sides show even when the item sticks out.
      const left = Math.max(spot.left - 6, 2);
      const right = Math.min(spot.right + 6, view.innerWidth - 2);
      for (const [name, value] of Object.entries({
        left, top: spot.top - 6, width: Math.max(right - left, 12), height: spot.height + 12,
      })) ring.style.setProperty(name, `${value}px`);
      if (view === window) {
        const boxWidth = this.host.getBoundingClientRect().width + 32;
        this.host.dataset.side = spot.right > innerWidth - boxWidth && spot.left > boxWidth ? 'left' : 'right';
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    const timer = setTimeout(() => this.stopRing?.(), forMs);
    const stop = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      ring.remove();
      putSlidersBack();
      delete this.host.dataset.side;
      if (this.stopRing === stop) this.stopRing = undefined;
    };
    this.stopRing = stop;

    // Many sites fade items in once they are scrolled to, so give them time before giving up.
    const deadline = Date.now() + appearMs;
    while (!canBeSeen() && Date.now() < deadline) await wait(100);
    if (canBeSeen()) return true;
    stop();
    return false;
  }
}
