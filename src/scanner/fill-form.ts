// Runs with the page's own code inside a locked hidden copy, never in the page itself. It must stay there:
// Chrome does not apply the lock to what the extension's separate code sets off, such as loading a background picture.
import type { FormResult } from '../types';
import { isVisible } from './dom';
import { isEmailBox, isTextField, type Field } from './forms';
import { nameOf, press, siteCrashes, wait } from './press';
import { isSendButton } from './use-words';

/** Time for the website to react to what was typed, so that is not mistaken for a reaction to the button. */
const TYPED_MS = 400;
const SEND_WAIT_MS = 1_500;

export const wordsOf = (item: Element) =>
  ['id', 'name', 'placeholder', 'aria-label', 'autocomplete'].map((name) => item.getAttribute(name) ?? '').join(' ');

export function sendButton(form: HTMLFormElement): HTMLButtonElement | HTMLInputElement | undefined {
  const buttons = [...form.elements].filter((item): item is HTMLButtonElement | HTMLInputElement =>
    /^(?:button|input)$/.test(item.localName) && /^(?:submit|image|button)$/.test((item as HTMLButtonElement).type) && isVisible(item));
  return buttons.find(({ type }) => type !== 'button') ?? buttons.find((button) => isSendButton(nameOf(button)));
}

function madeUpAnswer(field: Field): string {
  const about = `${wordsOf(field)} ${[...(field.labels ?? [])].map((label) => label.textContent).join(' ')}`;
  if (field.type === 'email' || isEmailBox(field)) return 'maria.lopez@example.com';
  if (field.type === 'tel' || /phone|mobile|whats ?app/i.test(about)) return '9876543210';
  if (field.type === 'url' || /website|url/i.test(about)) return 'https://example.com';
  const least = field.getAttribute('min');
  if (field.type === 'number') return least || '1';
  if (field.type === 'date') return least || new Date().toISOString().slice(0, 10);
  if (/zip|postal|post ?code|pin ?code/i.test(about)) return '400001';
  const text = field.type === 'textarea' ? 'This is a test message.' : 'Maria Lopez';
  const long = field.minLength > text.length ? text.repeat(Math.ceil(field.minLength / text.length)) : text;
  return field.maxLength > 0 ? long.slice(0, field.maxLength) : long;
}

/** The browser's own way of setting a value. Frameworks such as React replace it on each box, and then miss the change. */
function setValue(item: Element, value: string): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(item), 'value')?.set?.call(item, value);
}

function fill(form: HTMLFormElement): void {
  const changed = (item: Element) => {
    for (const name of ['input', 'change']) item.dispatchEvent(new Event(name, { bubbles: true }));
    item.dispatchEvent(new FocusEvent('blur'));
    item.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  };
  const chosen = new Set<string>();
  for (const item of form.elements) {
    // Hidden boxes are often traps for robots, or belong to a later step.
    if (!isVisible(item) || item.matches(':disabled, [readonly]')) continue;
    if (item.localName === 'select') {
      const list = item as HTMLSelectElement;
      const choice = [...list.options].find(({ value, disabled }) => value && !disabled);
      if (list.value || !choice) continue;
      setValue(list, choice.value);
      changed(list);
    } else if (item.matches('[type="checkbox"]')) {
      if (item.matches(':required:not(:checked)')) (item as HTMLInputElement).click();
    } else if (item.matches('[type="radio"]')) {
      const { name } = item as HTMLInputElement;
      if (!chosen.has(name)) (item as HTMLInputElement).click();
      chosen.add(name);
    } else if (isTextField(item) && !item.value) {
      setValue(item, madeUpAnswer(item));
      changed(item);
    }
  }
}

/** Sends a form that nothing takes care of: the browser just opens the same page again. */
function goesNowhere(form: HTMLFormElement, button: Element): boolean {
  const action = form.getAttribute('action')?.trim() ?? '';
  // A page can receive answers sent with "post" at its own address, so only the other way is certain.
  return (action === '' || action === '#') && form.method === 'get' && !button.hasAttribute('formaction') &&
    [...form.elements].some((item) => isVisible(item) && (item.localName === 'textarea' || (isTextField(item) && isEmailBox(item))));
}

/** null when nothing certain can be said, for example because the made-up answers do not fit. */
export async function fillAndSend(index: number): Promise<FormResult | null> {
  const form = document.forms[index];
  const button = form && sendButton(form);
  if (!form || !button) return null;
  // Things that appear on scrolling must not look like a reaction to the button.
  button.scrollIntoView({ block: 'center', behavior: 'instant' });
  fill(form);
  await wait(TYPED_MS);
  // A test against robots often keeps the button locked.
  if (!button.isConnected || !isVisible(button) || button.disabled || button.getAttribute('aria-disabled') === 'true') return null;
  if (!form.noValidate && !button.formNoValidate && !form.checkValidity()) return null;

  const reaction = await press(window, button, SEND_WAIT_MS);
  const [crash] = siteCrashes(reaction);
  if (crash) return { state: 'crashes', crash };
  if (!reaction.reacted) return { state: 'does nothing' };
  return { state: reaction.sent === 'by browser' && !reaction.didMore && goesNowhere(form, button) ? 'nowhere' : 'works' };
}
