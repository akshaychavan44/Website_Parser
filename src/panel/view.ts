import { rate, type Rating } from '../score';
import { pageName } from '../page-name';
import type { Picture } from '../picture';
import { SCREENS, screenNames, type ScreenId } from '../screens';
import type { AiActions } from './ai-view';
import { problemsView } from './problems';
import type { CategoryId, Place, Report, ReportCategory, ReportIssue, ScreenResult } from '../types';

const NAMES: Record<CategoryId, string> = {
  links: 'Links & Images', use: 'Buttons & Forms', errors: 'Page Errors', mobile: 'Mobile & Layout', design: 'Text & Design',
  speed: 'Speed', security: 'Security', accessibility: 'Accessibility',
};
export const VERDICTS: Record<Rating, string> = {
  good: 'Good', fair: 'Needs work', poor: 'Poor', unknown: 'Not measured',
};

type Child = Node | string | null | undefined | false;

/** Builds elements with text only, never HTML: results contain words taken from the page. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, attributes: Record<string, string> = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children.filter((child): child is Node | string => Boolean(child)));
  return element;
}

export function icon(path: string, className = ''): SVGSVGElement {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  const attributes = {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: className,
  };
  for (const [name, value] of Object.entries(attributes)) svg.setAttribute(name, value);
  const shape = document.createElementNS(namespace, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

/** Set through CSSOM because a page's security policy can block style attributes. */
export function withScore<T extends HTMLElement>(element: T, percent: number): T {
  element.style.setProperty('--score', `${percent}%`);
  return element;
}

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function pagePath(address: string): string {
  const url = new URL(address);
  return url.pathname + url.search;
}

export const sameAddress = (a: string, b: string) => a.split('#')[0] === b.split('#')[0];

export interface Actions {
  ai: AiActions;
  /** Missing on pages that show a saved scan, where the website itself is not open. */
  page?: PageActions;
}

export interface PageActions {
  /** Points at a place; false when it stays hidden or is gone. */
  showPlace(place: Place): Promise<boolean>;
  /** Downloads a picture of a place; false when it could not be taken. */
  savePicture(place: Place, title: string): Promise<boolean>;
  openScreen(screen: ScreenId): Promise<boolean>;
  /** Opens the page once more to catch errors. Chrome asks for permission first. */
  findErrors(): void;
}

export function itemOnThisPage(place: Place, url: string): Element | null {
  return place.selector && sameAddress(url, location.href) ? document.querySelector(place.selector) : null;
}

function placeView(place: Place, title: string, page: PageActions | undefined): HTMLElement {
  const item = h('li', {},
    h('div', { class: 'what' }, place.what),
    place.where && h('div', {}, place.where),
    place.detail && h('div', {}, place.detail),
    place.screens && h('div', { class: 'on' }, `Goes wrong on ${screenNames(place.screens)}`),
  );
  if (page && (place.selector || place.screens)) {
    const show = h('button', { type: 'button', class: 'find' }, 'Show me');
    const save = h('button', { type: 'button', class: 'find' }, 'Save picture');
    show.addEventListener('click', async () => {
      const shown = await page.showPlace(place);
      show.textContent = shown ? 'Show me' : 'Hidden right now (it may be in a closed menu or slider)';
    });
    save.addEventListener('click', async () => {
      save.disabled = true;
      const saved = await page.savePicture(place, title);
      save.textContent = saved ? 'Picture saved' : 'Not visible, so no picture was taken';
      save.disabled = false;
    });
    item.append(h('div', { class: 'finds' }, show, save));
  }
  return item;
}

/** Points out items such as a menu button that repeat on many pages and need only one fix. */
function repeatedItems(found: ReportIssue): string[] {
  const seen = new Map<string, number>();
  for (const page of found.pages) {
    const onPage = new Set(page.places.filter(({ where }) => where).map(({ what }) => what));
    for (const what of onPage) seen.set(what, (seen.get(what) ?? 0) + 1);
  }
  return [...seen].filter(([, pages]) => pages > 1).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([what, pages]) => `${what} is on ${pages} pages. It is probably one shared part, so one fix may solve them all.`);
}

