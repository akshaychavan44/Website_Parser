import { openFrame, waitUntilDrawn, type OpenFrame } from '../frame';
import { focusOn, type Box, type Picture } from '../picture';
import { screenById, type ScreenId } from '../screens';
import { CAPTURE, type CaptureAnswer, type CaptureRequest, type Place } from '../types';
import { PhoneLive } from './phone-live';
import { startPointing } from '../pointing';
import { h, icon } from './view';

const HIGHLIGHT_MS = 4_000;
export const FADE_IN_MS = 2_000;
/** For a single picture it is worth waiting for a slider to come round again. */
export const SLIDER_WAIT_MS = 12_000;
const PICTURE_HOLD_MS = 60_000;
/** Without an answer by then the box would wait forever. */
const CAPTURE_LIMIT_MS = 8_000;
const PREVIEW_SETTLE_MS = 900;
const PREVIEW_LOADING_MS = 4_000;
/** Space around the phone view, and for its title bar. */
const MARGIN = 24;
const BAR = 48;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface Preview {
  screen: ScreenId;
  overlay: HTMLElement;
  device: HTMLElement;
  /** Phones are shown live from a tab in Chrome's phone mode, other sizes in a frame. */
  opened: OpenFrame | PhoneLive;
}

/** Points at bugs on the page, opens the page at other screen sizes, and takes pictures of both. */
export class Spotlight {
  private stopRing: (() => void) | undefined;
  /** Where the red box is in this window; null while the item cannot be seen. */
  private findSpot: () => Box | null | Promise<Box | null> = () => null;
  /** False once Chrome refused a picture, for example because another tab is in front. */
  canTakePictures = true;
  private preview: Preview | undefined;
  private busy: Promise<unknown> = Promise.resolve();

  constructor(private readonly host: HTMLElement, private readonly root: ShadowRoot) {}

