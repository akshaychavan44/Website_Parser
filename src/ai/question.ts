import type { Place, ReportIssue } from '../types';
import { screenNames } from '../screens';
import type { AiQuestion } from './messages';

const MAX_PLACES = 3;
const MAX_CODE_PLACES = 2;
const MAX_CODE = 1_500;
const MAX_VALUE = 120;
/** Larger parts of a page are sent as their first tag only. */
const MAX_ELEMENT = 6_000;

/** Attributes that explain a bug. Anything else, such as saved answers and tokens, stays in the browser. */
const USEFUL = /^(?:id|class|style|href|src|srcset|alt|title|type|role|name|for|placeholder|required|pattern|disabled|hidden|width|height|loading|target|rel|onclick|autocomplete|novalidate|minlength|maxlength|aria-[a-z]+)$/;

/** Web addresses can carry sign-in codes after "?" or "#". A plain "#section" is part of the page and is kept. */
const withoutSecrets = (value: string) => value.replace(/\?[^\s"')#,]*/g, '').replace(/#[^\s"')]*=[^\s"')]*/g, '');

/** Hides email addresses and long numbers, such as phone, card and order numbers. */
export const withoutPersonal = (text: string): string => text
  .replace(/[\w.+-]+(?:@|%40)[\w-]+(?:\.[\w-]+)+/g, '[email]')
  .replace(/\+?\d(?:[\s().-]?\d){7,}/g, '[number]');

/** The code of one item without scripts, form contents, hidden fields or secrets. */
export function cleanCode(element: Element): string {
  // Copied into an empty page, where pictures do not load and code does not run.
  const inert = document.implementation.createHTMLDocument('');
  const copy = inert.importNode(element, element.outerHTML.length <= MAX_ELEMENT);
  for (const part of copy.querySelectorAll('script, style, noscript, template, iframe, input[type="hidden"]')) part.remove();
  for (const drawing of copy.querySelectorAll('svg')) drawing.replaceChildren();
  for (const item of [copy, ...copy.querySelectorAll('*')]) {
    if (item.localName === 'textarea') item.textContent = '';
    for (const { name, value } of [...item.attributes]) {
      if (!USEFUL.test(name)) item.removeAttribute(name);
      else {
        const safe = /^(?:href|src|srcset|style|onclick)$/.test(name) ? withoutSecrets(value) : value;
        item.setAttribute(name, safe.startsWith('data:') ? 'data:…' : safe.slice(0, MAX_VALUE));
      }
    }
  }
  const code = withoutPersonal(copy.outerHTML.replace(/\s+/g, ' '));
  return code.length > MAX_CODE ? `${code.slice(0, MAX_CODE)}…` : code;
}

function inWords({ what, where, detail, screens }: Place): string {
  return withoutPersonal(withoutSecrets([what, where, detail, screens && `Goes wrong on ${screenNames(screens)}`].filter(Boolean).join('. ')));
}

/** `find` returns the item on the open page, or null for places on other pages. */
export function buildQuestion(found: ReportIssue, find: (place: Place, url: string) => Element | null): AiQuestion {
  const places = found.pages.flatMap((page) => page.places.map((place) => ({ place, url: page.url })));
  return {
    problem: found.title,
    why: found.why,
    usualFix: found.developer ?? found.fix,
    places: places.slice(0, MAX_PLACES).map(({ place }) => inWords(place)),
    code: places.flatMap(({ place, url }) => find(place, url) ?? []).slice(0, MAX_CODE_PLACES).map(cleanCode),
  };
}

/** For pasting into a chat such as Gemini in Chrome. */
export function chatText(question: AiQuestion): string {
  return `I am checking this website for bugs and I am not a programmer. An automatic check found the bug below.
Please tell me in simple words what is wrong, then the steps to fix it, and show the corrected code if a code change is needed.
Say so if you are not sure about something.

${questionText(question)}`;
}

export function questionText(question: AiQuestion): string {
  return [
    `Problem: ${question.problem}`, `What visitors see: ${question.why}`, `Usual fix: ${question.usualFix}`,
    question.places.length > 0 && `Found at:\n${question.places.map((place) => `- ${place}`).join('\n')}`,
    question.code.length > 0 && `Code from the page:\n${question.code.join('\n')}`,
  ].filter(Boolean).join('\n');
}
