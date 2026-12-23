import { expect, type Page } from '@playwright/test';
import { panel, row, test, type Extension } from './fixtures';

const DONE = { timeout: 50_000 };
const bugs = (page: Page) => row(page, 'use').locator('.details > .issue');

async function scan(extension: Extension, address: string, real = false): Promise<Page> {
  const page = await extension.context.newPage();
  await page.goto(address);
  await (real ? extension.clickRealIcon(page) : extension.clickIcon(page));
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);
  return page;
}

test('leaves working buttons alone, and never sends, saves or leaves', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/use/good`);
  await expect(bugs(page)).toHaveCount(0);
  await expect(row(page, 'use').locator('.score')).toHaveText('100');
  // 4 menu links, 12 buttons and the phone menu.
  await expect(row(page, 'use')).toContainText('Buttons and menu links tried: 17');
  expect(site.requests.filter((request) => request.includes('/api/') || request.startsWith('POST'))).toEqual([]);
  expect(page.url()).toBe(`${site.url}/use/good`);
  expect(await page.evaluate(() => [localStorage.length, document.cookie])).toEqual([0, '']);
  await expect(page.locator('webaudit-use')).toHaveCount(0);
});

test('finds broken buttons, links, menu and forms', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/use/bad`);
  const issue = (title: string) => bugs(page).filter({ hasText: title });
  await expect(bugs(page).locator('h3')).toHaveText([
    'A form cannot be sent', 'The phone menu does not open', 'Pressing a button crashes the website code',
    'A button opens a page that does not exist', 'Menu links that do not open their page',
    'A form refuses some correct email addresses', 'Buttons that do nothing']);
  await expect(issue('Buttons that do nothing').locator('.what')).toHaveText(['Button "View gallery"']);
  await expect(issue('crashes the website code').locator('li')).toContainText('Button "Show prices"');
  await expect(issue('crashes the website code')).toContainText('showPrices is not defined (/use.js, line 1)');
  await expect(issue('opens a page that does not exist')).toContainText('Opens /no-such-page (error 404)');
  await expect(issue('Menu links that do not open').locator('.what')).toHaveText(['Link "About"']);
  await expect(issue('The phone menu does not open').locator('.on')).toHaveText('Goes wrong on phone');
  await expect(issue('A form cannot be sent')).toContainText('This box is hidden');
  await expect(issue('refuses some correct email')).toContainText('maria@lopez.photography');
  await expect(row(page, 'use').locator('.tips h3')).toHaveText(['Email box may accept a wrong address', 'Form may be sent empty']);
  expect(site.requests.filter((request) => request.includes('/api/') || request.startsWith('POST'))).toEqual([]);
});

test('notices a phone menu that never closes', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/use/open`);
  await expect(bugs(page).locator('h3')).toHaveText(['The phone menu does not close']);
});

test('works with only the permission Chrome gives for a click on the icon', async ({ site, extension }) => {
  // The test build may only open "localhost" by itself, so this address needs the real click.
  const page = await scan(extension, `${site.url.replace('localhost', '127.0.0.1')}/use/bad`, true);
  await expect(bugs(page)).toHaveCount(7);
});

test('fills in forms with made-up answers, and nothing gets out', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/use/forms`);
  await expect(bugs(page)).toHaveCount(0);
  // The login and payment forms are only read.
  await expect(row(page, 'use')).toContainText('tried there with made-up answers: 2');
  await page.waitForTimeout(500);
  expect(site.requests.filter((request) => request.includes('/api/') || request.startsWith('POST'))).toEqual([]);
  expect(await page.evaluate(() => [localStorage.length, document.cookie])).toEqual([0, '']);
  expect(await page.locator('#leaky input, #leaky textarea').evaluateAll((boxes) => boxes.map((box) => (box as HTMLInputElement).value))).toEqual(['', '', 'on', '']);
  // Proof that the form really tries: a visitor's own typing does get out.
  await page.getByLabel('Name').first().fill('x');
  await expect.poll(() => ['fetch', 'picture', 'beacon', 'script', 'frame', 'style', 'background', 'helper', 'xhr'].filter((way) =>
    !site.requests.some((request) => request.includes(`/api/${way}`)))).toEqual([]);
});

test('finds forms that crash, do nothing or lead nowhere', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/use/forms-bad`);
  const issue = (title: string) => bugs(page).filter({ hasText: title });
  await expect(issue('Sending a form crashes the website code').locator('li')).toContainText('mailer is not defined (/forms-bad.js, line 1)');
  await expect(issue('The send button of a form does nothing').locator('.what')).toHaveText(['Button "Send request"']);
  await expect(issue('A form does not send its answers to anyone').locator('.what')).toHaveText(['Button "Send note"']);
  await expect(bugs(page)).toHaveCount(3);
});

test('opens the hidden copy on a website that forbids it elsewhere, and restores its rule', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url.replace('localhost', '127.0.0.1')}/layout/no-frames`, true);
  await expect(row(page, 'use')).toContainText('in a hidden copy of the page');
  await expect(row(page, 'mobile').locator('.screens')).toContainText('problem');
  expect(await extension.worker.evaluate(() => chrome.declarativeNetRequest.getSessionRules())).toEqual([]);
});

test('presses nothing when no hidden copy can be made', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/no-copy`);
  await expect(row(page, 'use').locator('.score')).toHaveText('–');
  await expect(row(page, 'use')).toContainText('could not be tried safely');
});
