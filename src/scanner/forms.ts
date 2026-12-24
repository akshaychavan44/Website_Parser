import { issue, repeatedPenalty } from '../score';
import type { Issue } from '../types';
import { isVisible } from './dom';
import { placesOf } from './place';

const TEXT_TYPES = /^(?:text|email|tel|number|url|password|date|textarea)$/;
const ORDINARY_EMAIL = 'maria.lopez@gmail.com';
const NEWER_EMAIL = 'maria@lopez.photography';
const WRONG_EMAIL = 'not an email';

export type Field = HTMLInputElement | HTMLTextAreaElement;

// Checked by name, because elements of the hidden copy belong to another window.
export const isTextField = (item: Element): item is Field =>
  /^(?:input|textarea)$/.test(item.localName) && TEXT_TYPES.test((item as Field).type);

/** Tries a value on a loose copy of the box, so nothing is typed into the page. */
function accepts(field: HTMLInputElement, value: string): boolean {
  const copy = document.createElement('input');
  copy.type = field.type;
  if (field.pattern) copy.pattern = field.pattern;
  copy.value = value;
  return copy.validity.valid;
}

export function isEmailBox(field: Field): field is HTMLInputElement {
  if (field.localName !== 'input' || !/^(?:text|email)$/.test(field.type)) return false;
  if (field.type === 'email') return true;
  const words = [field.name, field.id, field.placeholder, field.autocomplete, ...[...(field.labels ?? [])].map((label) => label.textContent)].join(' ');
  return /e-?mail/i.test(words) && !/phone|mobile|user|\bor\b/i.test(words);
}

/** Checks the rules of each form by reading them. `try-forms.ts` fills them in, in a hidden copy. */
export function checkForms(): { forms: number; issues: Issue[] } {
  const forms = [...document.forms].filter((form) =>
    isVisible(form) && form.getAttribute('role') !== 'search' && [...form.elements].some((item) => isTextField(item) && item.type !== 'password' && isVisible(item)));
  const stuck: Field[] = [];
  const picky: HTMLInputElement[] = [];
  const loose: HTMLInputElement[] = [];
  const optional: HTMLFormElement[] = [];

  for (const form of forms) {
    const fields = [...form.elements].filter(isTextField).filter((field) => field.willValidate);
    const visible = fields.filter(isVisible);
    const buttons = [...form.elements].filter((item): item is HTMLButtonElement | HTMLInputElement =>
      (item instanceof HTMLButtonElement || item instanceof HTMLInputElement) && /^(?:submit|button|image)$/.test(item.type) && isVisible(item));
    const senders = buttons.filter(({ type }) => type !== 'button');
    // With "novalidate" the website checks the answers with its own code, which only runs when sending.
    const browserChecks = !form.noValidate && !senders.some(({ formNoValidate }) => formNoValidate);
    picky.push(...(browserChecks ? visible.filter(isEmailBox).filter((field) => accepts(field, ORDINARY_EMAIL) && !accepts(field, NEWER_EMAIL)) : []));
    if (!browserChecks) continue;

    // The next step of a longer form is hidden on purpose.
    const hasSteps = buttons.some((button) => /next|continue|step/i.test(`${button.textContent} ${button.value}`));
    if (senders.length > 0 && !hasSteps) {
      stuck.push(...fields.filter((field) => field.required && !field.value && !field.checkVisibility()));
    }
    loose.push(...visible.filter(isEmailBox).filter((field) => accepts(field, WRONG_EMAIL)));
    const isRequired = [...form.elements].some((item) => item.matches(':required, [aria-required="true"]'));
    if (visible.length >= 2 && !isRequired) optional.push(form);
  }

  const issues: Issue[] = [];
  if (stuck.length > 0) {
    issues.push(issue({
      id: 'form-stuck', kind: 'bug', severity: 'high', penalty: repeatedPenalty(30, stuck.length, 50), count: stuck.length,
      title: 'A form cannot be sent',
      why: 'They press send and nothing happens. No message says why.',
      fix: 'Ask your developer to repair this form.',
      developer: 'It needs an answer in a box that visitors cannot see. Remove "required" from the hidden box, or show the box.',
      // Hidden, so there is nothing to point at.
      places: placesOf(stuck, () => 'This box is hidden, but must be filled in').map(({ selector: _hidden, ...place }) => place),
    }));
  }
  if (picky.length > 0) {
    issues.push(issue({
      id: 'email-refused', kind: 'bug', severity: 'medium', penalty: repeatedPenalty(15, picky.length, 30), count: picky.length,
      title: 'A form refuses some correct email addresses',
      why: 'Some people are told that their real email address is wrong, so they cannot contact you.',
      fix: 'Ask your developer to let the form accept every correct email address.',
      developer: 'Addresses with a longer ending, such as .photography, are refused. Remove the pattern from the box. type="email" already checks addresses correctly.',
      places: placesOf(picky, () => `Refuses ${NEWER_EMAIL}`),
    }));
  }
  if (loose.length > 0) {
    issues.push(issue({
      id: 'email-unchecked', kind: 'tip', severity: 'low', penalty: repeatedPenalty(4, loose.length, 10), count: loose.length,
      title: 'Email box may accept a wrong address',
      why: 'The browser does not check it. The website may still check it when the form is sent, which we never do.',
      fix: 'Use type="email" on the box. Phones then also show the @ key.',
      places: placesOf(loose),
    }));
  }
  if (optional.length > 0) {
    issues.push(issue({
      id: 'form-empty', kind: 'tip', severity: 'low', penalty: repeatedPenalty(4, optional.length, 10), count: optional.length,
      title: 'Form may be sent empty',
      why: 'No box is marked as needed. The website may still check this when the form is sent, which we never do.',
      fix: 'Add "required" to the boxes you need an answer in.',
      places: placesOf(optional).map((place) => ({ ...place, what: 'Form' })),
    }));
  }
  return { forms: forms.length, issues };
}
