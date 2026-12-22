/** Elements the visitor can actually see, so hidden menus and templates don't cause false alarms. */
export function isVisible(element: Element): boolean {
  if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  const box = element.getBoundingClientRect();
  return box.width > 1 && box.height > 1;
}

export function opacityOfColor(color: string): number {
  if (color === 'transparent') return 0;
  const alpha = /^(?:rgba|hsla)\(.*,\s*([\d.]+)\)$|\/\s*([\d.]+)\)$/.exec(color);
  return alpha ? Number(alpha[1] ?? alpha[2]) : 1;
}

export function shorten(text: string, length: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > length ? `${clean.slice(0, length - 1)}…` : clean;
}

/** File name for showing an address in a small space. */
export function shortUrl(address: string): string {
  if (address.startsWith('data:')) return 'image embedded in the page';
  try {
    const url = new URL(address);
    const path = url.origin === location.origin ? url.pathname + url.search : url.host + url.pathname;
    return path.length > 70 ? `…${path.slice(-69)}` : path;
  } catch {
    return shorten(address, 70);
  }
}

export interface TextBlock {
  element: HTMLElement;
  style: CSSStyleDeclaration;
  length: number;
}

const MAX_TEXT_BLOCKS = 4000;

/** Visible elements that directly contain text, with how many characters each holds. */
export function textBlocks(): TextBlock[] {
  const lengths = new Map<HTMLElement, number>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode() && lengths.size < MAX_TEXT_BLOCKS) {
    const parent = walker.currentNode.parentElement;
    const text = walker.currentNode.textContent?.trim() ?? '';
    // At least one letter or digit: skips icon fonts and separators.
    if (!(parent instanceof HTMLElement) || !/[\p{L}\p{N}]/u.test(text)) continue;
    lengths.set(parent, (lengths.get(parent) ?? 0) + text.length);
  }
  return [...lengths]
    .filter(([element]) => isVisible(element))
    .map(([element, length]) => ({ element, length, style: getComputedStyle(element) }));
}

export function withTimeout<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([work, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}
