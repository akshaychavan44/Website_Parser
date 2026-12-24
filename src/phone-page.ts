// Runs inside the tab that Chrome shows as a phone, apart from the website's own code. See `phone-tab.ts`.
import { waitUntilDrawn } from './frame';
import type { Box } from './picture';
import { startPointing, type Pointing } from './pointing';
import { lookAt } from './scanner/layout';
import type { ScreenLook } from './types';

let pointing: Pointing | null = null;

function makeLayer(): { host: HTMLElement; layer: ShadowRoot; ring: HTMLElement } {
  const host = document.createElement('webaudit-ring');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
  const ring = document.createElement('div');
  ring.style.cssText = 'position:fixed;box-sizing:border-box;border:3px solid #c2432b;border-radius:8px;' +
    'box-shadow:0 0 0 4px rgb(255 255 255 / .9),0 0 0 100vmax rgb(28 25 23 / .38)';
  const layer = host.attachShadow({ mode: 'closed' });
  document.documentElement.append(host);
  return { host, layer, ring };
}

const phone = {
  hasContent: () => document.readyState !== 'loading' && Boolean(document.body?.childElementCount),

  isDrawn: (settleMs: number, loadingMs: number) => waitUntilDrawn(window, settleMs, loadingMs),

  look: (): ScreenLook => lookAt(window, true),

  async point(selector: string, appearMs: number, isCalm: boolean): Promise<boolean> {
    phone.stop();
    const { host, layer, ring } = makeLayer();
    const started = startPointing({ selector, view: window, ring, layer, isCalm });
    if (!started) {
      host.remove();
      return false;
    }
    pointing = { ...started, stop: () => { started.stop(); host.remove(); } };
    if (await started.appears(appearMs)) return true;
    phone.stop();
    return false;
  },

  where(): Box | null {
    if (!pointing?.isShown()) return null;
    const { x, y, width, height } = pointing.spot();
    return { x, y, width, height };
  },

  stop(): void {
    pointing?.stop();
    pointing = null;
  },
};

export type PhonePage = typeof phone;
(globalThis as unknown as { __webauditPhone: PhonePage }).__webauditPhone = phone;