export function places(found: ReportIssue, actions: Actions): HTMLDetailsElement | null {
  const isSite = found.pages.length > 1;
  if (!isSite && found.pages.every((page) => page.places.length === 0)) return null;
  const groups = found.pages.map((page) => {
    const onThisPage = sameAddress(page.url, location.href);
    const hidden = page.count - page.places.length;
    return h('section', { class: 'page' },
      h('h4', {}, pageName(page.url)),
      onThisPage
        ? h('div', { class: 'path' }, 'The page you have open')
        : h('a', { class: 'path', href: page.url, target: '_blank', rel: 'noopener' }, `Open ${pagePath(page.url)}`),
      page.places.length > 0 &&
        h('ul', {}, ...page.places.map((place) => placeView(place, found.title, onThisPage ? actions.page : undefined))),
      page.places.length > 0 && hidden > 0 && h('p', { class: 'path' }, `and ${hidden} more on this page`),
    );
  });
  return h('details', {}, h('summary', {}, 'Show where'),
    ...repeatedItems(found).map((text) => h('p', { class: 'tip' }, text)), ...groups);
}

function tipView(found: ReportIssue, scope: Report['scope'], actions: Actions): HTMLElement {
  const facts = [
    found.count > 1 && `found ${found.count} times`,
    scope === 'site' && `on ${plural(found.pages.length, 'page')}`,
  ].filter(Boolean).join(', ');
  return h('div', { class: 'issue' },
    h('h3', {}, found.title),
    facts && h('div', { class: 'meta' }, facts),
    h('p', {}, found.why),
    h('p', { class: 'fix' }, h('b', {}, 'How to fix: '), found.developer ?? found.fix),
    places(found, actions),
  );
}

function screensView(screens: ScreenResult[], page: PageActions | undefined): HTMLElement {
  return h('div', { class: 'screens' }, ...SCREENS.flatMap((screen): HTMLElement[] => {
    const result = screens.find(({ id }) => id === screen.id);
    if (!result) return [];
    const { problems } = result;
    const [look, text] = problems === null ? ['unknown', 'Not sure'] : problems === 0 ? ['good', 'Looks right'] : ['poor', plural(problems, 'problem')];
    const facts = [h('strong', {}, screen.name), h('span', {}, `${screen.width} px`), h('b', {}, text)];
    if (!page) return [h('div', { class: `screen ${look}` }, ...facts)];
    const button = h('button', { type: 'button', class: `screen ${look}`, title: `Open the page as a ${screen.name.toLowerCase()}` }, ...facts);
    button.addEventListener('click', () => void page.openScreen(screen.id));
    return [button];
  }));
}

function errorsButton(page: PageActions): HTMLElement {
  const button = h('button', { type: 'button', class: 'find' }, 'Check page errors');
  button.addEventListener('click', (event) => {
    if (event.isTrusted) page.findErrors(); // Ignore clicks faked by the page.
  });
  return button;
}

function categoryRow(category: ReportCategory, scope: Report['scope'], actions: Actions): HTMLElement {
  const rating = rate(category.score);
  const bugs = category.issues.filter(({ kind }) => kind === 'bug');
  const tips = category.issues.filter(({ kind }) => kind === 'tip');
  const detailsId = `details-${category.id}`;
  const score = category.score === null ? '–' : String(category.score);
  const button = h('button', {
    type: 'button', 'aria-expanded': 'false', 'aria-controls': detailsId,
    'aria-label': `${NAMES[category.id]}: ${category.score === null ? 'not measured' : `${score} out of 100`}, ${VERDICTS[rating]}${bugs.length > 0 ? `, ${plural(bugs.length, 'problem')}` : ''}`,
  },
    h('span', {}, NAMES[category.id], bugs.length > 0 && h('span', { class: 'bugs' }, plural(bugs.length, 'problem'))),
    h('span', { class: 'bar' }, withScore(h('i'), category.score ?? 0)),
    h('span', { class: 'score' }, score),
    icon('m6 9 6 6 6-6', 'chevron'),
  );
  const details = h('div', { class: 'details', id: detailsId, hidden: '' },
    ...tips.map((found) => tipView(found, scope, actions)),
    bugs.length > 0 && h('p', { class: 'clear' }, `The ${plural(bugs.length, 'problem')} found here ${bugs.length === 1 ? 'is' : 'are'} in the list above.`),
    bugs.length + tips.length === 0 && category.score !== null && h('p', { class: 'clear' }, 'Nothing to improve here.'),
    category.note && h('p', { class: 'note' }, category.note),
  );
  button.addEventListener('click', () => {
    details.hidden = !details.hidden;
    button.setAttribute('aria-expanded', String(!details.hidden));
  });
  return h('div', { class: `row ${rating}`, 'data-category': category.id }, button, details);
}

