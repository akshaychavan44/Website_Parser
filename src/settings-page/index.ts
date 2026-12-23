import { AI_KEY, CHECK_KEY, PROBLEMS, type AiRequest, type KeyReply } from '../ai/messages';

function find<T extends Element>(selector: string, kind: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof kind)) throw new Error(`Missing ${selector}`);
  return element;
}

const state = find('#state', HTMLElement);
const form = find('#form', HTMLFormElement);
const input = find('#key', HTMLInputElement);
const save = find('.main', HTMLButtonElement);
const remove = find('#remove', HTMLButtonElement);

async function showState(): Promise<void> {
  const hasKey = Boolean((await chrome.storage.local.get(AI_KEY))[AI_KEY]);
  // The saved key is never shown again.
  state.textContent = hasKey ? 'A key is saved. AI help is on.' : 'No key yet. AI help is off.';
  remove.hidden = !hasKey;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const key = input.value.trim();
  if (!key) return;
  save.disabled = true;
  state.textContent = 'Checking the key…';
  try {
    const { problem } = await chrome.runtime.sendMessage<AiRequest, KeyReply>({ type: CHECK_KEY, key });
    if (problem) {
      state.textContent = problem === 'bad-key' ? 'This key was not accepted, so it was not saved. Copy it again and retry.' : `Not saved. ${PROBLEMS[problem]}`;
      return;
    }
    await chrome.storage.local.set({ [AI_KEY]: key });
    input.value = '';
    await showState();
  } catch (error) {
    console.error('WebAudit AI could not check the key', error);
    state.textContent = 'The key could not be checked. Reload this page and try again.';
  } finally {
    save.disabled = false;
  }
});

remove.addEventListener('click', async () => {
  await chrome.storage.local.remove(AI_KEY);
  await showState();
});

void showState();
