import { expect, type Page } from '@playwright/test';
import { panel, problems, row, test, type Extension } from './fixtures';

const DONE = { timeout: 50_000 };

async function scan(extension: Extension, page: Page, address: string): Promise<void> {
  await page.goto(address);
  await extension.clickRealIcon(page);
  await expect(panel(page).locator('.row')).toHaveCount(8, DONE);
}

const SECURE_PAGE = `<!doctype html><html lang="en"><head><title>Lace shop</title><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="http://lace.example/shop.css"><script src="http://lace.example/shop.js"></script></head>
<body><h1>Lace shop</h1><p>Fresh lace arrives weekly.</p>
<form action="http://lace.example/send" method="get"><label>Name <input name="who"></label><button>Go</button></form></body></html>`;

/** Answers for a secure website that does not exist, and notes every address that was asked for. */
async function openSecure(extension: Extension, policy: string | null): Promise<{ page: Page; asked: string[] }> {
  const page = await extension.context.newPage();
  const asked: string[] = [];
  await page.route(/^https?:\/\/lace\.example\//, async (route) => {
    const url = new URL(route.request().url());
    asked.push(url.href);
    if (url.pathname === '/shop.css') return route.fulfill({ contentType: 'text/css', body: 'h1 { color: rgb(1, 2, 3); }' });
    if (url.pathname === '/shop.js') return route.fulfill({ contentType: 'text/javascript', body: 'document.documentElement.dataset.ran = "yes";' });
    return route.fulfill({ contentType: 'text/html', body: SECURE_PAGE, ...(policy ? { headers: { 'content-type': 'text/html', 'content-security-policy': policy } } : {}) });
  });
  await scan(extension, page, 'https://lace.example/');
  return { page, asked };
}

test('stays quiet when the browser repairs unsafe addresses by itself', async ({ extension }) => {
  const { page, asked } = await openSecure(extension, 'upgrade-insecure-requests');
  // Proof that nothing is wrong for visitors: both files work, and the form is sent safely.
  await expect(page.locator('h1')).toHaveCSS('color', 'rgb(1, 2, 3)');
  await expect(page.locator('html')).toHaveAttribute('data-ran', 'yes');
  await expect(problems(page, 'security')).toHaveCount(0);
  await expect(row(page, 'security').locator('.score')).toHaveText('100');
  await page.getByRole('button', { name: 'Go' }).click();
  await expect(page).toHaveURL('https://lace.example/send?who=');
  expect(asked.filter((address) => address.startsWith('http:'))).toEqual([]);
});

test('reports files that the browser really blocks', async ({ extension }) => {
  const { page } = await openSecure(extension, null);
  await expect(page.locator('h1')).not.toHaveCSS('color', 'rgb(1, 2, 3)');
  await expect(page.locator('html')).not.toHaveAttribute('data-ran', 'yes');
  await expect(problems(page, 'security').locator('h3')).toHaveText(['A form sends answers without protection', 'The browser blocks parts of the page']);
  await expect(problems(page, 'security').last()).toContainText('found 2 times');
});

test('finds code and server errors on the page, and points at the exact line', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await scan(extension, page, `${site.url}/visible-code`);
  const code = problems(page, 'design').filter({ hasText: 'Computer code is showing on your page' });
  await expect(code.locator('.what')).toHaveText([
    'Error message "Warning: include(menu.php): failed in /home/shop/index.php …"', "Text \"import Script from 'next/script';\""]);
  await expect(code.getByRole('img', { name: 'Picture of the problem' })).toBeVisible();

  const show = code.locator('.show');
  await show.click();
  await expect(show).toHaveText('Show me on the page (2 of 2)');
  await show.click();
  // The line lies directly in the page, so the box must go around the words and not around everything.
  await expect(async () => {
    const line = await page.evaluate(() => {
      const range = document.createRange();
      range.selectNode([...document.body.childNodes].findLast((node) => node.textContent?.includes('next/script')) ?? document.body);
      const { y, width, height } = range.getBoundingClientRect();
      return { y, width, height };
    });
    const ring = await panel(page).locator('.ring').boundingBox();
    expect(ring?.height).toBeCloseTo(line.height + 12, 0);
    expect(ring?.width).toBeLessThan(line.width + 12);
    expect(ring?.y).toBeCloseTo(line.y - 6, 0);
    expect(line.y).toBeLessThan(860);
  }).toPass({ timeout: 3_500 });
});

test('finds large background pictures that do not load', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await scan(extension, page, `${site.url}/visible-code`);
  const missing = problems(page, 'links').filter({ hasText: 'Background pictures are missing' });
  await expect(missing.locator('li')).toHaveCount(1);
  await expect(missing.locator('li')).toContainText('/gone-background.png (error 422)');
});

test('hides a pop-up while it takes the picture, and puts it back', async ({ site, extension }) => {
  const page = await extension.context.newPage();
  await scan(extension, page, `${site.url}/popup`);
  const picture = problems(page, 'links').filter({ hasText: 'Some pictures are missing' }).getByRole('img', { name: 'Picture of the problem' });
  await expect(picture).toBeVisible();
  const count = () => picture.evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height) ?? { data: [] };
    let [red, blue] = [0, 0];
    for (let at = 0; at < data.length; at += 4) {
      const [r = 0, g = 0, b = 0] = [data[at], data[at + 1], data[at + 2]];
      if (r > 170 && g < 100 && b < 80) red += 1;
      if (b > r + 60) blue += 1;
    }
    return { red: red > 200, blue };
  });
  await expect.poll(count).toEqual({ red: true, blue: 0 });
  await expect(page.locator('.popup')).toHaveAttribute('style', 'opacity: 0.9;');
  await expect(page.locator('.popup')).toBeVisible();
});
