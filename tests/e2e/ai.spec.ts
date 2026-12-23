import { expect, type Page } from '@playwright/test';
import { panel, row, test, type Extension } from './fixtures';

const DONE = { timeout: 50_000 };
const KEY = 'sk-ant-test-key';
const ANSWER = {
  explanation: 'This link opens a page that is gone.', steps: ['Find the right address', 'Change the link'],
  code: { before: '<a href="/gone">', after: '<a href="/contact"><b>new</b>' }, check: 'Check that /contact exists.',
};

interface Call { url: string; key: string | null; body: string }

/** Answers in place of the real AI, so tests cost nothing and send nothing. */
async function standIn(extension: Extension, status = 200): Promise<() => Promise<Call[]>> {
  await extension.worker.evaluate(({ answer, code }) => {
    const box = globalThis as unknown as { calls: object[]; realFetch?: typeof fetch };
    box.realFetch ??= globalThis.fetch;
    const real = box.realFetch;
    box.calls = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (new URL(url).host !== 'api.anthropic.com') return real(input, init);
      box.calls.push({ url, key: new Headers(init?.headers).get('authorization'), body: String(init?.body ?? '') });
      if (code !== 200) return Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: code });
      if (url.includes('/models/')) return Response.json({ id: 'claude-opus-5-6', type: 'model' });
      const usage = { input_tokens: 1, output_tokens: 1 };
      const events = [
        { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: JSON.stringify(answer) } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage },
        { type: 'message_stop' },
      ];
      return new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''),
        { headers: { 'content-type': 'text/event-stream' } });
    };
  }, { answer: ANSWER, code: status });
  return () => extension.worker.evaluate(() => (globalThis as unknown as { calls: Call[] }).calls);
}

const setKey = (extension: Extension, key: string | null) => extension.worker.evaluate(
  (value) => (value ? chrome.storage.local.set({ 'ai-key': value }) : chrome.storage.local.remove('ai-key')), key);

async function openBug(extension: Extension, address: string): Promise<Page> {
  const page = await extension.context.newPage();
  await page.goto(address);
  await extension.clickIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);
  await row(page, 'links').getByRole('button').first().click();
  return page;
}

test.afterEach(async ({ extension }) => setKey(extension, null));

test('explains a bug, and sends only a cleaned piece of it', async ({ site, extension }) => {
  const calls = await standIn(extension);
  await setKey(extension, KEY);
  const page = await openBug(extension, `${site.url}/private`);
  const bug = row(page, 'links').locator('.issue', { hasText: 'Broken links' });
  await bug.getByText('See what is shared').click();
  await expect(bug.locator('.ai pre').first()).toContainText('Problem: Broken links');
  const shown = await bug.locator('.ai pre').first().textContent();
  expect(await calls(), 'nothing is sent before the button is pressed').toEqual([]);

  await bug.getByRole('button', { name: 'Explain with AI' }).click();
  await expect(bug.locator('.answer')).toContainText(ANSWER.explanation);
  await expect(bug.locator('.answer ol li')).toHaveText(ANSWER.steps);
  // Shown as text, never run as part of the page.
  await expect(bug.locator('.answer pre').last()).toHaveText(ANSWER.code.after);
  await expect(bug.locator('.answer')).toContainText('can be wrong');

  const [call, ...others] = await calls();
  expect(others).toEqual([]);
  expect(call?.key).toBe(`Bearer ${KEY}`);
  const body = JSON.parse(call?.body ?? '{}') as { model: string; messages: { content: string }[] };
  expect(body.model).toBe('claude-opus-5-6');
  const sent = body.messages[0]?.content ?? '';
  expect(sent).toBe(`<bug>\n${shown}\n</bug>`);
  expect(sent).toContain('href="/missing-page"');
  expect(sent).not.toMatch(/anna|98123|SECRET|localhost/);
});

