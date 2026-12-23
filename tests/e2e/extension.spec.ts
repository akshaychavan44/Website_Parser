import { expect } from '@playwright/test';
import { panel, row, test } from './fixtures';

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
  await expect(panel(page)).toContainText('No real bugs found');
  // Chrome lets the tests open localhost, so the page was opened once more to look for errors.
  await expect(row(page, 'errors').locator('.score')).toHaveText('100');
  const box = await panel(page).boundingBox();
  const pageWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBe(pageWidth - 16);
  expect(box?.y).toBe(16);

  await row(page, 'links').getByRole('button').click();
  await expect(row(page, 'links')).toContainText('No real bugs found here');

  await extension.clickIcon(page);
  await expect(panel(page)).toHaveCount(0);
});

test('finds the problems on a bad page without following risky links', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/bad`);
  await extension.clickIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);

  const expected: Record<string, string[]> = {
    security: ['No protection against injected code', 'Browsers may guess file types', 'x-powered-by: PHP/7.4.1'],
    accessibility: ['Images have no description', 'Text is too pale to read easily', 'Behind the box', 'Form boxes have no label', 'Buttons have no name', 'Name and detail pairs are missing their list wrapper'],
    design: ['No main heading', 'Heading levels are skipped', 'Uses 4 different fonts', 'Text is cut off'],
    links: ['Broken links', 'Link "Missing page"', 'Below the heading "Useful links"', 'Goes to /missing-page (error 404)', 'Broken images', '/missing.png', 'Links to a section that is not there', 'Links that may go nowhere'],
    mobile: ['Not set up for phones', 'Page is too wide for the screen', 'Item with no text (div.wide)', 'too small to tap'],
  };
  for (const [id, texts] of Object.entries(expected)) {
    for (const text of texts) await expect(row(page, id), id).toContainText(text);
    const score = Number(await row(page, id).locator('.score').textContent());
    // Missing settings are only suggestions, so Security stays good.
    if (id === 'security') expect(score).toBe(80);
    else expect(score, id).toBeLessThan(80);
  }
  await expect(row(page, 'links')).not.toContainText('/head-lies');
  await expect(row(page, 'links')).not.toContainText('/browsers-only');
  await expect(row(page, 'design')).not.toContainText('Hidden icon name');
  await expect(row(page, 'design')).not.toContainText('Sample text');
  await expect(row(page, 'links')).not.toContainText('/ok.png');
  expect(site.requests.filter((request) => request.includes('logout'))).toEqual([]);
});

test('names the page and place, and highlights the item', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await page.goto(`${site.url}/site`);
  await extension.clickIcon(page);
  await panel(page).getByRole('button', { name: 'Scan whole website' }).click(DONE);
  await expect(panel(page)).toContainText('4 pages checked', DONE);

  const area = row(page, 'accessibility');
  await area.getByRole('button').first().click();
  await area.getByText('Extra suggestions').click();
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

  const area = row(page, 'accessibility');
  await area.getByRole('button').first().click();
  await area.getByText('Extra suggestions').click();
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

  const bugs = (id: string) => row(page, id).locator('.details > .issue');
  await expect(bugs('design').locator('h3')).toHaveText([
    'Sample text is still on the page', 'Broken values are shown to visitors',
    'Page still has a sample title', 'Copyright year is out of date']);
  await expect(bugs('links').locator('h3')).toHaveText([
    'Phone or email link is wrong', "Social links do not open the company's page"]);
  await expect(bugs('mobile').locator('h3')).toHaveText(['Page is too wide for the screen']);
  await expect(bugs('mobile').locator('.what')).toHaveText(['Text "Wide price table"']);
  await expect(bugs('mobile').locator('.on')).toHaveText(['Goes wrong on small phone, phone, large phone']);
  await expect(bugs('errors').filter({ hasText: 'Files the page needs do not load' })).toContainText('/missing.cssError 404');
  await expect(page.locator('webaudit-screens')).toHaveCount(0);

  await panel(page).getByRole('button', { name: 'Scan whole website' }).click();
  await expect(panel(page)).toContainText('pages checked', DONE);
  await expect(bugs('errors').filter({ hasText: 'The website code crashes' }))
    .toContainText('showPrices is not defined');
  await expect(row(page, 'errors')).toContainText('In /crash.js, line 2');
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
  await tidy.close();

  const page = await extension.context.newPage();
  await page.goto(`${site.url}/leftovers`);
  const tabsBefore = extension.context.pages().length;
  await extension.clickIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);
  await expect(row(page, 'errors')).not.toContainText('showPrices');
  await mayOpen(true);
  await row(page, 'errors').getByRole('button').first().click();
  await row(page, 'errors').getByRole('button', { name: 'Check page errors' }).click();
  await expect(row(page, 'errors')).toContainText('showPrices is not defined', DONE);
  await expect(row(page, 'errors').getByRole('button', { name: 'Check page errors' })).toHaveCount(0);
  expect(extension.context.pages().length).toBe(tabsBefore);
  expect(await extension.worker.evaluate(() => chrome.scripting.getRegisteredContentScripts())).toEqual([]);

  // With permission it happens by itself.
  await panel(page).getByRole('button', { name: 'Scan again' }).click();
  await expect(panel(page).locator('.busy')).toHaveCount(0, DONE);
  await expect(row(page, 'errors')).toContainText('showPrices is not defined');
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

  await expect(row(page, 'links')).toContainText('/site/gone (error 404)');
  await expect(row(page, 'links')).toContainText('on 4 pages');
  await expect(row(page, 'links')).toContainText('Broken images');
  await expect(row(page, 'links')).toContainText('on 1 page');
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
