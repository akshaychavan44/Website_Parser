import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { openedTab, panel, test, type Extension } from './fixtures';

const DONE = { timeout: 50_000 };
type Backup = { scans: { savedAt: number; report: { overall: number; categories: { id: string; issues: { id: string; title: string }[] }[] } }[] };

/** The browser is shared by tests, so each one starts without saved websites. */
test.beforeEach(async ({ extension }) => {
  await extension.worker.evaluate(() => new Promise<void>((done, failed) => {
    const request = indexedDB.deleteDatabase('webaudit');
    request.onsuccess = () => done();
    request.onerror = () => failed(request.error);
  }));
});

async function scan(extension: Extension, address: string): Promise<Page> {
  const page = await extension.context.newPage();
  await page.goto(address);
  await extension.clickRealIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);
  return page;
}

async function openDashboard(extension: Extension): Promise<Page> {
  const page = await extension.context.newPage();
  await page.goto(new URL('dashboard.html', extension.worker.url()).href);
  await expect(page.getByRole('heading', { name: 'My websites' })).toBeVisible();
  return page;
}

const host = (url: string) => new URL(url).host;

test('keeps every scan and shows its bugs again', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/private`);
  const opened = extension.context.waitForEvent('page');
  await panel(page).getByRole('button', { name: 'My websites' }).click();
  const dashboard = await opened;
  await dashboard.getByRole('link', { name: host(site.url) }).click();
  await expect(dashboard.getByRole('heading', { level: 1 })).toHaveText(host(site.url));

  const links = dashboard.locator('.problem[data-area="links"]');
  await expect(links).toContainText('Some links open an error page');
  await expect(links).toContainText('What to do');
  // The picture was saved together with the scan.
  await expect(links.getByRole('img', { name: 'Picture of the problem' })).toBeVisible();
  await expect(links.getByRole('button', { name: 'Show me' }), 'the website is not open here').toHaveCount(0);

  // A second scan appears by itself when coming back to the page.
  await page.bringToFront();
  await panel(page).getByRole('button', { name: 'Scan again' }).click();
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);
  await dashboard.bringToFront();
  await expect(async () => { // The scan is saved just after its results appear.
    await dashboard.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // Test browsers never hide a tab.
    await expect(dashboard.getByRole('navigation', { name: 'Scans' }).getByRole('link')).toHaveCount(2, { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await expect(dashboard.locator('.changes')).toContainText('The same kinds of problems as before.');
});

test('says what to do when the background part is out of date', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/good`);
  // An older background part does not know the message, so nobody answers it.
  const ignore = (isIgnored: boolean) => extension.worker.evaluate((ignored) => {
    const tabs = chrome.tabs as unknown as { create: unknown; realCreate?: unknown };
    tabs.realCreate ??= tabs.create;
    tabs.create = ignored ? () => Promise.reject(new Error('Out of date')) : tabs.realCreate;
  }, isIgnored);
  await ignore(true);
  await panel(page).getByRole('button', { name: 'My websites' }).click();
  await expect(panel(page).getByRole('alert')).toContainText('press the reload arrow');
  await ignore(false);
});

test('opens the company report again with its pictures', async ({ site, extension }) => {
  const page = await scan(extension, `${site.url}/layout/covered`);
  const original = await openedTab(extension.context, /report\.html/, () =>
    panel(page).getByRole('button', { name: 'Make company report' }).click());
  await expect(original.locator('.bug img').first()).toBeVisible(DONE);
  const pictures = await original.locator('.bug img').count();

  const dashboard = await openDashboard(extension);
  await dashboard.getByRole('link', { name: host(site.url) }).click();
  const second = extension.context.waitForEvent('page');
  await dashboard.getByRole('button', { name: 'Open company report' }).click();
  await expect((await second).locator('.bug img')).toHaveCount(pictures);
});

test('saves and restores a backup, compares scans, and deletes only after asking', async ({ site, extension }) => {
  await scan(extension, `${site.url}/private`);
  const dashboard = await openDashboard(extension);
  const saving = dashboard.waitForEvent('download');
  await dashboard.getByRole('button', { name: 'Save a backup' }).click();
  const text = await readFile(await (await saving).path(), 'utf8');

  await dashboard.getByLabel('Backup file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"scans":[]}') });
  await expect(dashboard.getByRole('status')).toContainText('not a WebAudit AI backup');
  await dashboard.getByLabel('Backup file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(dashboard.getByRole('status')).toContainText('already here');

  // The same website a day earlier, with a lower score and a bug that is fixed by now.
  const backup = JSON.parse(text) as Backup;
  const [older] = backup.scans;
  if (!older) throw new Error('The backup is empty');
  older.savedAt -= 86_400_000;
  older.report.overall -= 10;
  const found = older.report.categories.find(({ id }) => id === 'links')?.issues.find(({ id }) => id === 'broken-links');
  if (!found) throw new Error('The bug is missing from the backup');
  Object.assign(found, { id: 'old-bug', title: 'Old fixed bug' });
  await dashboard.getByLabel('Backup file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(dashboard.getByRole('status')).toContainText('1 scan restored');
  await expect(dashboard.locator('.change')).toContainText('Up 10 since');

  await dashboard.getByRole('link', { name: host(site.url) }).click();
  await expect(dashboard.locator('.changes')).toContainText('New: Some links open an error page');
  await expect(dashboard.locator('.changes')).toContainText('No longer found: Old fixed bug');

  const scans = dashboard.getByRole('navigation', { name: 'Scans' }).getByRole('link');
  await dashboard.getByRole('button', { name: 'Delete this scan' }).click();
  await dashboard.getByRole('button', { name: 'Keep' }).click();
  await expect(scans).toHaveCount(2);
  await dashboard.getByRole('button', { name: 'Delete this scan' }).click();
  await dashboard.getByRole('button', { name: 'Delete scan', exact: true }).click();
  await expect(scans).toHaveCount(1);
  await dashboard.getByRole('button', { name: 'Delete website' }).click();
  await dashboard.getByRole('dialog').getByRole('button', { name: 'Delete website' }).click();
  await expect(dashboard.getByText('Nothing here yet')).toBeVisible();
});

test('keeps nothing from a private window', async ({ extension }) => {
  const answer = await extension.worker.evaluate(() => new Promise((respond) => {
    const report = { scope: 'page', url: 'https://secret.example/', overall: 90, categories: [], pagesChecked: 1, pagesSkipped: 0, stoppedEarly: false };
    (chrome.runtime.onMessage as unknown as { dispatch(...values: unknown[]): void })
      .dispatch({ type: 'save-scan', report }, { id: chrome.runtime.id, tab: { id: 1, incognito: true } }, respond);
  }));
  expect(answer).toEqual({ id: null });
  await expect((await openDashboard(extension)).getByText('Nothing here yet')).toBeVisible();
});
