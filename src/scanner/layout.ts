// Finds layout mistakes a visitor can see. Each rule looks for clear proof and otherwise stays quiet,
// because many designs overlap, crop or hide things on purpose.
import type { Place, ScreenLook } from '../types';
import { isVisible, opacityOfColor, shorten } from './dom';
import { placeOf } from './place';

export type LayoutType = 'wide' | 'cut' | 'overlap' | 'squeezed' | 'stretched' | 'covered' | 'no-menu';

export interface LayoutProblem {
  type: LayoutType;
  place: Place;
}

interface MenuState {
  links: number;
  canOpen: boolean;
  header: Element | null;
}

/** Less than this is not something a visitor would notice. */
const MIN_OVERFLOW = 8;
const MAX_TEXTS = 2000;
const MAX_CANDIDATES = 25;
const MAX_PER_TYPE = 8;
const TOP_AREA = 250;
/** Where along a line of text we look whether something lies over it. */
const LOOK_AT = [0.1, 0.3, 0.5, 0.7, 0.9];
const MIN_HIDDEN_LOOKS = 2;
const SLIDER = /slid|swip|carousel|marquee|ticker|slick|splide|embla|glide|owl-/i;

interface Surroundings {
  /** Not animated, faded or part of a slider, so what is measured is what visitors see. */
  still: boolean;
  /** Stays on screen while scrolling, e.g. a chat button. */
  floating: boolean;
  /** This item or one around it hides or scrolls its own overflow. */
  clips: boolean;
}

interface TextBox {
  element: Element;
  range: Range;
  text: string;
}

const rectsOf = (box: TextBox) => [...box.range.getClientRects()].filter(({ width, height }) => width > 4 && height > 4);

class LayoutCheck {
  private readonly page: Document;
  private readonly root: HTMLElement;
  private readonly known = new Map<Element, Surroundings>();
  private readonly texts: TextBox[];

  constructor(private readonly view: Window, private readonly mayScroll: boolean) {
    this.page = view.document;
    this.root = view.document.documentElement;
    this.texts = this.collectTexts();
  }

  run(): LayoutProblem[] {
    const wide = this.wide();
    return [
      ...wide,
      // When the page can scroll sideways, the text is reachable and already reported.
      ...(wide.length > 0 ? [] : this.cut()),
      ...this.overlap(), ...this.squeezed(), ...this.stretched(), ...this.covered(),
    ];
  }

  private style(element: Element): CSSStyleDeclaration {
    return this.view.getComputedStyle(element);
  }

  private isPageWrapper(element: Element): boolean {
    const box = element.getBoundingClientRect();
    return element === this.page.body || element === this.root ||
      (box.width >= this.root.clientWidth - 2 && box.height >= this.root.scrollHeight * 0.6);
  }

  private around(element: Element): Surroundings {
    const saved = this.known.get(element);
    if (saved) return saved;
    const parent = element.parentElement ? this.around(element.parentElement) : { still: true, floating: false, clips: false };
    const style = this.style(element);
    const names = `${element.id} ${element.getAttribute('class') ?? ''}`;
    const result = {
      still: parent.still && style.animationName === 'none' && Number(style.opacity) === 1 &&
        element.getAttribute('aria-hidden') !== 'true' && !SLIDER.test(names),
      floating: parent.floating || style.position === 'fixed' || style.position === 'sticky',
      clips: parent.clips || (style.overflowX !== 'visible' && !this.isPageWrapper(element)),
    };
    this.known.set(element, result);
    return result;
  }

  private isContained(element: Element): boolean {
    return element.parentElement ? this.around(element.parentElement).clips : false;
  }

  private collectTexts(): TextBox[] {
    const boxes: TextBox[] = [];
    const walker = this.page.createTreeWalker(this.page.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode() && boxes.length < MAX_TEXTS) {
      const node = walker.currentNode;
      const element = node.parentElement;
      const text = node.textContent?.trim() ?? '';
      if (!element || !/[\p{L}\p{N}]/u.test(text) || !isVisible(element)) continue;
      const { still, floating } = this.around(element);
      if (!still || floating) continue;
      // Icons often keep their name as text pushed out of sight.
      if (parseFloat(this.style(element).textIndent) < 0) continue;
      const range = this.page.createRange();
      range.selectNodeContents(node);
      boxes.push({ element, range, text });
    }
    return boxes;
  }

