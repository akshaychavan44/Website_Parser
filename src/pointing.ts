// Draws the red box around an item, on the page itself or on a copy at another screen size.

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

export interface PointingOptions {
  selector: string;
  view: Window;
  /** The box; it is placed with `position: fixed` in the same coordinates as `view`. */
  ring: HTMLElement;
  layer: Node;
  isCalm: boolean;
  onMove?: (spot: DOMRect) => void;
}

export interface Pointing {
  isShown(): boolean;
  /** Many sites fade items in once they are scrolled to, so they get time before giving up. */
  appears(withinMs: number): Promise<boolean>;
  stop(): void;
}

/** null when the item is not on the page. */
export function startPointing({ selector, view, ring, layer, isCalm, onMove }: PointingOptions): Pointing | null {
  const target = view.document.querySelector(selector);
  if (!target?.checkVisibility()) return null;
  const isShown = () =>
    target.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && shownShare(target, view) > 0.6;
  const putSlidersBack = rememberSliders(target, view);
  target.scrollIntoView({ block: 'center', behavior: isCalm ? 'instant' : 'smooth' });
  layer.appendChild(ring);
  let frame = 0;
  // Follows the item while the page scrolls.
  const follow = () => {
    ring.hidden = !isShown();
    const spot = target.getBoundingClientRect();
    // Kept inside the screen, so all four sides show even when the item sticks out.
    const left = Math.max(spot.left - 6, 2);
    const right = Math.min(spot.right + 6, view.document.documentElement.clientWidth - 2);
    for (const [name, value] of Object.entries({
      left, top: spot.top - 6, width: Math.max(right - left, 12), height: spot.height + 12,
    })) ring.style.setProperty(name, `${value}px`);
    onMove?.(spot);
    frame = requestAnimationFrame(follow);
  };
  follow();
  return {
    isShown,
    async appears(withinMs) {
      const deadline = Date.now() + withinMs;
      while (!isShown() && Date.now() < deadline) await wait(100);
      return isShown();
    },
    stop() {
      cancelAnimationFrame(frame);
      ring.remove();
      putSlidersBack();
    },
  };
}
