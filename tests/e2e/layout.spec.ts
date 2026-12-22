import { expect, type Page } from '@playwright/test';
import { panel, row, test, type Extension } from './fixtures';

const DONE = { timeout: 40_000 };
const bugs = (page: Page) => row(page, 'mobile').locator('.details > .issue');

async function scan(extension: Extension, address: string, real = false): Promise<Page> {
  const page = await extension.context.newPage();
  await page.goto(address);
  await (real ? extension.clickRealIcon(page) : extension.clickIcon(page));
  await expect(panel(page).locator('.row')).toHaveCount(7, DONE);
  return page;
}

test('finds layout mistakes and names the screens they happen on', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/broken`);
  await row(page, 'mobile').getByRole('button').first().click();
  await expect(bugs(page).locator('h3')).toHaveText([
    'The menu disappears on phones', 'Items sit on top of each other',
    'Text is squeezed into a thin column', 'Pictures are stretched or squashed']);
  const overlap = bugs(page).nth(1);
  await expect(overlap).toContainText('Text "Order before Friday noon"');
  await expect(overlap).toContainText('Printed on top of "Fresh lace arrives weekly"');
  await expect(overlap).toContainText('Button "Buy"');
  await expect(overlap).toContainText('Covers part of "Read about delivery times and prices"');
  for (const place of await bugs(page).locator('.on').all()) {
    await expect(place).toHaveText('Goes wrong on small phone, phone, large phone');
  }
  const screens = row(page, 'mobile').locator('.screens button b');
  await expect(screens).toHaveText(['5 problems', '5 problems', '5 problems', 'Looks right', 'Looks right', 'Looks right']);
});

test('finds text cut off at the edge and a bar over the heading', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/cut`);
  await expect(bugs(page).locator('h3')).toHaveText(['Text runs off the edge of the screen', 'The top bar covers the main heading']);
});

test('leaves clever but correct designs alone', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/clever`);
  await expect(bugs(page).locator('h3')).toHaveText([]);
  await expect(row(page, 'mobile').locator('.screens .good')).toHaveCount(6);
});

test('says so when a website does not allow other screen sizes', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/no-frames`);
  await expect(row(page, 'mobile')).toContainText('Other screen sizes could not be opened');
  await expect(row(page, 'mobile').locator('.screens')).toHaveCount(0);
});

test('shows a phone bug at phone size and saves a picture of it', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/broken`, true);
  await row(page, 'mobile').getByRole('button').first().click();
  const overlap = bugs(page).nth(1);
  await overlap.getByText('Show where').click();
  await overlap.getByRole('button', { name: 'Show me' }).first().click();
  const preview = panel(page).locator('.preview');
  await expect(preview).toContainText('Small phone320 × 720');
  await expect(preview.locator('.device .ring')).toBeVisible();

  const download = page.waitForEvent('download');
  await overlap.getByRole('button', { name: 'Save picture' }).first().click();
  expect((await download).suggestedFilename()).toBe('localhost-items-sit-on-top-of-each-other.png');
  await expect(overlap.getByRole('button', { name: 'Picture saved' })).toBeVisible();

  await preview.getByRole('button', { name: 'Close this view' }).click();
  await expect(preview).toHaveCount(0);
  await row(page, 'mobile').locator('.screens').getByRole('button', { name: 'Tablet' }).click();
  await expect(preview).toContainText('Tablet768 × 1024');
});

test('makes a company report with pictures, contact details and a message', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/broken`, true);
  const opened = extension.context.waitForEvent('page');
  await panel(page).getByRole('button', { name: 'Make company report' }).click();
  const report = await opened;
  await expect(report.getByRole('heading', { level: 1 })).toContainText(/\d+ problems found on localhost/, DONE);
  const count = await report.locator('.bug').count();
  await expect(report.locator('.bug img').first()).toBeVisible();
  await expect(report.locator('#sheet')).not.toContainText('No protection against injected code');

  await report.getByLabel('Your name').fill('Asha Rao');
  await report.getByLabel('Your contact details').fill('asha@studio.example');
  await expect(report.locator('.from')).toHaveText('Prepared by Asha Rao\nasha@studio.example');
  const message = report.getByLabel('Message to the company');
  await expect(message).toHaveValue(/1\. The menu disappears on phones, on the Broken page \(small phone, phone, large phone\)/);
  await expect(message).toHaveValue(/Asha Rao\nasha@studio\.example$/);

  await report.getByRole('button', { name: 'Remove from report' }).first().click();
  await expect(report.locator('.bug')).toHaveCount(count - 1);
  await expect(message).not.toHaveValue(/The menu disappears/);
});
