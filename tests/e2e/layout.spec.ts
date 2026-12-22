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

test('finds a box that slid over a paragraph and its link', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/covered`);
  await expect(bugs(page).locator('h3')).toHaveText(['Items sit on top of each other']);
  await expect(bugs(page).locator('.what')).toHaveText([/We are looking for smart people/]);
  await expect(bugs(page)).toContainText('Partly hidden behind the box "Director of sewing"');
  await expect(bugs(page)).toContainText('The link "jobs@lace.example" cannot be pressed');
  await expect(bugs(page).locator('.on')).toHaveText('Goes wrong on small phone, phone, large phone');
});

test('waits for the loading screen of a website before checking', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/loading`);
  await expect(bugs(page).locator('h3')).toHaveText(['Items sit on top of each other']);
  await expect(bugs(page).locator('.on')).toHaveText('Goes wrong on small phone, phone, large phone');
});

test('notices a link that can be seen but not pressed', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/covered-link`);
  await expect(bugs(page)).toContainText('Partly hidden behind the box "Director of sewing"');
  await expect(bugs(page)).toContainText('The link "jobs@lace.example" cannot be pressed');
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

test('waits for a slider, so the picture never shows an empty spot', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/slider`, true);
  await row(page, 'links').getByRole('button').first().click();
  const broken = row(page, 'links').locator('.issue', { hasText: 'Broken images' });
  await broken.getByText('Show where').click();
  // Keeps noting how far the item is from its place in the slider, until the picture is taken.
  await page.evaluate(() => {
    const host = document.querySelector('webaudit-panel');
    const note = () => {
      if (host?.hasAttribute('data-picture')) {
        const [item, slider] = ['#late', '.window'].map((name) => document.querySelector(name)?.getBoundingClientRect().left ?? NaN);
        document.documentElement.dataset.off = String(Math.round((item ?? NaN) - (slider ?? NaN)));
      }
      requestAnimationFrame(note);
    };
    note();
  });
  const save = broken.locator('.find').nth(1);
  // The slide can change during the short pause before a picture; then none is taken and it can be tried again.
  await expect(async () => {
    await save.click();
    await expect(save).toHaveText('Picture saved', { timeout: 14_000 });
  }).toPass({ timeout: 45_000 });
  await expect(page.locator('html')).toHaveAttribute('data-off', '0');
});

/** Slide 0 has the broken picture waiting on its right, slide 2 has it out of reach on its left. */
const stopSlider = (page: Page, slide: number) => page.evaluate((at) => {
  for (let id = 0; id < 1_000; id += 1) clearInterval(id);
  document.querySelector<HTMLElement>('.track')?.style.setProperty('transform', `translateX(${-300 * at}px)`);
}, slide);

test('puts a slider back after showing a hidden slide', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/slider`, true);
  await stopSlider(page, 0);
  await row(page, 'links').getByRole('button').first().click();
  const broken = row(page, 'links').locator('.issue', { hasText: 'Broken images' });
  await broken.getByText('Show where').click();
  await broken.getByRole('button', { name: 'Save picture' }).click();
  await expect(broken.getByRole('button', { name: 'Picture saved' })).toBeVisible({ timeout: 14_000 });
  expect(await page.locator('.window').evaluate((slider) => slider.scrollLeft)).toBe(0);
});

test('leaves out the picture of a hidden item and says so', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/slider`, true);
  await stopSlider(page, 2);
  const opened = extension.context.waitForEvent('page');
  await panel(page).getByRole('button', { name: 'Make company report' }).click();
  const report = await opened;
  const broken = report.locator('.bug', { hasText: 'Broken images' });
  await expect(broken).toBeVisible(DONE);
  await expect(broken.locator('img')).toHaveCount(0);
  await expect(report.locator('.missing')).toContainText('1 problem has no picture');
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
