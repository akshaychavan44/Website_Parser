import { expect } from '@playwright/test';
import { openRow, panel, problems, row, test } from './fixtures';

const DONE = { timeout: 30_000 };

test('scores a tidy page highly and explains each area', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/good`);
  await extension.clickIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);

  for (const id of ['security', 'accessibility', 'design', 'links', 'mobile']) {
    await expect(row(page, id).locator('.score'), id).toHaveText('100');
  }
  // Loading time depends on how busy this computer is, so only the fixed facts are checked.
  await expect(row(page, 'speed').locator('.score')).toHaveText(/^\d+$/);
  await expect(row(page, 'speed')).not.toContainText(/too heavy|bigger than needed|JavaScript|too many files/);
  await expect(panel(page)).toContainText('No problems found');
  // Chrome lets the tests open localhost, so the page was opened once more to look for errors.
  await expect(row(page, 'errors').locator('.score')).toHaveText('100');
  const box = await panel(page).boundingBox();
  const pageWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBe(pageWidth - 16);
  expect(box?.y).toBe(16);

  await expect(panel(page).locator('.problem')).toHaveCount(0);
  await expect(await openRow(page, 'links')).toContainText('Nothing to improve here');

  await extension.clickIcon(page);
  await expect(panel(page)).toHaveCount(0);
});

test('finds the problems on a bad page without following risky links', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/bad`);
  await extension.clickIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);

  const expected: Record<string, string[]> = {
    security: ['No protection against injected code', 'Browsers may guess file types', 'Your website runs on old software', 'official safety updates in November 2022', 'x-powered-by: PHP/7.4.1'],
    accessibility: ['Images have no description', 'Some text is too pale to read', 'Behind the box', 'Form boxes have no label', 'Buttons have no name', 'Name and detail pairs are missing their list wrapper'],
    design: ['No main heading', 'Heading levels are skipped', 'Uses 4 different fonts', 'Some text is cut off'],
    links: ['Some links open an error page', 'Link "Missing page"', 'Below the heading "Useful links"', 'Goes to /missing-page (error 404)', 'Some pictures are missing', '/missing.png', 'Links to a section that is not there', 'Links that may go nowhere'],
    mobile: ['The page is not made for phones', 'The page is too wide for the screen', 'Item with no text (div.wide)', 'too small to tap'],
  };
  /** The problem cards and the small suggestions of one area. */
  const said = async (id: string) => (await panel(page).locator(`[data-area="${id}"], [data-category="${id}"]`).allTextContents()).join('\n');
  for (const [id, texts] of Object.entries(expected)) {
    const text = await said(id);
    for (const part of texts) expect(text, id).toContain(part);
    expect(Number(await row(page, id).locator('.score').textContent()), id).toBeLessThan(100);
  }
  // Only the old software costs points. The missing settings are small suggestions.
  await expect(row(page, 'security').locator('.score')).toHaveText('75');
  for (const text of ['/head-lies', '/browsers-only', '/ok.png']) expect(await said('links')).not.toContain(text);
  for (const text of ['Hidden icon name', 'Sample text']) expect(await said('design')).not.toContain(text);
  expect(site.requests.filter((request) => request.includes('logout'))).toEqual([]);
});

test('names the page and place, and highlights the item', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/site`);
  await extension.clickIcon(page);
  await panel(page).getByRole('button', { name: 'Scan whole website' }).click(DONE);
  await expect(panel(page)).toContainText('4 pages checked', DONE);

  const area = await openRow(page, 'accessibility');
  const found = area.locator('.issue', { hasText: 'Hidden name does not match' });
  await found.getByText('Show where').click();
  await expect(found).toContainText('Button "en" is on 4 pages');
  await expect(found.locator('.page h4')).toHaveText(['Site page', 'A page', 'B page', 'Deep page']);
  const first = found.locator('.page').first();
  await expect(first.locator('li')).toContainText('Button "en"In the top menuIts hidden name is "Change language"');
  await expect(found.locator('.page').nth(1).getByRole('link')).toHaveAttribute('href', `${site.url}/site/a`);

  await first.getByRole('button', { name: 'Show me' }).click();
  const ring = await panel(page).locator('.ring').boundingBox();
  const target = await page.locator('nav button').boundingBox();
  expect(Math.abs((ring?.x ?? 0) + 6 - (target?.x ?? 99))).toBeLessThan(5);
  await expect(panel(page).locator('.ring')).toHaveCount(0, { timeout: 8_000 });
});

test('calls a logo a logo, and shows it even when it fades in on scroll', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/bad`);
  await extension.clickIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);

  const area = await openRow(page, 'accessibility');
  const found = area.locator('.issue', { hasText: 'Logo, picture or icon links' });
  await found.getByText('Show where').click();
  await expect(found.locator('li')).toContainText('Logo linkIn the footer, at the bottom of the pageGoes to /site');
  await found.getByRole('button', { name: 'Show me' }).click();
  await expect(panel(page).locator('.ring')).toBeVisible();
  await expect(page.locator('footer .logo')).toBeInViewport();
  await expect(found.getByRole('button').first()).toHaveText('Show me');
});