  private report(type: LayoutType, items: { element: Element; detail: string }[]): LayoutProblem[] {
    const unique = new Map(items.map((item) => [item.element, item]));
    return [...unique.values()].slice(0, MAX_PER_TYPE)
      .map(({ element, detail }) => ({ type, place: placeOf(element, detail) }));
  }

  /** Items that make the whole page scroll sideways. */
  private wide(): LayoutProblem[] {
    const { view, page, root } = this;
    if ([root, page.body].some((element) => ['hidden', 'clip'].includes(this.style(element).overflowX))) return [];
    // Proof: really scroll, see if it moved, and put it back.
    const before = view.scrollX;
    view.scrollTo({ left: 100_000, top: view.scrollY, behavior: 'instant' });
    // On a phone the page itself becomes wider than the screen, and only a finger can move it.
    // A scroll bar also makes the window wider than the page, but not what is in it.
    const moved = Math.max(view.scrollX, Math.min(view.innerWidth, root.scrollWidth) - root.clientWidth);
    view.scrollTo({ left: before, top: view.scrollY, behavior: 'instant' });
    if (moved < MIN_OVERFLOW) return [];

    const extra = (element: Element) =>
      Math.round(element.getBoundingClientRect().right + view.scrollX - root.clientWidth);
    const sticking = [...page.body.querySelectorAll('*')].filter((element) =>
      extra(element) > MIN_OVERFLOW && isVisible(element) && !this.isContained(element) &&
      this.style(element).position !== 'fixed');
    const all = new Set(sticking);
    const outermost = sticking.filter((element) => !element.parentElement || !all.has(element.parentElement));
    if (outermost.length === 0) {
      return [{ type: 'wide', place: { what: 'The whole page', detail: `Slides ${Math.round(moved)}px sideways` } }];
    }
    return this.report('wide', outermost.map((element) => ({
      element, detail: `Sticks out ${extra(element)}px past the edge of the screen`,
    })));
  }

  /** Text that runs off the screen where visitors cannot scroll to it. */
  private cut(): LayoutProblem[] {
    const width = this.root.clientWidth;
    const found = this.texts.flatMap((box) => {
      if (this.around(box.element).clips || parseFloat(this.style(box.element).fontSize) > 72) return [];
      const hidden = Math.max(...rectsOf(box).map(({ left, right }) => {
        const x = this.view.scrollX;
        const pastRight = left + x < width - 4 ? right + x - width : 0;
        const pastLeft = right + x > 4 ? -(left + x) : 0;
        return Math.max(pastRight, pastLeft);
      }), 0);
      return hidden > MIN_OVERFLOW
        ? [{ element: box.element, detail: `About ${Math.round(hidden)}px of it is off the screen` }]
        : [];
    });
    return this.report('cut', found);
  }

  private paints(element: Element): boolean {
    if (['img', 'video', 'canvas', 'svg', 'iframe', 'picture'].includes(element.localName)) return true;
    const style = this.style(element);
    return style.backgroundImage !== 'none' || opacityOfColor(style.backgroundColor) > 0.5;
  }

  /** Scrolls to the area when needed and measures it there; null when it cannot be looked at. */
  private bringIntoView(area: () => DOMRect | null): DOMRect | null {
    let spot = area();
    if (!spot) return null;
    const isOnScreen = (rect: DOMRect) => rect.top >= 0 && rect.bottom <= this.view.innerHeight;
    if (!isOnScreen(spot)) {
      if (!this.mayScroll) return null;
      const top = spot.top + this.view.scrollY - this.view.innerHeight / 2;
      this.view.scrollTo({ top, left: 0, behavior: 'instant' });
      spot = area(); // Scrolling can move things, so measure again.
      if (!spot || !isOnScreen(spot)) return null;
    }
    return spot;
  }

  /** Everything drawn at the middle of the area, topmost first; null when it cannot be looked at. */
  private stackAt(area: () => DOMRect | null): { stack: Element[]; spot: DOMRect } | null {
    const spot = this.bringIntoView(area);
    return spot && { spot, stack: this.page.elementsFromPoint(spot.x + spot.width / 2, spot.y + spot.height / 2) };
  }

