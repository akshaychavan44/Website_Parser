import type { Place } from '../types';
import { shorten, shortUrl } from './dom';

const MAX_PLACES = 8;

const KINDS: Record<string, string> = {
  a: 'Link', button: 'Button', img: 'Picture', select: 'Dropdown', textarea: 'Form box', input: 'Form box',
  h1: 'Heading', h2: 'Heading', h3: 'Heading', h4: 'Heading', h5: 'Heading', h6: 'Heading',
  p: 'Text', span: 'Text', li: 'Text', del: 'Text', strong: 'Text', label: 'Label', iframe: 'Embedded content', video: 'Video',
};

function kindOf(element: Element): string {
  if (element.getAttribute('role') === 'button') return 'Button';
  if (element.localName === 'input') {
    const { type } = element as HTMLInputElement;
    if (['submit', 'button', 'reset', 'image'].includes(type)) return 'Button';
    if (type === 'checkbox' || type === 'radio') return 'Tick box';
  }
  return KINDS[element.tagName.toLowerCase()] ?? (element.textContent?.trim() ? 'Text' : 'Item');
}

function nameOf(element: Element): string {
  // Checked by name, because elements of the phone-size copy belong to another window.
  if (element.localName === 'img') {
    const image = element as HTMLImageElement;
    return shortUrl(image.currentSrc || image.src);
  }
  // A dropdown's text is all of its choices run together, so its label is clearer.
  const text = element.localName === 'select' ? '' : element.textContent ?? '';
  return shorten(
    text.trim() || element.getAttribute('aria-label') || element.getAttribute('placeholder') ||
      element.getAttribute('name') || '', 50);
}

/** "/" or a language home page such as "/en". */
const HOME_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?$/i;

/** Names a link or button that has no text by what people see: a logo, picture or icon. */
function pictureName(element: Element): string | null {
  const picture = element.querySelector('img, svg');
  const link = element.localName === 'a' ? element as HTMLAnchorElement : null;
  const isLink = link !== null;
  const kind = isLink ? 'link' : 'button';
  if (!isLink && kindOf(element) !== 'Button') return null;

  const clues = [element, picture].map((item) =>
    `${item?.id ?? ''} ${item?.getAttribute('class') ?? ''} ${item?.getAttribute('src') ?? ''}`).join(' ');
  const goesHome = link !== null && link.origin === location.origin && HOME_PATH.test(link.pathname);
  if (isLink && (/logo/i.test(clues) || (picture && goesHome))) return 'Logo link';
  if (picture?.localName === 'img') return `Picture ${kind} "${nameOf(picture)}"`;
  return picture ? `Icon ${kind}` : null;
}

const isElement = (item: Element | Text): item is Element => item.nodeType === Node.ELEMENT_NODE;

function middleOf(item: Element | Text): number {
  const page = item.ownerDocument;
  const range = page.createRange();
  range.selectNodeContents(item);
  const box = isElement(item) ? item.getBoundingClientRect() : range.getBoundingClientRect();
  return box.top + (page.defaultView?.scrollY ?? 0);
}

/** Where a visitor would look for the item, in plain words. */
function whereIs(item: Element | Text): string {
  const element = isElement(item) ? item : item.parentElement;
  if (!element) return '';
  if (element.closest('dialog, [role="dialog"]')) return 'In a pop-up window';
  if (element.closest('footer, [role="contentinfo"]')) return 'In the footer, at the bottom of the page';
  const top = element.closest('header, nav, [role="banner"], [role="navigation"]');
  if (top && !top.closest('main, article, section')) return 'In the top menu';

  let nearest = '';
  const page = element.ownerDocument;
  const share = middleOf(item) / Math.max(1, page.documentElement.scrollHeight);
  if (!isElement(item) && share > 0.95) return 'At the very bottom of the page';
  for (const heading of page.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    if (heading === item || heading.contains(item)) break;
    if (!(heading.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    nearest = heading.textContent?.trim() || nearest;
  }
  if (nearest) return `Below the heading "${shorten(nearest, 60)}"`;

  if (share < 0.33) return 'Near the top of the page';
  return share < 0.66 ? 'Around the middle of the page' : 'Near the bottom of the page';
}

/** An address for the element that still works when "Show me" is pressed later. */
function selectorFor(element: Element): string {
  const parts: string[] = [];
  for (let current: Element | null = element; current; current = current.parentElement) {
    if (current.id && element.ownerDocument.querySelectorAll(`#${CSS.escape(current.id)}`).length === 1) {
      parts.unshift(`#${CSS.escape(current.id)}`);
      break;
    }
    const tag = CSS.escape(current.localName);
    const twins = [...(current.parentElement?.children ?? [])].filter((child) => child.localName === current?.localName);
    parts.unshift(twins.length > 1 ? `${tag}:nth-of-type(${twins.indexOf(current) + 1})` : tag);
  }
  return parts.join(' > ');
}

export function placeOf(element: Element, detail?: string): Place {
  const name = nameOf(element);
  const code = `${element.localName}${[...element.classList].slice(0, 2).map((item) => `.${item}`).join('')}`;
  return {
    what: name
      ? `${kindOf(element)} "${name}"`
      : pictureName(element) ?? `${kindOf(element)} with no text (${shorten(code, 50)})`,
    where: whereIs(element),
    selector: selectorFor(element),
    ...(detail ? { detail } : {}),
  };
}

const TEXT_LENGTH = 40;

/** For one line of text, which may lie directly inside the whole page. */
export function placeOfText(node: Text): Place {
  const parent = node.parentElement;
  return {
    what: `Text "${shorten(node.data, 50)}"`,
    where: whereIs(node),
    ...(parent ? { selector: selectorFor(parent), text: node.data.trim().slice(0, TEXT_LENGTH) } : {}),
  };
}

/** Describes the first few elements only: a page can have hundreds. */
export function placesOf<T extends Element>(elements: T[], detail?: (element: T) => string | undefined): Place[] {
  return elements.slice(0, MAX_PLACES).map((element) => placeOf(element, detail?.(element)));
}