test('finds forgotten samples, crashes and a page too wide for a phone', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/leftovers`);
  await extension.clickIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);

  const bugs = (id: string) => problems(page, id);
  await expect(bugs('design').locator('h3')).toHaveText([
    'Sample text is still on the page', 'Broken words are showing on the page', 'The browser tab shows a sample name']);
  await expect(row(page, 'design').locator('.issue h3').filter({ hasText: 'Copyright year' })).toHaveCount(1);
  await expect(bugs('links').locator('h3')).toHaveText(['The phone or email link is wrong', 'Social media icons do not open your page']);
  await expect(bugs('mobile').locator('h3')).toHaveText(['The page is too wide for the screen']);
  // One numbered list for the whole page, the most serious first.
  const count = await panel(page).locator('.problem').count();
  await expect(panel(page).locator('.found')).toHaveText(`${count} problems to fix`);
  await expect(panel(page).locator('.problem .facts').first()).toContainText(`Problem 1 of ${count}`);
  await expect(bugs('design').first()).toContainText('What visitors seeMeaningless "Lorem ipsum" words');
  await expect(bugs('mobile').locator('.what')).toHaveText(['Text "Wide price table"']);
  await expect(bugs('mobile').locator('.on')).toHaveText(['Goes wrong on small phone, phone, large phone']);
  await expect(bugs('errors').filter({ hasText: 'Parts of the page do not load' })).toContainText('/missing.cssError 404');
  await expect(page.locator('webaudit-screens')).toHaveCount(0);

  await panel(page).getByRole('button', { name: 'Scan whole website' }).click();
  await expect(panel(page)).toContainText('pages checked', DONE);
  await expect(bugs('errors').filter({ hasText: 'Something on the page crashes' }))
    .toContainText('showPrices is not defined');
  await expect(bugs('errors').filter({ hasText: 'showPrices' })).toContainText('In /crash.js, line 2');
  expect(await extension.worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).toEqual([]);
});

test('catches page errors by opening the page once more, after asking', async ({ site, extension }) => {
  const mayOpen = (isAllowed: boolean) => extension.worker.evaluate((allowed) => {
    const permissions = chrome.permissions as unknown as { contains: unknown; realContains?: unknown };
    permissions.realContains ??= permissions.contains;
    permissions.contains = allowed ? permissions.realContains : () => Promise.resolve(false);
  }, isAllowed);
  await mayOpen(false);
  // Errors from before the click cannot be seen, so a tidy page must not claim a pass.
  const tidy = await extension.context.newPage();
  await tidy.goto(`${site.url}/good`);
  await extension.clickIcon(tidy);
  await expect(panel(tidy).locator('.row')).toHaveCount(8, DONE);
  await expect(row(tidy, 'errors').locator('.score')).toHaveText('–');
  await expect(panel(tidy)).toContainText('Not fully checked: Page Errors.');
  await tidy.close();

  const page = await extension.context.newPage();
  await page.goto(`${site.url}/leftovers`);
  const tabsBefore = extension.context.pages().length;
  await extension.clickIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);
  const crash = problems(page, 'errors').filter({ hasText: 'showPrices is not defined' });
  await expect(crash).toHaveCount(0);
  await mayOpen(true);
  await panel(page).getByRole('button', { name: 'Check page errors' }).click();
  await expect(crash).toHaveCount(1, DONE);
  await expect(panel(page).getByRole('button', { name: 'Check page errors' })).toHaveCount(0);
  expect(extension.context.pages().length).toBe(tabsBefore);
  expect(await extension.worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).toEqual([]);

  // With permission it happens by itself.
  await panel(page).getByRole('button', { name: 'Scan again' }).click();
  await expect(panel(page).locator('.busy')).toHaveCount(0, DONE);
  await expect(crash).toHaveCount(1);
});

test('warns when the address shows an error page', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/nothing-here`);
  await extension.clickIcon(page);
  await expect(panel(page).getByRole('alert')).toContainText('error page (404)', DONE);
  await expect(panel(page).locator('.row')).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Score it anyway' }).click();
  await expect(panel(page).locator('.row')).toHaveCount(8);
});

test('scans the whole website and cleans up after itself', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/site`);
  const tabsBefore = extension.context.pages().length;
  await extension.clickIcon(page);
  await panel(page).getByRole('button', { name: 'Scan whole website' }).click(DONE);
  await expect(panel(page)).toContainText(/Checking page \d+ of \d+/, DONE);
  // Home, A, B and Deep. The partner link leads to another site, so it is skipped.
  await expect(panel(page)).toContainText('4 pages checked, 1 could not be opened', DONE);

  const links = problems(page, 'links').filter({ hasText: 'Some links open an error page' });
  await expect(links).toContainText('/site/gone (error 404)');
  await expect(links).toContainText('on 4 pages');
  const pictures = problems(page, 'links').filter({ hasText: 'Some pictures are missing' });
  await expect(pictures).toContainText('on 1 page');
  await expect(pictures.getByRole('link', { name: 'Open the page: B page' })).toHaveAttribute('href', `${site.url}/site/b`);
  expect(site.requests.filter((request) => request.includes('logout'))).toEqual([]);
  expect(site.requests).not.toContain('GET /file.pdf');
  expect(extension.context.pages().length).toBe(tabsBefore);
});

test('stopping early shows what was found, and closing cancels the scan', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/site`);
  await extension.clickIcon(page);
  await panel(page).getByRole('button', { name: 'Scan whole website' }).click(DONE);
  await panel(page).getByRole('button', { name: 'Stop and show results' }).click(DONE);
  await expect(panel(page)).toContainText('(stopped early)', DONE);

  await panel(page).getByRole('button', { name: 'Scan website again' }).click();
  await expect(panel(page)).toContainText(/Checking page \d+ of \d+/, DONE);
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(() => extension.context.pages().filter((tab) => tab.url().includes('/site/')).length, DONE).toBe(0);
});
