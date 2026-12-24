import type { OpenFrame } from '../frame';
import { issue, repeatedPenalty, scoreFromIssues } from '../score';
import { screenById, type Screen } from '../screens';
import type { CategoryResult, Issue, Place, ScanOptions } from '../types';
import { looksLikeFile, toSafeSameSiteUrl } from '../urls';
import { isVisible, shortUrl } from './dom';
import { checkForms } from './forms';
import { formIssues, tryForms, type TriedForm } from './try-forms';
import { isBrokenStatus, linkStatus } from './links';
import { placeOf } from './place';
import { forgetFailures, isStillSafe, nameOf, openSafeCopy, press, SHARED_PARTS, siteCrashes, wait, type Reaction } from './press';
import { isChosen, isCloseButton, isMenuButton, isSafeToPress, mayDoNothing } from './use-words';

const HOLDER_TAG = 'webaudit-use';
const TIME_LIMIT_MS = 35_000;
const MAX_BUTTONS = 15;
const MAX_LINKS = 8;
/** Items that did nothing are tried again in a fresh copy, with more patience. */
const MAX_CONFIRMED = 6;
const FIRST_WAIT_MS = 700;
const SECOND_WAIT_MS = 1_500;
const MENU_MOVE_MS = 600;
const TOP_AREA = 200;

const BUTTONS = 'button, [role="button"], input[type="button"]';

type Kind = 'button' | 'link';
interface Target { kind: Kind; element: Element; place: Place }
interface Tried extends Target { reaction: Reaction }

const classesOf = (element: Element) => element.getAttribute('class') ?? '';
const labelOf = (element: Element) =>
  `${element.id} ${element.getAttribute('aria-label') ?? ''} ${element.getAttribute('title') ?? ''}`;
const codeOf = (element: Element) => `${labelOf(element)} ${classesOf(element)}`;

const POINTED_AT = /:(?:hover|focus-within|focus-visible|focus|active|target)\b/g;

/** Whether styling alone changes this item when something is hovered or focused. */
function isStyledByPointing(item: Element): boolean {
  const search = (rules: CSSRuleList): boolean => [...rules].some((rule) => {
    const { selectorText, cssRules } = rule as CSSStyleRule;
    if (selectorText && selectorText.search(POINTED_AT) >= 0) {
      try {
        if (item.matches(selectorText.replace(POINTED_AT, ''))) return true;
      } catch {
        return true; // Too complex to judge, so give the website the benefit of the doubt.
      }
    }
    return cssRules ? search(cssRules) : false;
  });
  return [...item.ownerDocument.styleSheets].some((sheet) => {
    try {
      return search(sheet.cssRules);
    } catch {
      return true; // Styles from another website cannot be read.
    }
  });
}

/** A menu next to its button may open by hovering, which cannot be imitated. */
function hasHoverMenu(element: Element): boolean {
  const neighbours = [...(element.parentElement?.children ?? [])].filter((other) => other !== element);
  return neighbours.some((other) => !isVisible(other) && (other.matches('a, button, li') || other.querySelector('a, button, li')) && isStyledByPointing(other));
}

