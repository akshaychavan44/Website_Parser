import type { Screen } from './screens';
import { isRiskyUrl } from './urls';

const LOAD_TIMEOUT_MS = 10_000;

export type OpenFrame = { frame: HTMLIFrameElement; view: Window };

export function resizeFrame(frame: HTMLIFrameElement, { width, height }: Pick<Screen, 'width' | 'height'>): void {
  frame.style.setProperty('width', `${width}px`);
  frame.style.setProperty('height', `${height}px`);
}

/** Opens the current page again at another screen size. null when the site blocks that or is too slow. */
export async function openFrame(parent: Node, screen: Screen): Promise<OpenFrame | null> {
  if (isRiskyUrl(new URL(location.href))) return null;
  const frame = document.createElement('iframe');
  // No pop-ups, alerts, sound or taking over the tab.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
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
    // Reading a page that refused to open in a frame throws or gives an empty page.
    if (view && view.location.origin === location.origin && view.document.readyState !== 'loading' &&
      view.document.body?.childElementCount) {
      // Phones do not lose width to a scroll bar.
      view.document.documentElement.style.setProperty('scrollbar-width', 'none');
      return { frame, view };
    }
  } catch {
    // Falls through to "not allowed".
  }
  frame.remove();
  return null;
}