function scopeText(report: Report): string {
  if (report.scope === 'page') return 'This page';
  const skipped = report.pagesSkipped > 0 ? `, ${report.pagesSkipped} could not be opened` : '';
  return `${plural(report.pagesChecked, 'page')} checked${skipped}${report.stoppedEarly ? ' (stopped early)' : ''}`;
}

/** What could not be checked must be said clearly, or it would look like a pass. */
function uncheckedView(report: Report, page: PageActions | undefined): HTMLElement | null {
  const areas = report.categories.filter(({ score, needsReopening }) => score === null || needsReopening);
  if (areas.length === 0) return null;
  return h('div', { class: 'unchecked' },
    ...areas.map(({ id, note }) => h('p', {}, h('b', {}, `Not fully checked: ${NAMES[id]}.`), note && ` ${note}`)),
    page && areas.some(({ needsReopening }) => needsReopening) && errorsButton(page));
}

/** Everything below the score: the problems, then the screen sizes, and all small things in one closed line. */
export function resultsView(report: Report, actions: Actions, pictures: ReadonlyMap<string, Picture>): Node[] {
  const screens = report.categories.find((category) => category.screens)?.screens;
  const tips = report.categories.flatMap(({ issues }) => issues).filter(({ kind }) => kind === 'tip').length;
  return [
    ...[uncheckedView(report, actions.page)].filter((part) => part !== null),
    ...problemsView(report, actions, pictures),
    ...(screens ? [h('section', { class: 'sizes' }, h('h3', {}, 'On every screen size'), screensView(screens, actions.page))] : []),
    h('details', { class: 'more' },
      h('summary', {}, `Scores and small suggestions${tips > 0 ? ` (${tips})` : ''}`),
      tips > 0 && h('p', { class: 'note' }, 'Good to have, but visitors will not notice most of these. They do not change the score.'),
      h('div', { class: 'rows' }, ...report.categories.map((category) => categoryRow(category, report.scope, actions)))),
  ];
}

export const problemCount = (count: number): string => (count === 0 ? 'No problems found' : `${plural(count, 'problem')} to fix`);

export function reportView(report: Report, actions: Actions, pictures: ReadonlyMap<string, Picture>): Node[] {
  const rating = rate(report.overall);
  const bugs = report.categories.flatMap(({ issues }) => issues).filter(({ kind }) => kind === 'bug').length;
  return [
    h('div', { class: rating },
      h('div', { class: 'total' },
        h('div', { class: 'figure', 'aria-label': `Overall score ${report.overall ?? 'not measured'} out of 100` },
          report.overall === null ? '–' : String(report.overall)),
        h('div', {},
          h('div', { class: 'found' }, problemCount(bugs)),
          h('div', { class: 'verdict' }, VERDICTS[rating]),
          h('div', { class: 'scope' }, `Out of 100 · ${scopeText(report)}`)),
      ),
      withScore(h('div', { class: 'ruler' }), report.overall ?? 0),
    ),
    ...resultsView(report, actions, pictures),
  ];
}

export function busyView(title: string, detail: string, percent?: number): Node {
  const ruler = h('div', { class: `ruler${percent === undefined ? ' waiting' : ''}` });
  if (percent !== undefined) {
    withScore(ruler, percent);
    ruler.style.setProperty('--bar', 'var(--ink)');
  }
  return h('div', { class: 'busy', role: 'status' }, h('strong', {}, title), h('p', {}, detail), ruler);
}

export function messageView(text: string): HTMLElement {
  return h('p', { class: 'message', role: 'alert' }, text);
}