  /** Both are ordinary page content, one after the other, so they should never share a place. Pop-ups and labels are not. */
  private shouldNotMeet(a: Element, b: Element): boolean {
    if (a.contains(b) || b.contains(a)) return false;
    const isOrdinary = (start: Element, other: Element) => {
      for (let part: Element | null = start; part && !part.contains(other); part = part.parentElement) {
        if (!['static', 'relative'].includes(this.style(part).position)) return false;
      }
      return true;
    };
    return isOrdinary(a, b) && isOrdinary(b, a);
  }

  /** True when a tap anywhere on the link lands on other page content, even if that is see-through. */
  private isOutOfReach(link: Element): boolean {
    const lines = link.getClientRects().length;
    let looks = 0;
    for (let index = 0; index < lines; index += 1) {
      const line = this.bringIntoView(() => link.getClientRects()[index] ?? null);
      if (!line) return false;
      for (const across of LOOK_AT) for (const down of [0.2, 0.5, 0.8]) {
        const [top] = this.page.elementsFromPoint(line.x + line.width * across, line.y + line.height * down);
        if (!top || !this.shouldNotMeet(top, link)) return false;
        looks += 1;
      }
    }
    return looks > 0;
  }

  /** Ordinary boxes that hide part of a text, e.g. a card that slid up over the paragraph before it. */
  private hiddenTexts(): { element: Element; cover: Element; detail: string }[] {
    const isSolid = (element: Element) => opacityOfColor(this.style(element).backgroundColor) > 0.9;
    const covers = [...this.page.body.querySelectorAll('*')]
      .filter((element) => isSolid(element) && isVisible(element) && this.around(element).still && !this.around(element).floating)
      .map((element) => ({ element, rect: element.getBoundingClientRect() }));
    const before = this.view.scrollY;
    const mayBeHidden = (box: TextBox) => rectsOf(box).some((line) => covers.some(({ element, rect }) => {
      const middle = line.top + line.height / 2;
      return rect.top < middle && rect.bottom > middle && rect.left < line.right && rect.right > line.left &&
        this.shouldNotMeet(element, box.element);
    }));

    // Words, links and bold parts of one paragraph belong together.
    const paragraphs = new Map<Element, TextBox[]>();
    for (const box of this.texts) {
      let block = box.element;
      while (block.parentElement && this.style(block).display.startsWith('inline')) block = block.parentElement;
      paragraphs.set(block, [...(paragraphs.get(block) ?? []), box]);
    }
    const suspects = [...paragraphs].filter(([, boxes]) => boxes.some(mayBeHidden)).slice(0, MAX_CANDIDATES);
    const found = suspects.flatMap(([element, boxes]) => {
      let canRead = false;
      let cover: Element | undefined;
      let deadLink: string | undefined;
      for (const box of boxes) {
        const lines = rectsOf(box).length;
        for (let index = 0; index < lines; index += 1) {
          const line = this.bringIntoView(() => rectsOf(box)[index] ?? null);
          if (!line) continue;
          const looks = LOOK_AT.map((part) => {
            const stack = this.page.elementsFromPoint(line.x + line.width * part, line.y + line.height / 2);
            const depth = stack.indexOf(box.element);
            if (depth === -1) return 'unknown'; // Cut away by its own box, such as a closed answer in a list of questions.
            const above = stack.slice(0, depth);
            return above.find((item) => isSolid(item) && this.shouldNotMeet(item, box.element)) ??
              (above.some((item) => this.paints(item)) ? 'unknown' : 'seen');
          });
          const hiddenBy = looks.filter((look): look is Element => typeof look !== 'string');
          if (hiddenBy.length >= MIN_HIDDEN_LOOKS) cover ??= hiddenBy[0];
          if (looks.filter((look) => look === 'seen').length >= MIN_HIDDEN_LOOKS) canRead = true;
        }
        const link = box.element.closest('a[href], button');
        if (link && this.isOutOfReach(link)) deadLink ??= box.text;
      }
      // Text that is completely behind something is usually kept there on purpose, e.g. the next slide.
      if (!cover || !canRead) return [];
      const name = shorten(this.texts.find((box) => cover.contains(box.element))?.text ?? '', 40);
      const detail = [
        name ? `Partly hidden behind the box "${name}"` : 'Partly hidden behind the box next to it',
        deadLink && `The link "${shorten(deadLink, 40)}" cannot be pressed`,
      ].filter(Boolean).join('. ');
      return [{ element, cover, detail }];
    });
    if (this.mayScroll) this.view.scrollTo({ top: before, left: 0, behavior: 'instant' });
    return found;
  }