function buttonsToTry(page: Document, withShared: boolean): Element[] {
  const seen = new Set<string>();
  return [...page.querySelectorAll(BUTTONS)].filter((element) => {
    const name = nameOf(element);
    if (!isVisible(element) || !isSafeToPress(name, codeOf(element)) ||
      mayDoNothing(name, labelOf(element), classesOf(element))) return false;
    // Anything in a form could send it. Links inside buttons are checked as links.
    if (element.closest('form, [inert], [aria-disabled="true"]') || element.hasAttribute('form') || element.matches(':disabled')) return false;
    if (element.querySelector('a[href], input, select') || hasHoverMenu(element)) return false;
    if (!withShared && element.closest(SHARED_PARTS)) return false;
    // The tab or choice that is already chosen has nothing left to do.
    if (element.matches('[aria-selected="true"], [aria-checked="true"], [aria-pressed="true"], [aria-current]') ||
      isChosen(classesOf(element))) return false;
    // One "View details" stands for all of them.
    const key = `${name} ${classesOf(element)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, MAX_BUTTONS);
}

function menuLinksToTry(page: Document): Element[] {
  const here = toSafeSameSiteUrl(location.href, location.origin);
  const seen = new Set<string>();
  return [...page.querySelectorAll<HTMLAnchorElement>('header a[href], nav a[href]')].filter((link) => {
    const url = toSafeSameSiteUrl(link.href, location.origin);
    if (!url || url === here || seen.has(url) || looksLikeFile(url) || !isVisible(link)) return false;
    if ((link.target && link.target !== '_self') || link.hasAttribute('download') || link.hasAttribute('aria-current')) return false;
    // Often opens a submenu instead of a page.
    if (link.matches('[aria-haspopup], [aria-expanded], [role="button"]') || hasHoverMenu(link)) return false;
    seen.add(url);
    return true;
  }).slice(0, MAX_LINKS);
}

/** In a row of choices, the chosen one only reacts after another one is pressed. */
async function reactsAfterNeighbour(copy: OpenFrame, element: Element, withShared: boolean): Promise<boolean> {
  const row = element.parentElement;
  const neighbours = buttonsToTry(copy.view.document, withShared).filter((other) =>
    other !== element && (other.parentElement === row || (row !== null && other.parentElement?.parentElement === row.parentElement)));
  for (const neighbour of neighbours.slice(0, 2)) {
    await press(copy.view, neighbour, FIRST_WAIT_MS);
    if (!isStillSafe(copy) || !element.isConnected) return true; // It was replaced, so the row works.
    if ((await press(copy.view, element, FIRST_WAIT_MS)).reacted) return true;
  }
  return false;
}

/** Presses every button and menu link once; what looks wrong is pressed again in a fresh copy, and must go wrong twice. */
async function tryItems(parent: Node, withShared: boolean, deadline: number): Promise<Tried[] | null> {
  const hasButtons = [...document.querySelectorAll(BUTTONS)].some((button) => !button.closest(`form, ${SHARED_PARTS}`));
  if (!withShared && !hasButtons) return [];
  const screen = screenById('laptop');
  let copy = await openSafeCopy(parent, screen);
  if (!copy) return null;
  const page = copy.view.document;
  const targets: Target[] = [
    ...(withShared ? menuLinksToTry(page) : []).map((element) => ({ kind: 'link' as const, element, place: placeOf(element) })),
    ...buttonsToTry(page, withShared).map((element) => ({ kind: 'button' as const, element, place: placeOf(element) })),
  ];
  const tried: Tried[] = [];
  const suspects: Target[] = [];
  for (const target of targets) {
    if (Date.now() > deadline || !isStillSafe(copy)) break;
    // An earlier press may have hidden or replaced it.
    if (!target.element.isConnected || !isVisible(target.element)) continue;
    const reaction = await press(copy.view, target.element, FIRST_WAIT_MS);
    if (reaction.reacted && siteCrashes(reaction).length === 0) tried.push({ ...target, reaction });
    else suspects.push(target);
  }
  copy.frame.remove();

  for (const target of suspects.slice(0, MAX_CONFIRMED)) {
    if (Date.now() > deadline) break;
    copy = await openSafeCopy(parent, screen);
    if (!copy) break;
    const element = target.place.selector ? copy.view.document.querySelector(target.place.selector) : null;
    if (element && isVisible(element) && nameOf(element) === nameOf(target.element)) {
      const reaction = await press(copy.view, element, SECOND_WAIT_MS);
      if (!reaction.reacted && reaction.crashes.length === 0 && target.kind === 'button') {
        reaction.reacted = await reactsAfterNeighbour(copy, element, withShared);
      }
      tried.push({ ...target, reaction });
    }
    copy.frame.remove();
  }
  return tried;
}

function linksOnScreen(view: Window): number {
  return [...view.document.querySelectorAll('a[href]')].filter((link) => {
    const box = link.getBoundingClientRect();
    return isVisible(link) && box.right > 0 && box.left < view.innerWidth && box.bottom > 0 && box.top < view.innerHeight;
  }).length;
}

type MenuResult = { state: 'works' | 'does not open' | 'does not close'; place: Place } | null;

/** Opens and closes the phone menu. null when there is no menu button, or nothing certain can be said. */
async function tryMenu(parent: Node, screen: Screen, waitMs: number): Promise<MenuResult> {
  const copy = await openSafeCopy(parent, screen);
  if (!copy) return null;
  try {
    return await openAndClose(copy, screen, waitMs);
  } finally {
    copy.frame.remove();
  }
}

async function openAndClose(copy: OpenFrame, screen: Screen, waitMs: number): Promise<MenuResult> {
  const { view } = copy;
  const page = view.document;
  const button = [...page.querySelectorAll(BUTTONS)].find((element) =>
    isVisible(element) && element.getBoundingClientRect().top < TOP_AREA && isMenuButton(`${nameOf(element)} ${codeOf(element)}`) &&
    !element.closest('form') && !element.querySelector('a[href], input'));
  if (!button) return null;
  const place: Place = { ...placeOf(button), screens: [screen.id] };
  const before = linksOnScreen(view);
  const opened = await press(copy.view, button, waitMs);
  if (!opened.reacted) return hasHoverMenu(button) ? null : { state: 'does not open', place };

  // Background tabs do not play the opening movement, so closing cannot be judged there.
  if (document.hidden) return { state: 'works', place };
  await wait(MENU_MOVE_MS);
  const open = linksOnScreen(view);
  if (open <= before) return { state: 'works', place }; // It reacted, but in a way we cannot measure.

  const isClosed = async () => {
    await wait(MENU_MOVE_MS);
    return !isStillSafe(copy) || linksOnScreen(view) < open;
  };
  await press(copy.view, button, waitMs);
  if (await isClosed()) return { state: 'works', place };
  const closers = [...page.querySelectorAll(BUTTONS)].filter((element) =>
    element !== button && isVisible(element) && !element.closest('form') && (isCloseButton(nameOf(element)) || isCloseButton(codeOf(element))));
  for (const closer of closers.slice(0, 2)) {
    await press(copy.view, closer, waitMs);
    if (await isClosed()) return { state: 'works', place };
  }
  for (const type of ['keydown', 'keyup']) {
    (page.activeElement ?? page.body).dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  }
  if (await isClosed()) return { state: 'works', place };
  await press(copy.view, page.body, waitMs);
  if (await isClosed()) return { state: 'works', place };
  return { state: 'does not close', place };
}

async function checkMenu(parent: Node, deadline: number): Promise<MenuResult> {
  const screen = screenById('phone');
  const first = await tryMenu(parent, screen, FIRST_WAIT_MS);
  if (!first || first.state === 'works') return first;
  if (Date.now() > deadline) return null;
  const second = await tryMenu(parent, screen, SECOND_WAIT_MS);
  return second?.state === first.state ? second : null;
}

async function missingPages(tried: Tried[]): Promise<Place[]> {
  const found = await Promise.all(tried.map(async ({ kind, place, reaction }) => {
    const url = kind === 'button' && reaction.movedTo ? toSafeSameSiteUrl(reaction.movedTo, location.origin) : null;
    if (!url) return [];
    const status = await linkStatus(url);
    return isBrokenStatus(status) ? [{ ...place, detail: `Opens ${shortUrl(url)} (error ${status})` }] : [];
  }));
  return found.flat();
}

function useIssues(tried: Tried[], menu: MenuResult, missing: Place[]): Issue[] {
  const issues: Issue[] = [];
  const crashed = tried.flatMap(({ place, reaction }) => {
    const [error] = siteCrashes(reaction);
    return error ? [{ ...place, detail: `${error.message} (${shortUrl(error.file)}, line ${error.line})` }] : [];
  });
  if (crashed.length > 0) {
    issues.push(issue({
      id: 'press-crash', kind: 'bug', severity: 'high', penalty: repeatedPenalty(25, crashed.length, 50), count: crashed.length,
      title: 'A button breaks when it is pressed',
      why: 'They press it, but what they wanted probably does not happen.',
      fix: 'Ask your developer to repair this button.',
      developer: 'An error happens when it is pressed. Press F12 and choose Console, then press the button. The red error shows which line to correct.',
      places: crashed,
    }));
  }
  if (missing.length > 0) {
    issues.push(issue({
      id: 'button-missing-page', kind: 'bug', severity: 'high', penalty: repeatedPenalty(20, missing.length, 45), count: missing.length,
      title: 'A button opens a page that does not exist',
      why: 'They press it and get a "page not found" message.',
      fix: 'Ask your developer to correct where this button goes.',
      developer: 'Correct the address the button opens, or put the missing page back.',
      places: missing,
    }));
  }
  const dead = (kind: Kind) => tried.filter((item) =>
    item.kind === kind && !item.reaction.reacted && siteCrashes(item.reaction).length === 0).map(({ place }) => place);
  const buttons = dead('button');
  if (buttons.length > 0) {
    issues.push(issue({
      id: 'dead-buttons', kind: 'bug', severity: 'medium', penalty: repeatedPenalty(15, buttons.length, 40), count: buttons.length,
      title: 'Some buttons do nothing',
      why: 'They press the button and nothing happens.',
      fix: 'Ask your developer to make these buttons work, or to remove them.',
      developer: 'Connect the button to what it should do, or remove it.',
      places: buttons,
    }));
  }
  const links = dead('link');
  if (links.length > 0) {
    issues.push(issue({
      id: 'dead-menu-links', kind: 'bug', severity: 'high', penalty: repeatedPenalty(20, links.length, 45), count: links.length,
      title: 'Some menu links do not work',
      why: 'They press a link in the menu, but no page opens.',
      fix: 'Ask your developer to repair these menu links.',
      developer: 'The link has an address, but the code that runs when it is pressed stops it and then does not open the page.',
      places: links,
    }));
  }
  if (menu && menu.state !== 'works') {
    const opens = menu.state === 'does not close';
    issues.push(issue({
      id: opens ? 'menu-stuck-open' : 'menu-stuck', kind: 'bug', severity: opens ? 'medium' : 'high', penalty: opens ? 18 : 30,
      title: opens ? 'The phone menu does not close' : 'The phone menu does not open',
      why: opens ? 'The open menu stays in front of the page.' : 'They tap the menu button and nothing happens, so they cannot reach your other pages.',
      fix: 'Ask your developer to repair the phone menu.',
      developer: opens ? 'Make the menu button, a close button or a tap outside close it.' : 'Check the code that opens the menu, and that its file loads on phones.',
      places: [menu.place],
    }));
  }
  return issues;
}

export async function scanUse(what: ScanOptions['press'] = 'everything'): Promise<CategoryResult> {
  const withShared = what === 'everything';
  forgetFailures();
  const { forms, issues } = checkForms();
  const deadline = Date.now() + TIME_LIMIT_MS;
  const holder = document.createElement(HOLDER_TAG);
  holder.style.cssText = 'all:initial;position:fixed;left:-10000px;top:0;pointer-events:none';
  const inside = holder.attachShadow({ mode: 'closed' });
  document.documentElement.append(holder);
  let tried: Tried[] | null;
  let menu: MenuResult = null;
  let sent: TriedForm[] = [];
  try {
    // One after another, because a busy computer makes working buttons look dead. The many buttons go last, in case time runs out.
    if (forms > 0) sent = await tryForms(inside, withShared, deadline);
    if (withShared && Date.now() < deadline) menu = await checkMenu(inside, deadline);
    tried = await tryItems(inside, withShared, deadline);
  } finally {
    holder.remove();
  }
  if (!tried) {
    return {
      id: 'use', issues,
      // Most of this check could not run, so finding nothing is not a pass.
      score: issues.length > 0 ? scoreFromIssues(issues) : null,
      note: 'Buttons could not be tried safely on this page, so only the forms were read.',
    };
  }
  issues.push(...useIssues(tried, menu, await missingPages(tried)), ...formIssues(sent));
  const pressed = tried.length + (menu ? 1 : 0);
  if (pressed === 0 && forms === 0) {
    return { id: 'use', score: null, issues, note: 'Nothing on this page could be tried safely.' };
  }
  return {
    id: 'use', score: scoreFromIssues(issues), issues,
    note: `Buttons and menu links tried: ${pressed}, in a hidden copy of the page. Forms read: ${forms}` +
      `${sent.length > 0 ? `, and tried there with made-up answers: ${sent.length}` : ''}. ` +
      'Buttons such as Buy, Delete or Log out are never pressed, and nothing is ever sent to the website.',
  };
}
