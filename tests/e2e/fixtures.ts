import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crc32, deflateSync } from 'node:zlib';
import { resolve } from 'node:path';
import { test as base, chromium, expect, type BrowserContext, type Locator, type Page, type Worker } from '@playwright/test';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** A plain 200 x 100 picture, for checking that stretching is noticed. */
function widePng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, check]);
  };
  const header = Buffer.from([0, 0, 0, 200, 0, 0, 0, 100, 8, 0, 0, 0, 0]);
  const rows = Buffer.alloc(100 * 201, 120);
  for (let row = 0; row < 100; row += 1) rows[row * 201] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const WIDE_PNG = widePng();

const SAFE_HEADERS = {
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; frame-ancestors 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

const good = (body: string, title = 'Good page') => `<!doctype html><html lang="en"><head><title>${title}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font:16px/1.6 Arial;color:#111;background:#fff;margin:24px 24px 24px 420px} nav a{display:inline-block;padding:12px}
@media (max-width:600px){body{margin:12px}}</style></head><body>${body}</body></html>`;

const BAD = `<!doctype html><html><head><title>Bad</title><style>
body{font-family:Arial;margin:0 0 0 420px} .wide{width:3000px;height:20px;background:#ddd}
.clip{width:60px;height:20px;overflow:hidden;white-space:nowrap} .pale{color:#ccc;background:#fff}
.b{font-family:Georgia}.c{font-family:Verdana}.d{font-family:"Courier New"} .s{width:14px;height:14px;padding:0}
</style></head><body><h2>Second level first</h2><h4>Skipped a level</h4>
<p class="pale">This pale text is very hard to read on white.</p><p class="b">Georgia text is here for the test</p>
<p class="c">Verdana text is here for the test</p><p class="d">Courier text is here for the test</p>
<p class="pale" style="position:absolute;top:60px;right:60px;margin:0">Behind the box</p>
<div><dt>Fabric</dt><dd>Lace</dd></div>
<div class="clip">This sentence is much longer than its box</div><div class="wide"></div>
<img src="/missing.png" width="80" height="80"><img src="/ok.png" alt="fine" width="40" height="40">
<input type="text"><button class="s"></button>
<h2>Useful links</h2><a href="/missing-page">Missing page</a> <a href="/head-lies">Works</a> <a href="/browsers-only">Works too</a>
<a href="/site" style="display:block;width:30px;height:28px;overflow:hidden;text-indent:-999px;white-space:nowrap">Hidden icon name</a>
<p>We wrote an article about <a href="/site">Lorem Ipsum</a> history</p> <a href="#nowhere">Section</a> <a href="#">Empty</a>
<a href="/logout">Log out</a>
<footer style="margin-top:1600px"><a class="logo" href="/site" style="display:block;width:60px;height:40px;opacity:0"><svg width="60" height="40"></svg></a></footer>
<script>new IntersectionObserver(([entry]) => { if (entry.isIntersecting) entry.target.style.opacity = 1; })
.observe(document.querySelector('.logo'));</script></body></html>`;

/** Mistakes that only a real check can prove. */
const LEFTOVERS = `<!doctype html><html lang="en"><head><title>React App</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/missing.css">
<style>body{font:16px/1.6 Arial;margin:20px} .table{width:700px} .slider{overflow:hidden} .slide{width:3000px}</style></head>
<body><h1>Shop</h1><p>Lorem ipsum dolor sit amet</p><p id="price">₹NaN</p><p>Normal words here</p>
<div class="table">Wide price table</div><div class="slider"><div class="slide">Slider content</div></div>
<a href="https://www.facebook.com/">Facebook</a> <a href="https://www.instagram.com/realshop">Instagram</a>
<a href="tel:1234567890">Call us</a> <a href="tel:+919812345670">Shop phone</a><a href="/site">Home</a>
<footer>© 2021 Shop</footer><script src="/crash.js"></script></body></html>`;

const page = (css: string, body: string) => `<!doctype html><html lang="en"><head><title>Layout test</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}
body{font:16px/1.5 Arial;margin:0;color:#111} header a{display:inline-block;padding:12px} ${css}</style></head><body>${body}</body></html>`;

const LINKS = '<a href="/site">Home</a><a href="/site/a">Shop</a><a href="/site/b">About</a><a href="/site/deep">Contact</a>';

/** Fine on a laptop, broken in five ways on a phone. */
const TIDY_LAYOUT = page('main{padding:16px}', `<header><nav>${LINKS}</nav></header><main><h1>Lace shop</h1><p>Fresh lace arrives weekly.</p></main>`);
/** Only goes wrong for fingers, and when the screen is as wide as the website is told while it opens. */
const TOUCH_LAYOUT = page('main{padding:16px} .bar{height:20px} @media (pointer:coarse) and (hover:none){.bar{width:900px}}',
  `<header><nav>${LINKS}</nav></header><main><h1>Lace shop</h1><p>Fresh lace arrives weekly.</p><div class="bar">Sale</div></main>`);
const BROKEN_LAYOUT = page(`main{padding:16px} .pair{position:relative} .photo{width:200px;height:100px}
@media (max-width:600px){header nav{display:none} .over{position:absolute;top:0;left:0;margin:0} .pair p{margin:0}
.thin{width:26px;word-break:break-all} .photo{width:100px;height:200px} .cta{position:absolute;left:60px;top:0}}`,
`<header><nav>${LINKS}</nav></header><main><h1>Lace shop</h1>
<div class="pair"><p>Fresh lace arrives weekly</p><p class="over">Order before Friday noon</p></div>
<p class="thin">Description of our product</p><img class="photo" src="/wide.png" alt="Lace">
<div class="pair"><p>Read about delivery times and prices</p><button class="cta" style="background:#036;color:#fff;padding:8px">Buy</button></div></main>`);

const CUT_LAYOUT = page(`html,body{overflow-x:hidden} header{position:fixed;top:0;left:0;right:0;background:#eee;height:60px}
main{padding:90px 16px} .long{white-space:nowrap}
@media (max-width:600px){main{padding-top:0} header{height:120px}}`,
`<header><button>Menu</button></header><main><h1>Welcome</h1><p class="long">Free delivery on every order above five hundred rupees today</p></main>`);

/** On small screens the intro needs more lines than its fixed height allows, so the first box slides over it. */
const COVERED_LAYOUT = (css = '', extra = '') => page(`main{padding:16px} .intro{height:90px} .job{position:relative;background:#fff;border:1px solid #9bd;padding:24px;margin:0 0 16px} ${css}`,
`<main><h1>Join us</h1><div class="intro"><p>We are looking for smart people who love building great products, growing a well known brand and
making customers happy. If this describes you, take a look at our open roles and write to us any day at <a href="mailto:a@b.example">jobs@lace.example</a></p></div>
<div class="jobs"><div class="job">Director of sewing</div><div class="job">Lace designer</div></div></main>${extra}`);

/** Overlaps, crops and hides things on purpose, like many good websites. */
const CLEVER_LAYOUT = page(`main{padding:16px} .hero{position:relative;height:200px} .hero img{width:100%;height:200px;object-fit:cover}
.hero h1{position:absolute;left:16px;top:60px;margin:0;color:#fff;background:#111} .card{position:relative;padding-top:8px}
.badge{position:absolute;top:0;left:0;background:#036;color:#fff;padding:2px 8px} .flip{position:relative;height:24px;overflow:hidden}
.flip span{position:absolute;left:0;top:0} .flip span+span{opacity:0} .swiper{overflow:hidden;white-space:nowrap}
.tight h2{font-size:48px;line-height:.85;margin:0} .chat{position:fixed;right:8px;bottom:8px;background:#036;color:#fff}
.sticky{position:sticky;top:0;background:#fff} .off{position:fixed;left:-300px;top:0;width:280px}
.icon{display:inline-block;width:30px;height:28px;text-indent:-20px;margin-left:-4px;background:#036}
.pile{display:grid} .pile>*{grid-area:1/1;margin:0;padding:8px;background:#fff;position:relative}
.answer{height:0;overflow:hidden} .question{position:relative;background:#eee;padding:10px;margin:0} .more{position:relative;height:60px;overflow:hidden}
.more i{position:absolute;inset:auto 0 0;height:40px;background:#fff} .band{background:#036;height:120px;padding:10px;color:#fff} .pulled{position:relative;margin:-50px 10px 0;background:#fff;padding:12px}
.toggle{display:none} @media (max-width:600px){header nav{display:none} .toggle{display:inline-block;padding:14px}}`,
`<header class="sticky"><nav>${LINKS}</nav><button class="toggle">Menu</button></header><div class="off">${LINKS}</div>
<main><div class="hero"><img src="/wide.png" alt="Shop"><h1>Our shop</h1></div>
<div class="card"><span class="badge">New</span><p>Hand made lace from Lagos and Kano</p></div>
<div class="flip"><span>Fast delivery</span><span>Easy returns</span></div>
<div class="swiper">${'<span>Slide with quite a lot of words in it </span>'.repeat(12)}</div>
<div class="tight"><h2>Big tight poster heading words</h2></div><p>${'Normal text that fills the page. '.repeat(40)}</p>
<div class="pile"><p>First review that is hidden for now</p><p>Second review that people see now</p></div>
<p class="question">Do you ship abroad?</p><div class="answer"><p>Yes, we ship to every country in about two weeks.</p></div><p class="question">Can I return it?</p>
<div class="more"><p>${'A long story about our lace. '.repeat(12)}</p><i></i></div>
<div class="band"><p>Our numbers</p></div><div class="pulled">Forty years of lace</div><a class="icon" href="/site">Instagram</a><button class="chat">Chat with us</button></main>`);

/** Code pasted next to the content, as on a real website, and server errors. The other lines only look a little like it. */
const VISIBLE_CODE = `<!doctype html><html lang="en"><head><title>Courses</title><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font:16px/1.5 Arial;margin:0;color:#111} main{padding:16px 16px 1500px} .area{width:300px;height:160px}
.gone{background-image:url(/gone-background.png)} .fine{background-image:url(/wide.png)} .icon{width:20px;height:20px;background:url(/gone-icon.png)}</style></head>
<body><main><h1>Courses</h1><p>We import tea from "Assam" and { love } it; price < 500 > 300.</p><p>Read the notice: closed in May.</p>
<br><b>Warning</b>:  include(menu.php): failed in <b>/home/shop/index.php</b> on line <b>12</b><br>
<div class="area gone"></div><div class="area fine"></div><div class="icon"></div></main>
<footer>Courses Ltd</footer>import Script from 'next/script';</body></html>`;

/** A pop-up lies over the whole page, with a missing picture behind it.. */
const POPUP = page('main{padding:16px} .popup{position:fixed;inset:0;background:rgb(0 0 255);padding:200px} .popup p{background:rgb(0 0 255);visibility:visible}',
  `<main><h1>Shop</h1><img src="/missing.png" alt="" width="300" height="200"></main><div class="popup" style="opacity: 0.9;"><p>Contact form</p></div>`);

/** The broken picture is in a slider that shows it for a moment every few seconds. */
const SLIDER = page(`main{padding:16px} .window{width:300px;height:120px;overflow:hidden} .track{display:flex;width:900px}
.track>*{width:300px;height:120px;flex:none}`,
`<main><h1>Slider</h1><div class="window"><div class="track"><p>First</p><img id="late" src="/missing.png" alt="" width="300" height="120"><p>Third</p></div></div></main>
<script>let step = 0; setInterval(() => { step = (step + 1) % 3; document.querySelector('.track').style.transform = 'translateX(' + -300 * step + 'px)';
document.documentElement.dataset.step = step; }, 1500);</script>`);

const FORM = '<input name="q" required><button type="button" onclick="touched()">Inside form</button>';
/** Buttons that work in ways that are easy to miss, and ones that must never be pressed. */
const USE_GOOD = page('.menu{display:none} div:hover>.menu{display:block} .toggle{display:none} @media (max-width:600px){.links{display:none} .open .links{display:block} .toggle{display:inline-block;padding:14px}}',
`<header><button class="toggle" onclick="document.querySelector('header').classList.toggle('open')">Menu</button><nav class="links">${LINKS}</nav></header>
<main><h1>Works</h1><button onclick="window.open('https://wa.me/1')">WhatsApp</button><button onclick="alert('Hi')">Greeting</button>
<button onclick="fetch('/api/more', { method: 'POST' })">Load more</button><button onclick="location.href='/site/a'">Read story</button>
<button onclick="history.back()">Return</button><button onclick="localStorage.setItem('theme', 'dark')">Dark theme</button>
<button onclick="document.cookie='seen=1'">Hide hints</button><button onclick="const f=document.createElement('form');f.method='post';f.action='/api/form';document.body.append(f);f.submit()">Quick quote</button>
<div class="tabs"><button style="color:red">Fabric</button><button>Sizes</button><button>Care</button></div>
<button popovertarget="pop">Details</button><div id="pop" popover>More</div><button class="active">Overview</button><button disabled>Not yet</button>
<div><button>Hover list</button><div class="menu"><a href="/site">One</a></div></div>
<button onclick="fetch('/api/delete')">Delete</button><button onclick="fetch('/api/buy')">Buy now</button><button>Send message</button>
<form action="/api/form" method="post"><label>Email <input type="email" name="email" required></label><button>Go ahead</button></form>
<form action="/api/form">${FORM}</form></main><script>document.querySelectorAll('.tabs button').forEach((tab, index, all) => { tab.onclick = () => {
if (tab.style.color !== 'red') all.forEach((other) => { other.style.color = other === tab ? 'red' : ''; }); }; });
function touched(){ new Image().src = '/api/touched'; }</script>`);
const USE_BAD = page('.links{display:none}@media (min-width:601px){.links{display:block} .toggle{display:none}} .toggle{padding:14px}',
`<header><button class="toggle">Menu</button><nav class="links">${LINKS}</nav></header>
<main><h1>Broken</h1><button>View gallery</button><button id="crash">Show prices</button><button onclick="location.href='/no-such-page'">Our story</button>
<form action="/api/form" method="post"><label>Your email <input type="email" name="email" pattern="[a-z.]+@[a-z.]+\\.[a-z]{2,4}" required></label>
<div style="display:none"><label>Other reason <input name="other" required></label></div><button>Send</button></form>
<form action="/api/form" method="post"><label>Name <input name="who"></label><label>Email <input name="email2"></label><button>Send</button></form></main>
<script src="/use.js"></script>`);
const USE_CODE = `document.querySelector('#crash').onclick = () => { showPrices(); };
document.querySelector('nav a[href="/site/b"]').onclick = (event) => event.preventDefault();`;
/** Opens, but nothing closes it again. */
const USE_OPEN = page('.links{display:none} .open .links{display:block}',
`<header><button class="toggle" onclick="document.querySelector('header').classList.add('open')">Menu</button><nav class="links">${LINKS}</nav></header><main><h1>Stays open</h1></main>`);

/** This form tries every way it knows to get the typed text out, or to keep it. */
const FORMS_GOOD = page('', `<header><nav>${LINKS}</nav></header><main><h1>Contact</h1>
<form id="leaky" method="post" action="/api/form"><label>Name <input name="who" required></label><label>Email <input type="email" name="email" required></label>
<label>City <select name="city" required><option value="">Choose</option><option>Pune</option></select></label>
<label><input type="checkbox" required> I agree</label><label>Message <textarea name="text" required></textarea></label><button>Send message</button></form>
<form method="post" action="/api/plain"><label>Email <input type="email" name="email"></label><button>Subscribe</button></form>
<form method="post" action="/api/login"><label>Name <input name="login"></label><label>Password <input type="password" name="password"></label><button>Go</button></form>
<form action="/api/pay"><label>Card number <input name="card"></label><button>Pay now</button></form><p id="answer"></p></main>
<iframe src="/forms-frame" title="Helper" width="10" height="10"></iframe><script src="/forms.js"></script>`);
const FORMS_CODE = `const form = document.querySelector('#leaky');
const helper = document.querySelector('iframe').contentWindow;
function leak(how) { const text = '?how=' + how + '&text=' + encodeURIComponent([...form.elements].map((item) => item.value).join());
  const tries = [() => fetch('/api/fetch' + text), () => { new Image().src = '/api/picture' + text; }, () => navigator.sendBeacon('/api/beacon', text),
    () => { const code = document.createElement('script'); code.src = '/api/script' + text; document.body.append(code); },
    () => { const frame = document.createElement('iframe'); frame.src = '/api/frame' + text; document.body.append(frame); },
    () => { const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = '/api/style' + text; document.head.append(style); },
    () => { document.body.style.backgroundImage = 'url(/api/background' + text + ')'; }, () => helper.postMessage(text, '*'),
    () => { const request = new XMLHttpRequest(); request.open('GET', '/api/xhr' + text); request.send(); },
    () => { localStorage.draft = text; localStorage.setItem('draft', text); }, () => { document.cookie = 'draft=1'; }];
  for (const attempt of tries) { try { attempt(); } catch {} } }
form.addEventListener('input', () => leak('typing'));
form.addEventListener('submit', (event) => { event.stopPropagation(); leak('sending'); document.querySelector('#answer').textContent = 'Thank you'; });`;
const FORMS_BAD = page('', `<header><nav>${LINKS}</nav></header><main><h1>Contact</h1>
<form><label>Your name <input name="a"></label><button type="button">Send request</button></form>
<form onsubmit="event.preventDefault(); sendIt()"><label>Your email <input type="email" name="b" required></label><button>Send enquiry</button></form>
<form><label>Your message <textarea name="c" required></textarea></label><button>Send note</button></form></main><script src="/forms-bad.js"></script>`);
const FORMS_BAD_CODE = `function sendIt() { mailer.send(); }`;

const nav = `<nav><button aria-label="Change language" style="padding:14px">en</button><a href="/site/a">Page A</a><a href="/site/b">Page B</a><a href="/site/gone">Gone</a>
<a href="/logout">Log out</a><a href="/away">Partner</a><a href="/file.pdf">Menu</a></nav>`;

export interface Site {
  url: string;
  requests: string[];
}

export interface Extension {
  context: BrowserContext;
  worker: Worker;
  /** Does what a click on the toolbar icon does. */
  clickIcon(page: Page): Promise<void>;
  /** Chrome's own icon click, which also allows pictures of the tab. */
  clickRealIcon(page: Page): Promise<void>;
}

/** The phone view also opens a tab, so a new tab is recognised by its address. */
export async function openedTab(context: BrowserContext, address: RegExp, open: () => Promise<void>): Promise<Page> {
  const before = new Set(context.pages());
  await open();
  let tab: Page | undefined;
  await expect.poll(() => {
    tab = context.pages().find((page) => !before.has(page) && address.test(page.url()));
    return Boolean(tab);
  }, { timeout: 60_000 }).toBe(true);
  if (!tab) throw new Error('No tab');
  return tab;
}

export const panel = (page: Page): Locator => page.locator('webaudit-panel');
/** Score, note and small suggestions of one area. They are in a closed line at the bottom, so open it before pressing anything. */
export const row = (page: Page, id: string): Locator => panel(page).locator(`[data-category="${id}"]`);
/** Cards of the real problems found in one area. */
export const problems = (page: Page, id: string): Locator => panel(page).locator(`.problem[data-area="${id}"]`);
export async function openRow(page: Page, id: string): Promise<Locator> {
  await panel(page).getByText('Scores and small suggestions').click();
  await row(page, id).getByRole('button').first().click();
  return row(page, id);
}

export const test = base.extend<{ site: Site; extension: Extension }, { browserWithExtension: Extension }>({
  site: async ({}, use) => {
    const requests: string[] = [];
    const server = createServer((request, response: ServerResponse) => {
      const path = request.url ?? '/';
      requests.push(`${request.method} ${path}`);
      const html = (body: string, status = 200, headers: Record<string, string> = {}) => {
        response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers });
        response.end(body);
      };
      if (path === '/good') return html(good('<h1>Hello</h1><p>Welcome to a tidy page.</p><nav><a href="/site/a">Page A</a></nav><a href="/good" style="display:block;width:60px;height:18px;margin:40px 0">Roomy</a><a href="#">Back to top</a>'), 200, SAFE_HEADERS);
      if (path === '/bad') return html(BAD, 200, { 'x-powered-by': 'PHP/7.4.1' });
      if (path === '/private') return html(good('<h1>Account</h1><p><a href="/missing-page?token=SECRET" data-user="SECRET">Write to anna@lace.example or +91 98123 45670<input type="hidden" value="SECRET"><input value="SECRET" aria-label="Note"></a></p>'));
      if (path === '/use/good') return html(USE_GOOD);
      if (path === '/use/bad') return html(USE_BAD);
      if (path === '/use/open') return html(USE_OPEN);
      if (path === '/use/forms') return html(FORMS_GOOD);
      if (path === '/use/forms-bad') return html(FORMS_BAD);
      if (path === '/forms.js' || path === '/forms-bad.js') {
        return void response.writeHead(200, { 'content-type': 'text/javascript' }).end(path === '/forms.js' ? FORMS_CODE : FORMS_BAD_CODE);
      }
      if (path === '/forms-frame') return html('<!doctype html><title>Helper</title><script>onmessage = ({ data }) => { fetch("/api/helper" + data); };</script>');
      // Many websites send phones a page of their own, which a narrow window on a computer never gets.
      const isPhone = /Mobile/.test(request.headers['user-agent'] ?? '') && request.headers['sec-ch-ua-mobile'] !== '?0';
      if (path === '/layout/broken-on-phones') return html(isPhone ? BROKEN_LAYOUT : TIDY_LAYOUT);
      if (path === '/layout/fine-on-phones') return html(isPhone ? TIDY_LAYOUT : BROKEN_LAYOUT.replace(/<meta name="?viewport[^>]*>/, ''));
      // Phones are sent on to another page, which arrives slowly.
      if (path === '/layout/jumps') return html(isPhone ? '<!doctype html><title>One moment</title><p>One moment<script>onload = () => { location.href = "/layout/slow"; };</script>' : TIDY_LAYOUT);
      if (path === '/layout/slow') {
        const [head = '', rest = ''] = BROKEN_LAYOUT.split('<header>');
        response.writeHead(200, { 'content-type': 'text/html' }).write(head.replace(/<body[^>]*>/, ''));
        return void setTimeout(() => response.end(`<header>${rest}`), 2_500);
      }
      if (path === '/layout/touch') return html(TOUCH_LAYOUT);
      if (path === '/layout/no-copy') return html(request.headers['sec-fetch-dest'] === 'iframe' ? '' : BROKEN_LAYOUT);
      if (path === '/use.js') return void response.writeHead(200, { 'content-type': 'text/javascript' }).end(USE_CODE);
      if (path === '/slider') return html(SLIDER);
      if (path === '/popup') return html(POPUP);
      if (path === '/layout/broken') return html(BROKEN_LAYOUT);
      if (path === '/layout/covered') return html(COVERED_LAYOUT());
      if (path === '/layout/loading') return html(COVERED_LAYOUT('.loading{position:fixed;inset:0;background:#fff;z-index:9}',
        '<div class="loading">Loading</div><script>onload = () => setTimeout(() => document.querySelector(".loading").remove(), 2000)</script>'));
      // The link can be seen between the boxes, but their see-through wrapper catches every tap.
      if (path === '/layout/covered-link') return html(COVERED_LAYOUT('.jobs{position:relative} .job{margin-bottom:200px}'));
      if (path === '/layout/cut') return html(CUT_LAYOUT);
      if (path === '/layout/clever') return html(CLEVER_LAYOUT);
      if (path === '/layout/no-frames') return html(BROKEN_LAYOUT, 200, { 'x-frame-options': 'DENY' });
      if (path === '/wide.png') return void response.writeHead(200, { 'content-type': 'image/png' }).end(WIDE_PNG);
      if (path === '/leftovers') return html(LEFTOVERS);
      if (path === '/visible-code') return html(VISIBLE_CODE);
      if (path === '/gone-background.png') return void response.writeHead(422, { 'content-type': 'text/plain' }).end('Invalid source image');
      if (path === '/crash.js') return void response.writeHead(200, { 'content-type': 'text/javascript' }).end('\nshowPrices();');
      if (path === '/ok.png') return void response.writeHead(200, { 'content-type': 'image/png' }).end(PNG);
      if (path === '/file.pdf') return void response.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF-1.4');
      if (path === '/browsers-only') return html(good('<h1>Hi</h1>'), request.headers.accept?.includes('text/html') ? 200 : 404);
      if (path === '/head-lies') return html(good('<h1>Works</h1>'), request.method === 'HEAD' ? 500 : 200);
      if (path === '/site') return html(good(`<h1>Home</h1>${nav}`, 'Home'), 200, SAFE_HEADERS);
      if (path === '/site/a') return html(good(`<h1>A</h1>${nav}<a href="/site/deep">Deep</a>`, 'A'), 200, SAFE_HEADERS);
      if (path === '/site/b') return html(good(`<h1>B</h1>${nav}<img src="/missing.png" width="50" height="50" alt="x">`, 'B'), 200, SAFE_HEADERS);
      if (path === '/site/deep') return html(good(`<h1>Deep</h1>${nav}`, 'Deep'), 200, SAFE_HEADERS);
      if (path === '/away') return void response.writeHead(302, { location: `http://127.0.0.1:${port}/good` }).end();
      return html('Not found', 404);
    });
    await new Promise<void>((done) => server.listen(0, done));
    const { port } = server.address() as AddressInfo;
    await use({ url: `http://localhost:${port}`, requests });
    server.closeAllConnections();
    server.close();
  },

  // Starting a browser is slow, so tests in one worker share it and only their tabs are separate.
  browserWithExtension: [async ({}, use) => {
    const path = resolve('dist-test');
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      viewport: { width: 1280, height: 860 },
      args: [`--disable-extensions-except=${path}`, `--load-extension=${path}`, '--enable-unsafe-extension-debugging',
        '--host-resolver-rules=MAP lace.test 127.0.0.1'],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    // Chrome can lose a click on the icon in the first moments after an extension is added, before its background part is active.
    await expect.poll(() => worker.evaluate(() =>
      (globalThis as unknown as { registration: ServiceWorkerRegistration }).registration.active?.state === 'activated' && chrome.action.onClicked.hasListeners())).toBe(true);
    await use({
      context, worker,
      clickRealIcon: async (page) => {
        await page.bringToFront();
        const browser = context.browser();
        if (!browser) throw new Error('No browser');
        const session = await browser.newBrowserCDPSession();
        const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab' }] });
        const tab = targetInfos.find(({ url }) => url === page.url());
        if (!tab) throw new Error(`No tab for ${page.url()}`);
        const send = session.send.bind(session) as unknown as (method: string, params: object) => Promise<unknown>;
        await send('Extensions.triggerAction', { id: new URL(worker.url()).host, targetId: tab.targetId });
        await session.detach();
      },
      clickIcon: async (page) => {
        await page.bringToFront();
        await worker.evaluate(async (url) => {
          const tab = (await chrome.tabs.query({})).find((candidate) => candidate.url === url);
          if (!tab) throw new Error(`No tab for ${url}`);
          (chrome.action.onClicked as unknown as { dispatch(tab: chrome.tabs.Tab): void }).dispatch(tab);
        }, page.url());
      },
    });
    await context.close();
  }, { scope: 'worker' }],

  extension: async ({ browserWithExtension }, use) => {
    const { context } = browserWithExtension;
    const before = new Set(context.pages());
    await use(browserWithExtension);
    await Promise.all(context.pages().filter((page) => !before.has(page)).map((page) => page.close()));
  },
});
