import type { Box } from '../picture';
import type { Screen } from '../screens';
import { PHONE_PORT, type PanelToPhone, type PhoneToPanel } from '../types';
import { h } from './view';

type Answer = Extract<PhoneToPanel, { type: 'answer' }>['value'];

const FIRST_PICTURE_MS = 4_000;
const MOVE_GAP_MS = 30;

/** Shows the phone tab of `phone-tab.ts` live, and passes on scrolling and taps. */
export class PhoneLive {
  private readonly answers = new Map<number, (value: Answer) => void>();
  private lastId = 0;
  private latest: Extract<PhoneToPanel, { type: 'frame' }> | undefined;
  private isDrawing = false;

  private constructor(private readonly port: chrome.runtime.Port, private readonly canvas: HTMLCanvasElement, private readonly screen: Screen) {}

  /** null when Chrome's phone mode cannot be used. `onEnd` is called when Chrome stops it later. */
  static open(device: HTMLElement, screen: Screen, onEnd: () => void): Promise<PhoneLive | null> {
    return new Promise((resolve) => {
      let port: chrome.runtime.Port;
      try {
        port = chrome.runtime.connect({ name: PHONE_PORT });
      } catch {
        resolve(null); // The extension was reloaded while the box was open.
        return;
      }
      const canvas = h('canvas', { class: 'live', role: 'img', tabindex: '0', 'aria-label': `This page on a ${screen.name.toLowerCase()}` });
      const live = new PhoneLive(port, canvas, screen);
      let isReady = false;
      let hasPicture = false;
      const settle = () => {
        if (!isReady || !hasPicture) return;
        device.append(canvas);
        live.passOnTouches();
        resolve(live);
      };
      port.onMessage.addListener((message: PhoneToPanel) => {
        if (message.type === 'frame') {
          live.latest = message;
          void live.draw().then(() => {
            if (hasPicture) return;
            hasPicture = true;
            settle();
          });
        } else if (message.type === 'ready') {
          isReady = true;
          settle();
          setTimeout(() => {
            if (!hasPicture) live.close();
            if (!hasPicture) resolve(null);
          }, FIRST_PICTURE_MS);
        } else if (message.type === 'answer') {
          live.answers.get(message.id)?.(message.value);
          live.answers.delete(message.id);
        } else {
          port.disconnect();
          resolve(null);
        }
      });
      // Also when an older background part does not know this connection.
      port.onDisconnect.addListener(() => {
        live.answers.forEach((answer) => answer(false));
        live.answers.clear();
        resolve(null);
        if (isReady) onEnd();
      });
      live.post({ type: 'open', url: location.href, screen: screen.id });
    });
  }

  private post(message: PanelToPhone): void {
    try {
      this.port.postMessage(message);
    } catch {
      // The view was closed in the meantime.
    }
  }

  /** Draws the newest picture and skips the ones it was too slow for. */
  private async draw(): Promise<void> {
    if (this.isDrawing) return;
    this.isDrawing = true;
    while (this.latest !== undefined) {
      const { data, width, height } = this.latest;
      const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
      this.latest = undefined;
      const picture = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      // Only the phone, also when the picture shows more than that.
      const phoneWidth = Math.round(picture.width * Math.min(1, this.screen.width / width));
      const phoneHeight = Math.round(picture.height * Math.min(1, this.screen.height / height));
      if (this.canvas.width !== phoneWidth || this.canvas.height !== phoneHeight) {
        Object.assign(this.canvas, { width: phoneWidth, height: phoneHeight });
      }
      this.canvas.getContext('2d')?.drawImage(picture, 0, 0);
      picture.close();
    }
    this.isDrawing = false;
  }

  private passOnTouches(): void {
    const { screen } = this;
    const at = (event: MouseEvent) => {
      const box = this.canvas.getBoundingClientRect();
      return { x: ((event.clientX - box.left) / box.width) * screen.width, y: ((event.clientY - box.top) / box.height) * screen.height };
    };
    let isDown = false;
    let lastMove = 0;
    const touch = (kind: 'touchStart' | 'touchMove' | 'touchEnd') => (event: PointerEvent) => {
      if (!event.isTrusted || (kind === 'touchStart' ? event.button !== 0 : !isDown)) return; // Ignore clicks faked by the page.
      if (kind === 'touchMove' && event.timeStamp - lastMove < MOVE_GAP_MS) return;
      lastMove = event.timeStamp;
      isDown = kind !== 'touchEnd';
      if (kind === 'touchStart') this.canvas.setPointerCapture(event.pointerId);
      this.post({ type: 'touch', kind, ...at(event) });
    };
    this.canvas.addEventListener('pointerdown', touch('touchStart'));
    this.canvas.addEventListener('pointermove', touch('touchMove'));
    this.canvas.addEventListener('pointerup', touch('touchEnd'));
    this.canvas.addEventListener('pointercancel', touch('touchEnd'));
    this.canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      if (event.isTrusted) this.post({ type: 'wheel', ...at(event), deltaX: event.deltaX, deltaY: event.deltaY });
    }, { passive: false });
  }

  private ask(message: { type: 'point'; selector: string; appearMs: number; isCalm: boolean } | { type: 'where' }): Promise<Answer> {
    const id = (this.lastId += 1);
    return new Promise((resolve) => {
      this.answers.set(id, resolve);
      this.post({ ...message, id });
    });
  }

  /** Scrolls to the item and draws a red box around it; false when it cannot be seen. */
  async point(selector: string, appearMs: number, isCalm: boolean): Promise<boolean> {
    return (await this.ask({ type: 'point', selector, appearMs, isCalm })) === true;
  }

  /** Where the item is in this window; null while it cannot be seen. */
  async where(): Promise<Box | null> {
    const spot = await this.ask({ type: 'where' });
    if (!spot || typeof spot !== 'object') return null;
    const box = this.canvas.getBoundingClientRect();
    const scale = box.width / this.screen.width;
    return { x: box.x + spot.x * scale, y: box.y + spot.y * scale, width: spot.width * scale, height: spot.height * scale };
  }

  stopPointing(): void {
    this.post({ type: 'stop' });
  }

  close(): void {
    this.port.disconnect();
    this.answers.forEach((answer) => answer(false));
    this.answers.clear();
    this.canvas.remove();
  }
}
