import type { OpenFrame } from '../frame';
import { issue, repeatedPenalty } from '../score';
import { screenById } from '../screens';
import { FILL_FORM, FORM_RESULT, type FormResult, type Issue, type Place } from '../types';
import { isVisible, shortUrl } from './dom';
import { sendButton, wordsOf } from './fill-form';
import { isTextField } from './forms';
import { placeOf } from './place';
import { nameOf, openSafeCopy, SHARED_PARTS, wait } from './press';
import { isSafeToFill } from './use-words';

const MAX_FORMS = 3;
const ANSWER_MS = 10_000;
export type TriedForm = FormResult & { place: Place };

function canBeTried(form: HTMLFormElement, withShared: boolean): boolean {
  const button = sendButton(form);
  const fields = [...form.elements];
  if (!button || !isVisible(form) || form.getAttribute('role') === 'search' || form.method === 'dialog') return false;
  if (!withShared && form.closest(SHARED_PARTS)) return false;
  if (!fields.some((item) => isTextField(item) && isVisible(item))) return false;
  if (fields.some((item) => item.matches('[type="password"], [type="file"], [type="search"], [autocomplete^="cc-"]'))) return false;
  // Words in another alphabet cannot be judged, so those forms are only read.
  if (/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(nameOf(button))) return false;
  // The next step of a longer form is not a send button.
  if (/\b(?:next|continue|step)\b/i.test(nameOf(button))) return false;
  return isSafeToFill([nameOf(button), wordsOf(button), wordsOf(form), form.getAttribute('action') ?? '', ...fields.map(wordsOf)].join(' '));
}

/** Lets the guard inside the copy do the typing. From then on nothing here may measure the copy; see `fill-form.ts`. */
async function tryForm({ view }: OpenFrame, index: number): Promise<TriedForm | null> {
  const button = sendButton(view.document.forms[index] as HTMLFormElement);
  if (!button) return null;
  const place = placeOf(button);
  const answer = new Promise<FormResult | null>((resolve) => {
    view.document.addEventListener(FORM_RESULT, (event) =>
      resolve(JSON.parse(String((event as CustomEvent).detail)) as FormResult | null), { once: true });
  });
  view.document.dispatchEvent(new CustomEvent(FILL_FORM, { detail: String(index) }));
  const result = await Promise.race([answer, wait(ANSWER_MS).then(() => null)]);
  return result && { ...result, place };
}

/** Fills forms with made-up answers and presses their button, in hidden copies that cannot send anything. */
export async function tryForms(parent: Node, withShared: boolean, deadline: number): Promise<TriedForm[]> {
  const indexes = [...document.forms].flatMap((form, index) => (canBeTried(form, withShared) ? [index] : [])).slice(0, MAX_FORMS);
  const screen = screenById('laptop');
  const results: TriedForm[] = [];
  for (const index of indexes) {
    const once = async () => {
      if (Date.now() > deadline) return null;
      const copy = await openSafeCopy(parent, screen, true);
      if (!copy) return null;
      try {
        const own = copy.view.document.forms[index];
        // The copy may have been built differently, so the form has to pass there too.
        return own && canBeTried(own, withShared) ? await tryForm(copy, index) : null;
      } finally {
        copy.frame.remove();
      }
    };
    const first = await once();
    if (!first) continue;
    // What looks wrong must go wrong twice.
    const last = first.state === 'works' ? first : await once();
    if (last && (last.state === first.state || last.state === 'works')) results.push(last);
  }
  return results;
}

export function formIssues(tried: TriedForm[]): Issue[] {
  const having = (state: TriedForm['state']) => tried.filter((form) => form.state === state);
  const issues: Issue[] = [];
  const crashed = having('crashes');
  if (crashed.length > 0) {
    issues.push(issue({
      id: 'form-crash', kind: 'bug', severity: 'high', penalty: repeatedPenalty(30, crashed.length, 50), count: crashed.length,
      title: 'A form breaks when it is sent',
      why: 'They fill in the form and press send, but their message probably never reaches you.',
      fix: 'Ask your developer to repair this form.',
      developer: 'An error happens when the filled-in form is sent. Press F12 and choose Console, then send the form. The red error shows which line to correct.',
      places: crashed.map(({ place, crash }) => ({ ...place, ...(crash ? { detail: `${crash.message} (${shortUrl(crash.file)}, line ${crash.line})` } : {}) })),
    }));
  }
  const dead = having('does nothing');
  if (dead.length > 0) {
    issues.push(issue({
      id: 'form-dead', kind: 'bug', severity: 'high', penalty: repeatedPenalty(30, dead.length, 50), count: dead.length,
      title: 'The send button of a form does nothing',
      why: 'They fill in the form and press the button, but nothing happens. They cannot contact you.',
      fix: 'Ask your developer to make this button send the form.',
      developer: 'Connect the button to the code or address that should receive the answers.',
      places: dead.map(({ place }) => place),
    }));
  }
  const lost = having('nowhere');
  if (lost.length > 0) {
    issues.push(issue({
      id: 'form-nowhere', kind: 'bug', severity: 'high', penalty: repeatedPenalty(30, lost.length, 50), count: lost.length,
      title: 'A form does not send its answers to anyone',
      why: 'They press send and the same page opens again. You never receive their message.',
      fix: 'Ask your developer to connect this form to your email.',
      developer: 'The form has no address and no code that receives the answers. Add an action address and method="post", or connect a form service.',
      places: lost.map(({ place }) => place),
    }));
  }
  return issues;
}