  clear(): void {
    this.stopRing?.();
    if (this.preview?.opened instanceof PhoneLive) this.preview.opened.close();
    this.preview = undefined;
    this.root.querySelector('.preview')?.remove();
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
   * A picture of the bug with the red box; null when it cannot be shown or taken.
   * `appearMs` is how long a hidden item gets to come into view.
   */
  picture(place: Place, format: CaptureRequest['format'], appearMs: number): Promise<Picture | null> {
    return this.queue(async () => {
      try {
        if (!(await this.pointAt(place, PICTURE_HOLD_MS, appearMs))) return null;
        this.host.dataset.picture = 'on';
        await wait(350);
        // A slider may have moved on in the meantime.
        const spot = await this.findSpot();
        if (!spot) return null;
        const area = this.preview?.overlay.querySelector('.stage')?.getBoundingClientRect();
        const request: CaptureRequest = {
          type: CAPTURE, format,
          ...(area ? { area: { x: area.x, y: area.y, width: area.width, height: area.height }, viewWidth: innerWidth } : {}),
        };
        const answer = await Promise.race([
          chrome.runtime.sendMessage<CaptureRequest, CaptureAnswer>(request),
          wait(CAPTURE_LIMIT_MS).then((): CaptureAnswer => ({ error: 'Chrome gave no answer' })),
        ]);
        this.canTakePictures = answer.picture !== undefined;
        if (!answer.picture) {
          console.warn('WebAudit AI could not take a picture:', answer.error);
          return null;
        }
        // Checked again, as the slider may have moved while the picture was being taken.
        if (!(await this.findSpot())) return null;
        return { image: answer.picture, focus: focusOn(spot, area ?? new DOMRect(0, 0, innerWidth, innerHeight)) };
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
      return place.selector ? this.ring(place, window, this.root, forMs, appearMs) : false;
    }
    const preview = await this.openPreview(screen);
    if (!preview) return false;
    const { opened, device } = preview;
    if (!place.selector) {
      this.findSpot = () => device.getBoundingClientRect();
      return true;
    }
    return opened instanceof PhoneLive
      ? this.ringOnPhone(place.selector, opened, forMs, appearMs)
      : this.ring(place, opened.view, device, forMs, appearMs);
  }

  private async openPreview(id: ScreenId): Promise<Preview | null> {
    if (this.preview?.screen === id) return this.preview;
    this.clear();
    const screen = screenById(id);
    const close = h('button', { type: 'button', class: 'close', 'aria-label': 'Close this view' }, icon('M18 6 6 18M6 6l12 12'));
    const device = h('div', { class: 'device' }, h('p', { class: 'opening', role: 'status' }, `Opening the page on a ${screen.name.toLowerCase()}…`));
    const slot = h('div', { class: 'slot' }, device);
    const overlay = h('div', { class: 'preview', role: 'dialog', 'aria-label': `${screen.name} view` },
      h('div', { class: 'stage' },
        h('div', { class: 'title' }, h('strong', {}, screen.name), h('span', {}, `${screen.width} × ${screen.height}`), close),
        slot));
    close.addEventListener('click', () => this.clear());
    const box = this.host.getBoundingClientRect();
    // Fits beside the results box when there is room. Chrome's own bar can make the window lower at any moment.
    const fit = () => {
      if (!overlay.isConnected) return removeEventListener('resize', fit);
      const roomWidth = Math.max(innerWidth - box.width - MARGIN * 4, innerWidth * 0.4);
      const scale = Math.min(1, (innerHeight - BAR - MARGIN * 2) / screen.height, roomWidth / screen.width);
      for (const [part, factor] of [[slot, scale], [device, 1]] as const) {
        part.style.setProperty('width', `${screen.width * factor}px`);
        part.style.setProperty('height', `${screen.height * factor}px`);
      }
      device.style.setProperty('transform', `scale(${scale})`);
    };
    overlay.style.setProperty('padding-right', `${box.width + MARGIN * 2}px`);
    this.root.prepend(overlay);
    addEventListener('resize', fit);
    fit();
    const opened = (screen.isPhone ? await PhoneLive.open(device, screen, () => this.clear()) : null) ?? await openFrame(device, screen);
    if (!opened || !overlay.isConnected) { // Closed again while it was opening.
      if (opened instanceof PhoneLive) opened.close();
      overlay.remove();
      return null;
    }
    if (!(opened instanceof PhoneLive)) await waitUntilDrawn(opened.view, PREVIEW_SETTLE_MS, PREVIEW_LOADING_MS);
    device.querySelector('.opening')?.remove();
    this.preview = { screen: id, overlay, device, opened };
    return this.preview;
  }

  /** `layer` shares its coordinates with `view`, so the box lands exactly on the item. */
  private async ring({ selector = '', text }: Place, view: Window, layer: Node, forMs: number, appearMs: number): Promise<boolean> {
    const ring = h('div', { class: 'ring' });
    const pointing = startPointing({
      selector, text, view, layer, ring, isCalm: this.isCalm(forMs),
      ...(view === window ? { onMove: (spot: DOMRect) => this.stepAside(spot) } : {}),
    });
    if (!pointing) return false;
    // The box itself is measured, because another screen size is shown smaller than it is.
    this.findSpot = () => (pointing.isShown() ? ring.getBoundingClientRect() : null);
    const stop = this.stopAfter(forMs, () => {
      pointing.stop();
      delete this.host.dataset.side;
    });
    if (await pointing.appears(appearMs)) return true;
    stop();
    return false;
  }

  private async ringOnPhone(selector: string, phone: PhoneLive, forMs: number, appearMs: number): Promise<boolean> {
    this.findSpot = () => phone.where();
    if (!(await phone.point(selector, appearMs, this.isCalm(forMs)))) return false;
    this.stopAfter(forMs, () => phone.stopPointing());
    return true;
  }

  /** No smooth scrolling for people who turned it off, or for pictures. */
  private isCalm(forMs: number): boolean {
    return matchMedia('(prefers-reduced-motion: reduce)').matches || forMs > HIGHLIGHT_MS;
  }

  private stopAfter(forMs: number, end: () => void): () => void {
    const timer = setTimeout(() => stop(), forMs);
    const stop = () => {
      clearTimeout(timer);
      if (this.stopRing !== stop) return;
      this.stopRing = undefined;
      end();
    };
    this.stopRing = stop;
    return stop;
  }

  /** Moves the results box away from the item. */
  private stepAside(spot: DOMRect): void {
    const boxWidth = this.host.getBoundingClientRect().width + 32;
    this.host.dataset.side = spot.right > innerWidth - boxWidth && spot.left > boxWidth ? 'left' : 'right';
  }
}
