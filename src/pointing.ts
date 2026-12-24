// Draws the red box around an item, on the page itself or on a copy at another screen size.

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A line of text directly inside `target`, which itself may be as big as the page. */
function findText(target: Element, text: string): Range | null {
  const node = [...target.childNodes].find((child) => child.nodeType === 3 && child.textContent?.trim().startsWith(text));
  if (!node) return null;
  const range = target.ownerDocument.createRange();
  range.selectNodeContents(node);
  return range;
}

/** How much of the item is not cut away by a slider or scrolling box around it, from 0 to 1. */
function shownShare(target: Element, own: DOMRect, view: Window): number {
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

/** Works for all parts of a pop-up at once. Parts can undo `visibility`, and many websites do. */
const SEE_THROUGH = { opacity: '0', transition: 'none' };
/** Smaller layers, such as a chat button or a top bar, may be the problem itself, so they stay. */
const POPUP_SHARE = 0.25;

/** Hides pop-ups that lie over the item, so the red box never points at them. Returns how to put them back. */
function popupHider(target: Element, view: Window): { hide(spot: DOMRect): void; putBack(): void } {
  const hidden = new Map<HTMLElement, [name: string, value: string, priority: string][]>();
  const popupAround = (element: Element): HTMLElement | null => {
    let popup: Element | null = null;
    for (let layer: Element | null = element; layer && layer !== view.document.body; layer = layer.parentElement) {
      if (view.getComputedStyle(layer).position === 'fixed') popup = layer;
    }
    // Our own box is never in a picture. An item inside the pop-up needs the pop-up.
    if (!popup || popup.localName.startsWith('webaudit') || popup.contains(target)) return null;
    const { width, height } = popup.getBoundingClientRect();
    return width * height >= view.innerWidth * view.innerHeight * POPUP_SHARE ? popup as HTMLElement : null;
  };
  return {
    hide(spot) {
      for (const share of [0.1, 0.5, 0.9]) {
        for (const element of view.document.elementsFromPoint(spot.left + spot.width * share, spot.top + spot.height / 2)) {
          if (element === target) break;
          const popup = popupAround(element);
          if (!popup || hidden.has(popup)) continue;
          hidden.set(popup, Object.keys(SEE_THROUGH).map((name) => [name, popup.style.getPropertyValue(name), popup.style.getPropertyPriority(name)]));
          for (const [name, value] of Object.entries(SEE_THROUGH)) popup.style.setProperty(name, value, 'important');
        }
      }
    },
    putBack() {
      for (const [popup, before] of hidden) for (const [name, value, priority] of before) popup.style.setProperty(name, value, priority);
      hidden.clear();
    },
  };
}

export interface PointingOptions {
  selector: string;
  /** Points at this line of text in the item, instead of the whole item. */
  text?: string | undefined;
  view: Window;
  /** The box; it is placed with `position: fixed` in the same coordinates as `view`. */
  ring: HTMLElement;
  layer: Node;
  isCalm: boolean;
  onMove?: (spot: DOMRect) => void;
}

export interface Pointing {
  isShown(): boolean;
  /** Where the item is now, inside `view`. */
  spot(): DOMRect;
  /** Many sites fade items in once they are scrolled to, so they get time before giving up. */
  appears(withinMs: number): Promise<boolean>;
  stop(): void;
}

/** null when the item is not on the page. */
export function startPointing({ selector, text, view, ring, layer, isCalm, onMove }: PointingOptions): Pointing | null {
  const target = view.document.querySelector(selector);
  if (!target?.checkVisibility()) return null;
  const line = text === undefined ? null : findText(target, text);
  if (text !== undefined && !line) return null;
  const spot = () => (line ?? target).getBoundingClientRect();
  const isShown = () =>
    target.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && shownShare(target, spot(), view) > 0.6;
  const putSlidersBack = rememberSliders(target, view);
  const behavior = isCalm ? 'instant' : 'smooth';
  if (line) view.scrollBy({ top: spot().top - (view.innerHeight - spot().height) / 2, behavior });
  else target.scrollIntoView({ block: 'center', behavior });
  const popups = popupHider(target, view);
  layer.appendChild(ring);
  let frame = 0;
  // Follows the item while the page scrolls.
  const follow = () => {
    ring.hidden = !isShown();
    const now = spot();
    popups.hide(now);
    // Kept inside the screen, so all four sides show even when the item sticks out.
    const left = Math.max(now.left - 6, 2);
    const right = Math.min(now.right + 6, view.document.documentElement.clientWidth - 2);
    for (const [name, value] of Object.entries({
      left, top: now.top - 6, width: Math.max(right - left, 12), height: now.height + 12,
    })) ring.style.setProperty(name, `${value}px`);
    onMove?.(now);
    frame = requestAnimationFrame(follow);
  };
  follow();
  return {
    isShown,
    spot,
    async appears(withinMs) {
      const deadline = Date.now() + withinMs;
      while (!isShown() && Date.now() < deadline) await wait(100);
      return isShown();
    },
    stop() {
      cancelAnimationFrame(frame);
      ring.remove();
      popups.putBack();
      putSlidersBack();
    },
  };
}
