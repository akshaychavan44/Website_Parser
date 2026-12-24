import { buildMessage, type CompanyBug, type CompanyReport, type Contact } from '../company-report';
import { drawingFor } from '../panel/drawings';
import { h } from '../panel/view';
import { screenNames } from '../screens';
import { REPORT_KEY } from '../types';

const LEVELS = { high: 'Fix first', medium: 'Should fix', low: 'Small' } as const;
const PAGES_LISTED = 6;
const PLACES_LISTED = 5;
const CONTACT_KEY = 'contact';

const tools = document.querySelector('#tools');
const sheet = document.querySelector('#sheet');

function bugView(bug: CompanyBug, index: number, onRemove: () => void): HTMLElement {
  const remove = h('button', { type: 'button', class: 'remove' }, 'Remove from report');
  remove.addEventListener('click', onRemove);
  const extraPages = bug.pages.length - PAGES_LISTED;
  return h('section', { class: 'bug' },
    h('header', {},
      h('span', { class: 'number' }, String(index + 1)),
      h('h2', {}, bug.title),
      h('span', { class: `level ${bug.severity}` }, LEVELS[bug.severity])),
    bug.picture ? h('img', { src: bug.picture, alt: `Picture of the problem: ${bug.title}` }) : drawingFor(bug.id),
    h('h3', {}, 'What visitors see'),
    h('p', {}, bug.why),
    h('h3', {}, 'What to do'),
    h('p', {}, bug.fix),
    h('h3', {}, 'Where'),
    ...bug.pages.slice(0, PAGES_LISTED).flatMap((page) => {
      const extra = page.count - Math.min(page.places.length, PLACES_LISTED);
      return [
        h('div', { class: 'page-name' }, `${page.name} `, h('a', { href: page.url }, page.url)),
        h('ul', { class: 'places' },
          ...page.places.slice(0, PLACES_LISTED).map((place) => h('li', {},
            h('b', {}, place.what),
            [place.where, place.detail, place.screens && `Goes wrong on ${screenNames(place.screens)}`]
              .filter(Boolean).map((part) => `. ${part}`).join(''))),
          page.places.length > 0 && extra > 0 && h('li', {}, `and ${extra} more`)),
      ];
    }),
    extraPages > 0 && h('p', {}, `and on ${extraPages} more pages`),
    bug.developer && h('h3', {}, 'For the developer'),
    bug.developer && h('p', {}, bug.developer),
    remove);
}

function sheetView(report: CompanyReport, contact: Contact, redraw: () => void): Node[] {
  const count = report.bugs.length;
  const date = new Date(report.madeAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const facts = [
    date, `${report.pagesChecked} page${report.pagesChecked === 1 ? '' : 's'} checked`,
    report.screensChecked && 'six screen sizes, from small phone to desktop',
  ].filter(Boolean).join(', ');
  return [
    h('h1', {}, count === 0 ? `No problems listed for ${report.site}` : `${count} problem${count === 1 ? '' : 's'} found on ${report.site}`),
    h('p', { class: 'facts' }, facts),
    h('p', { class: 'from' }, [contact.name && `Prepared by ${contact.name}`, contact.details].filter(Boolean).join('\n')),
    ...report.bugs.map((bug, index) => bugView(bug, index, () => {
      report.bugs.splice(index, 1);
      redraw();
    })),
    h('p', { class: 'end' }, 'Found by visiting the public pages of this website and checking what visitors see. Nothing on the website was changed.'),
  ];
}

async function start(): Promise<void> {
  if (!tools || !sheet) return;
  const key = REPORT_KEY + location.hash.slice(1);
  const saved = await chrome.storage.session.get(key);
  const report = saved[key] as CompanyReport | undefined;
  if (!report) {
    sheet.append(h('h1', {}, 'This report is no longer here'),
      h('p', { class: 'facts' }, 'Reports are kept until you close Chrome. Open the website, scan it again and press "Make company report".'));
    return;
  }
  document.title = `${report.site} website report`;
  const stored = (await chrome.storage.local.get(CONTACT_KEY))[CONTACT_KEY] as Contact | undefined;
  const contact: Contact = { name: stored?.name ?? '', details: stored?.details ?? '' };

  const name = h('input', { type: 'text', autocomplete: 'name', value: contact.name });
  const details = h('input', { type: 'text', placeholder: 'Email, phone or website', value: contact.details });
  const message = h('textarea', { spellcheck: 'true' });
  const print = h('button', { type: 'button', class: 'main' }, 'Save as PDF');
  const copy = h('button', { type: 'button', class: 'side' }, 'Copy message');

  const missing = h('p', { class: 'missing' });

  const redraw = () => {
    sheet.replaceChildren(...sheetView(report, contact, redraw));
    message.value = buildMessage(report, contact);
    copy.disabled = report.bugs.length === 0;
    const without = report.bugs.filter(({ picture }) => !picture).length;
    missing.hidden = without === 0;
    missing.textContent = `${without} ${without === 1 ? 'problem has' : 'problems have'} no picture, only a simple drawing. Either there is nothing to photograph (like a missing file), the item was hidden in a menu or slider, or it is on another page.`;
  };
  for (const [field, input] of [['name', name], ['details', details]] as const) {
    input.addEventListener('input', () => {
      contact[field] = input.value;
      redraw();
      void chrome.storage.local.set({ [CONTACT_KEY]: contact });
    });
  }
  print.addEventListener('click', () => window.print());
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(message.value);
      copy.textContent = 'Copied';
    } catch {
      message.select();
      copy.textContent = 'Press Ctrl+C to copy';
    }
    setTimeout(() => { copy.textContent = 'Copy message'; }, 2_500);
  });
  tools.append(
    h('label', {}, 'Your name', name), h('label', {}, 'Your contact details', details), print,
    h('p', {}, 'In the print window, choose "Save as PDF".'), missing,
    h('label', {}, 'Message to the company', message), copy,
    h('p', {}, 'You can change the message before copying it. Nothing is sent for you.'),
  );
  redraw();
}

void start();
