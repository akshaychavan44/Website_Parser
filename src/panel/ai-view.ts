import { PROBLEMS, type AiAnswer, type AiQuestion, type AiReply } from '../ai/messages';
import { chatText, questionText } from '../ai/question';
import { copyText } from './copy';
import { h } from './view';

export interface AiActions {
  /** Whether the user added a key for answers inside the box. */
  isOn(): Promise<boolean>;
  ask(question: AiQuestion): Promise<AiReply>;
  openSettings(): void;
}

function codeView(title: string, code: string): Node {
  return h('div', { class: 'code' }, h('b', {}, title), h('pre', {}, code));
}

function answerView({ explanation, steps, code, check }: AiAnswer): Node[] {
  const copy = h('button', { type: 'button', class: 'ai-button' }, 'Copy new code');
  copy.addEventListener('click', async () => {
    copy.textContent = (await copyText(code?.after ?? '', copy)) ? 'Copied' : 'Select the code to copy it';
  });
  return [
    h('p', {}, explanation),
    h('ol', {}, ...steps.map((step) => h('li', {}, step))),
    ...(code ? [...(code.before ? [codeView('Now', code.before)] : []), codeView('Change to', code.after), copy] : []),
    ...(check ? [h('p', { class: 'tip' }, h('b', {}, 'Check first: '), check)] : []),
    h('p', { class: 'note' }, 'Written by AI, which can be wrong. Try the change before relying on it.'),
  ];
}

/** `question` is made only when needed, as it reads the page. */
export function aiView(question: () => AiQuestion, actions: AiActions): HTMLElement {
  const result = h('div', { class: 'answer', 'aria-live': 'polite' });
  const copy = h('button', { type: 'button', class: 'ai-button' }, 'Copy for Gemini');
  const hint = h('p', { class: 'note', role: 'status' });
  copy.addEventListener('click', async () => {
    const copied = await copyText(chatText(question()), copy);
    hint.textContent = copied
      ? 'Copied. Now press "Ask Gemini" at the top of Chrome, paste with Ctrl+V and press Enter.'
      : 'Chrome did not allow copying here. Open the text below, select it and press Ctrl+C.';
    if (!copied) preview.open = true;
  });
  // Paid, so it only appears for people who added a key.
  const ask = h('button', { type: 'button', class: 'ai-button', hidden: '' }, 'Explain with AI');
  void actions.isOn().then((isOn) => { ask.hidden = !isOn; });
  const sent = h('pre');
  const preview = h('details', {}, h('summary', {}, 'See what is shared with the AI'), sent);
  preview.addEventListener('toggle', () => { if (preview.open) sent.textContent = questionText(question()); });
  ask.addEventListener('click', async (event) => {
    if (!event.isTrusted) return; // Each answer costs the user money.
    ask.disabled = true;
    ask.textContent = 'Thinking…';
    const reply = await actions.ask(question());
    ask.disabled = false;
    ask.textContent = 'Explain with AI';
    if ('answer' in reply) {
      result.replaceChildren(...answerView(reply.answer));
      ask.hidden = true;
      return;
    }
    const needsKey = reply.problem === 'no-key' || reply.problem === 'bad-key';
    const settings = h('button', { type: 'button', class: 'ai-button' }, 'Open AI settings');
    settings.addEventListener('click', () => actions.openSettings());
    result.replaceChildren(h('p', { class: 'tip', role: 'alert' }, PROBLEMS[reply.problem]), ...(needsKey ? [settings] : []));
  });
  return h('div', { class: 'ai' }, h('div', { class: 'finds' }, copy, ask), hint, preview, result);
}
