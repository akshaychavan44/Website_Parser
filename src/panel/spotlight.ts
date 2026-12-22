import { openFrame, type OpenFrame } from '../frame';
import { screenById, type ScreenId } from '../screens';
import { CAPTURE, type CaptureAnswer, type CaptureRequest, type Place } from '../types';
import { h, icon } from './view';

const HIGHLIGHT_MS = 4_000;
const FADE_IN_MS = 2_000;
const PREVIEW_SETTLE_MS = 900;
/** Space around the phone view, and for its title bar. */
const MARGIN = 24;
const BAR = 48;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface Preview {
  screen: ScreenId;
  overlay: HTMLElement;
  device: HTMLElement;
  opened: OpenFrame;
}

/** Points at bugs on the page, opens the page at other screen sizes, and takes pictures of both. */
export class Spotlight {
  private stopRing: (() => void) | undefined;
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
    return this.queue(() => this.pointAt(place, HIGHLIGHT_MS));
  }

  openScreen(screen: ScreenId): Promise<boolean> {
    return this.queue(async () => {
      this.stopRing?.();
      return (await this.openPreview(screen)) !== null;
    });
  }

  /** A picture of the bug with the red box, as an image address; null when it cannot be shown or taken. */
  picture(place: Place, format: CaptureRequest['format']): Promise<string | null> {
    return this.queue(async () => {
      try {
        if (!(await this.pointAt(place, 60_000))) return null;
        this.host.dataset.picture = 'on';
        await wait(350);
        const area = this.preview?.overlay.querySelector('.stage')?.getBoundingClientRect();
        const request: CaptureRequest = {
          type: CAPTURE, format,
          ...(area ? { area: { x: area.x, y: area.y, width: area.width, height: area.height }, viewWidth: innerWidth } : {}),
        };
        const answer = await chrome.runtime.sendMessage<CaptureRequest, CaptureAnswer>(request);
        if (!answer.picture) console.warn('WebAudit AI could not take a picture:', answer.error);
        return answer.picture ?? null;
      } finally {
        delete this.host.dataset.picture;
        this.stopRing?.();
      }
    });
  }

  private async pointAt(place: Place, forMs: number): Promise<boolean> {
    this.stopRing?.();
    const [screen] = place.screens ?? [];
    if (!screen) {
      this.clear();
      return place.selector ? this.ring(place.selector, window, this.root, forMs) : false;
    }
    const preview = await this.openPreview(screen);
    if (!preview) return false;
    if (!place.selector) return true;
    return this.ring(place.selector, preview.opened.view, preview.device, forMs);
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
    await wait(PREVIEW_SETTLE_MS);
    this.preview = { screen: id, overlay, device, opened };
    return this.preview;
  }

  /** `layer` shares its coordinates with `view`, so the box lands exactly on the item. */
  private async ring(selector: string, view: Window, layer: Node, forMs: number): Promise<boolean> {
    const target = view.document.querySelector(selector);
    if (!target?.checkVisibility()) return false;
    const canBeSeen = () => target.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches || forMs > HIGHLIGHT_MS;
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
      delete this.host.dataset.side;
      if (this.stopRing === stop) this.stopRing = undefined;
    };
    this.stopRing = stop;

    // Many sites fade items in once they are scrolled to, so give them time before giving up.
    const deadline = Date.now() + FADE_IN_MS;
    while (!canBeSeen() && Date.now() < deadline) await wait(100);
    if (canBeSeen()) return true;
    stop();
    return false;
  }
}
