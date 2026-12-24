// The main part of the results: every real problem as a card with a picture, in words that anyone understands.
import { buildQuestion } from '../ai/question';
import { realBugs } from '../company-report';
import { pageName } from '../page-name';
import type { Picture } from '../picture';
import { screenNames } from '../screens';
import type { Place, Report, ReportIssue } from '../types';
import { aiView } from './ai-view';
import { drawingFor } from './drawings';
import { h, itemOnThisPage, places, plural, sameAddress, type Actions, type PageActions } from './view';

const HIDDEN = 'Hidden right now. It may be in a closed menu or slider.';

/** Drawn on a canvas, because some websites forbid pictures that are not their own. */
function pictureView({ image, focus }: Picture, title: string): HTMLElement {
  const canvas = h('canvas', { class: 'shot', role: 'img', 'aria-label': `Picture of the problem: ${title}` });
  const draw = async () => {
    const [, type = 'image/jpeg', data = ''] = /^data:([^;]+);base64,(.*)$/s.exec(image) ?? [];
    const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))], { type }));
    const part = focus ?? { x: 0, y: 0, width: 1, height: 1 };
    canvas.width = Math.round(part.width * picture.width);
    canvas.height = Math.round(part.height * picture.height);
    canvas.getContext('2d')?.drawImage(picture, -Math.round(part.x * picture.width), -Math.round(part.y * picture.height));
    picture.close();
  };
  draw().catch((error: unknown) => {
    console.warn('WebAudit AI could not show a picture', error);
    canvas.replaceWith(drawingFor(''));
  });
  return canvas;
}

/** The first spot in one line, for people who want to look for it themselves. Files and settings are for the developer. */
function whereabouts({ pages }: ReportIssue): string {
  const place = pages.flatMap((page) => page.places).find(({ where }) => where);
  if (!place?.where) return '';
  return [`${place.what}. ${place.where}.`, place.screens && `On ${screenNames(place.screens)}.`].filter(Boolean).join(' ');
}

/** Shows one spot after another, starting again after the last. */
function showButton(spots: Place[], page: PageActions): HTMLElement {
  let next = 0;
  const label = () => (spots.length > 1 ? `Show me on the page (${next + 1} of ${spots.length})` : 'Show me on the page');
  const button = h('button', { type: 'button', class: 'show' }, label());
  const hint = h('p', { class: 'note', role: 'status' });
  button.addEventListener('click', async () => {
    const spot = spots[next];
    if (!spot) return;
    const isShown = await page.showPlace(spot);
    hint.textContent = isShown ? '' : HIDDEN;
    next = (next + 1) % spots.length;
    button.textContent = label();
  });
  return h('div', {}, button, hint);
}

function lookView(found: ReportIssue, page: PageActions | undefined): HTMLElement | null {
  const here = page && found.pages.find(({ url }) => sameAddress(url, location.href));
  const spots = here?.places.filter(({ selector, screens }) => selector || screens) ?? [];
  if (page && spots.length > 0) return showButton(spots, page);
  const other = found.pages.find(({ places: known }) => known.some(({ selector, screens }) => selector || screens));
  if (!other || here) return null;
  return h('a', { class: 'show', href: other.url, target: '_blank', rel: 'noopener' }, `Open the page: ${pageName(other.url)}`);
}

function problemCard(found: ReportIssue, position: string, report: Report, actions: Actions, picture: Picture | undefined): HTMLElement {
  const area = report.categories.find(({ issues }) => issues.includes(found))?.id ?? '';
  const facts = [
    position, found.count > 1 && `found ${found.count} times`,
    report.scope === 'site' && `on ${plural(found.pages.length, 'page')}`,
  ].filter(Boolean).join(' · ');
  const where = whereabouts(found);
  const spots = places(found, actions);
  if (spots) spots.open = true;
  return h('section', { class: 'problem', 'data-area': area, 'aria-label': `${position}: ${found.title}` },
    h('p', { class: 'facts' }, facts),
    h('h3', {}, found.title),
    h('div', { class: 'look' }, picture ? pictureView(picture, found.title) : drawingFor(found.id)),
    where && h('p', { class: 'where' }, where),
    h('h4', {}, 'What visitors see'), h('p', {}, found.why),
    h('h4', {}, 'What to do'), h('p', {}, found.fix),
    lookView(found, actions.page),
    h('details', { class: 'developer' }, h('summary', {}, 'For the developer'),
      h('p', {}, found.developer ?? found.fix),
      spots,
      aiView(() => buildQuestion(found, itemOnThisPage), actions.ai)));
}

/** All real problems, the most serious first. */
export function problemsView(report: Report, actions: Actions, pictures: ReadonlyMap<string, Picture>): HTMLElement[] {
  const problems = realBugs(report);
  return problems.map((found, index) =>
    problemCard(found, `Problem ${index + 1} of ${problems.length}`, report, actions, pictures.get(found.id)));
}