test('without a key it copies the bug for Gemini, and sends nothing', async ({ site, extension }) => {
  const calls = await standIn(extension);
  await setKey(extension, null);
  const page = await openBug(extension, `${site.url}/private`);
  const bug = row(page, 'links').locator('.issue', { hasText: 'Broken links' });
  await bug.getByRole('button', { name: 'Copy for Gemini' }).click();
  await expect(bug.getByRole('status')).toContainText('Copied. Now press "Ask Gemini"');
  await expect(bug.getByRole('button', { name: 'Explain with AI' })).toBeHidden();
  await extension.context.grantPermissions(['clipboard-read'], { origin: site.url });
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('I am not a programmer');
  expect(copied).toContain('href="/missing-page"');
  expect(copied).not.toMatch(/anna|98123|SECRET|localhost/);
  expect(await calls()).toEqual([]);
});

test('copies on websites without https too', async ({ site, extension }) => {
  const address = `${site.url.replace('localhost', 'lace.test')}/private`;
  const page = await extension.context.newPage();
  await page.goto(address);
  expect(await page.evaluate(() => 'clipboard' in navigator), 'Chrome hides its usual way of copying here').toBe(false);
  await extension.clickRealIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);
  await row(page, 'links').getByRole('button').first().click();
  const bug = row(page, 'links').locator('.issue', { hasText: 'Broken links' });
  await bug.getByRole('button', { name: 'Copy for Gemini' }).click();
  await expect(bug.getByRole('status')).toContainText('Copied.');
  await expect(panel(page).locator('.copy-helper')).toHaveCount(0);
  await page.getByLabel('Note').fill('');
  await page.getByLabel('Note').press('Control+V');
  await expect(page.getByLabel('Note')).toHaveValue(/I am not a programmer.*Problem: Broken links/);
});

test('a refused key leads to the settings', async ({ site, extension }) => {
  await standIn(extension, 401);
  await setKey(extension, KEY);
  const page = await openBug(extension, `${site.url}/private`);
  const bug = row(page, 'links').locator('.issue', { hasText: 'Broken links' });
  await bug.getByRole('button', { name: 'Explain with AI' }).click();
  await expect(bug.getByRole('alert')).toContainText('was not accepted');
  const opened = extension.context.waitForEvent('page');
  await bug.getByRole('button', { name: 'Open AI settings' }).click();
  await expect((await opened).locator('h1')).toHaveText('AI help');
});

test('saves a key only after checking it, and keeps it from websites', async ({ site, extension }) => {
  const address = await extension.worker.evaluate(() => chrome.runtime.getURL('settings.html'));
  const settings = await extension.context.newPage();
  await settings.goto(address);
  const saved = () => extension.worker.evaluate(async () => (await chrome.storage.local.get('ai-key'))['ai-key']);

  await standIn(extension, 401);
  await settings.getByLabel('Claude API key').fill('wrong');
  await settings.getByRole('button', { name: 'Check and save' }).click();
  await expect(settings.getByRole('status')).toContainText('not accepted');
  expect(await saved()).toBeUndefined();

  await standIn(extension);
  await settings.getByLabel('Claude API key').fill(KEY);
  await settings.getByRole('button', { name: 'Check and save' }).click();
  await expect(settings.getByRole('status')).toContainText('AI help is on');
  await expect(settings.getByLabel('Claude API key')).toHaveValue('');
  expect(await saved()).toBe(KEY);

  // Even the extension's own code cannot read it while it runs inside a website.
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/good`);
  const read = await extension.worker.evaluate(async (url) => {
    const tab = (await chrome.tabs.query({})).find((candidate) => candidate.url === url);
    const [outcome] = await chrome.scripting.executeScript({
      target: { tabId: tab?.id ?? 0 },
      func: () => chrome.storage.local.get('ai-key').then(() => 'readable', () => 'blocked'),
    });
    return outcome?.result;
  }, page.url());
  expect(read).toBe('blocked');

  await settings.getByRole('button', { name: 'Remove key' }).click();
  await expect(settings.getByRole('status')).toContainText('AI help is off');
  expect(await saved()).toBeUndefined();
});