  /** Two texts printed over each other, or a button or box lying on part of a text. */
  private overlap(): LayoutProblem[] {
    const shared = (a: DOMRect, b: DOMRect) => {
      const left = Math.max(a.left, b.left);
      const top = Math.max(a.top, b.top);
      return new DOMRect(left, top, Math.min(a.right, b.right) - left, Math.min(a.bottom, b.bottom) - top);
    };
    // Lines set close together touch a little, so half the height must be shared.
    const clashes = (a: DOMRect, b: DOMRect) => {
      const area = shared(a, b);
      return area.width >= 10 && area.height >= Math.min(a.height, b.height) * 0.5 ? area : null;
    };
    const related = (a: Element, b: Element) => {
      const control = a.closest('a, button, label, summary');
      return a.contains(b) || b.contains(a) || (control !== null && control === b.closest('a, button, label, summary'));
    };
    const firstClash = (a: DOMRect[], b: DOMRect[]) => {
      for (const one of a) for (const two of b) {
        const area = clashes(one, two);
        if (area) return { area, one, two };
      }
      return null;
    };
    const found: { element: Element; detail: string }[] = [];

    const lines = this.texts.flatMap((box) => rectsOf(box).map((rect) => ({ box, rect })))
      .sort((a, b) => a.rect.top - b.rect.top);
    const pairs = new Map<TextBox, Set<TextBox>>();
    let count = 0;
    for (let i = 0; i < lines.length && count < MAX_CANDIDATES; i += 1) {
      const a = lines[i];
      if (!a) break;
      for (let j = i + 1; j < lines.length; j += 1) {
        const b = lines[j];
        if (!b || b.rect.top >= a.rect.bottom) break;
        if (a.box.text === b.box.text || related(a.box.element, b.box.element) || !clashes(a.rect, b.rect)) continue;
        const seen = pairs.get(a.box) ?? new Set();
        if (!seen.has(b.box)) count += 1;
        pairs.set(a.box, seen.add(b.box));
      }
    }
    for (const [a, others] of pairs) for (const b of others) {
      const look = this.stackAt(() => firstClash(rectsOf(a), rectsOf(b))?.area ?? null);
      if (!look) continue;
      const places = [look.stack.indexOf(a.element), look.stack.indexOf(b.element)];
      if (places.includes(-1)) continue;
      // A background between them hides the lower text, which is a normal pop-up or label.
      if (look.stack.slice(0, Math.max(...places)).some((element) => this.paints(element))) continue;
      const [top, under] = (places[0] ?? 0) < (places[1] ?? 0) ? [a, b] : [b, a];
      found.push({ element: top.element, detail: `Printed on top of "${under.text.slice(0, 50)}"` });
    }

    const buttons = [...this.page.querySelectorAll('button, [role="button"], a[href]')].filter((element) =>
      isVisible(element) && this.around(element).still && !this.around(element).floating && this.paints(element));
    let checked = 0;
    for (const button of buttons.slice(0, 200)) {
      const own = button.getBoundingClientRect();
      for (const { box, rect } of lines) {
        if (related(button, box.element) || !clashes(own, rect)) continue;
        // Text that is fully behind a button is hidden on purpose.
        if (shared(own, rect).width > rect.width * 0.95) continue;
        if ((checked += 1) > MAX_CANDIDATES) break;
        const look = this.stackAt(() => firstClash([button.getBoundingClientRect()], rectsOf(box))?.area ?? null);
        const above = look?.stack.indexOf(button) ?? -1;
        const below = look?.stack.indexOf(box.element) ?? -1;
        if (above !== -1 && below > above) {
          found.push({ element: button, detail: `Covers part of "${box.text.slice(0, 50)}"` });
          break;
        }
      }
    }
    const known = new Set(found.map(({ element }) => element));
    found.push(...this.hiddenTexts().filter(({ cover }) => !known.has(cover)));
    return this.report('overlap', found);
  }

  /** Text in a column so thin that only a few letters fit on each line. */
  private squeezed(): LayoutProblem[] {
    const found = this.texts.flatMap((box) => {
      if (box.text.length < 12 || !this.style(box.element).writingMode.startsWith('horizontal')) return [];
      const lines = new Set(rectsOf(box).map(({ top }) => Math.round(top))).size;
      return lines >= 4 && box.text.length / lines <= 4
        ? [{ element: box.element, detail: `Only about ${Math.round(box.text.length / lines)} letters fit on each line` }]
        : [];
    });
    return this.report('squeezed', found);
  }

  private stretched(): LayoutProblem[] {
    const found = [...this.page.images].flatMap((image) => {
      const style = this.style(image);
      const width = image.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height = image.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (!image.complete || image.naturalWidth < 10 || image.naturalHeight < 10 || width < 40 || height < 40) return [];
      if (style.objectFit !== 'fill' || /\.svg(?:$|\?)|^data:image\/svg/i.test(image.currentSrc)) return [];
      if (!isVisible(image) || !this.around(image).still) return [];
      const change = width / height / (image.naturalWidth / image.naturalHeight);
      if (change < 1.25 && change > 0.8) return [];
      const percent = Math.round((change > 1 ? change - 1 : 1 / change - 1) * 100);
      return [{ element: image, detail: `Looks ${percent}% too ${change > 1 ? 'wide' : 'tall'}` }];
    });
    return this.report('stretched', found);
  }

  /** The main heading hidden behind a menu that stays at the top of the screen. */
  private covered(): LayoutProblem[] {
    if (!this.mayScroll) return [];
    const heading = [...this.page.querySelectorAll('h1')].find((element) => isVisible(element) && this.around(element).still);
    if (!heading) return [];
    this.view.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const range = this.page.createRange();
    range.selectNodeContents(heading);
    const line = range.getClientRects()[0];
    if (!line || line.width < 10 || line.bottom > this.view.innerHeight) return [];
    const stack = this.page.elementsFromPoint(line.x + line.width / 2, line.y + line.height / 2);
    const above = stack.slice(0, stack.findIndex((element) => element === heading || heading.contains(element)));
    const bar = above.find((element) => {
      const box = element.getBoundingClientRect();
      return this.around(element).floating && this.paints(element) && box.top <= 5 && box.height < this.view.innerHeight / 2;
    });
    return bar ? this.report('covered', [{ element: heading, detail: 'The bar at the top of the screen lies over it' }]) : [];
  }
}

/** `mayScroll` is false for the visitor's own page, which must not jump around. */
export function findLayoutProblems(view: Window, mayScroll: boolean): LayoutProblem[] {
  const problems = new LayoutCheck(view, mayScroll).run();
  if (mayScroll) view.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  return problems;
}

/** What a visitor can use to move around the site from the top of the page. */
export function isSetUpForPhones(page: Document): boolean {
  const viewport = page.querySelector('meta[name="viewport" i]')?.getAttribute('content') ?? '';
  return /width\s*=/.test(viewport) || /initial-scale/.test(viewport);
}

/** Everything that is measured at one screen size. `mayScroll` is false for the visitor's own page. */
export function lookAt(view: Window, mayScroll: boolean): ScreenLook {
  const { links, canOpen, header } = readMenu(view);
  return {
    problems: findLayoutProblems(view, mayScroll),
    // A header that shows nothing cannot be pointed at.
    menu: { links, canOpen, place: header && isVisible(header) ? placeOf(header) : null },
    isSetUpForPhones: isSetUpForPhones(view.document),
  };
}

function readMenu(view: Window): MenuState {
  const page = view.document;
  const isAtTop = (element: Element) =>
    isVisible(element) && element.getBoundingClientRect().top + view.scrollY < TOP_AREA &&
    element.getBoundingClientRect().right > 0 && element.getBoundingClientRect().left < view.innerWidth;
  const links = [...page.querySelectorAll('header a[href], nav a[href], [role="navigation"] a[href]')].filter(isAtTop);
  const canOpen = [...page.body.querySelectorAll('*')].some((element) => {
    const isControl = /^(?:button|summary|label|select)$/.test(element.localName) || element.getAttribute('role') === 'button' ||
      /menu|burger|toggle|drawer/i.test(`${element.id} ${element.getAttribute('class')} ${element.getAttribute('aria-label')}`);
    const looksClickable = isControl || (view.getComputedStyle(element).cursor === 'pointer' && !element.closest('a'));
    return looksClickable && isAtTop(element);
  });
  const hasBottomBar = [...page.querySelectorAll('nav, [role="navigation"], footer, div')].some((element) =>
    view.getComputedStyle(element).position === 'fixed' && isVisible(element) && element.querySelectorAll('a[href], button').length >= 3);
  return { links: links.length, canOpen: canOpen || hasBottomBar, header: page.querySelector('header, nav, [role="banner"]') };
}
