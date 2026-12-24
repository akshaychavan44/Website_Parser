export const styles = `
:host {
  all: initial;
  --paper: #faf9f6; --card: #ffffff; --ink: #1c1917; --muted: #67615a; --line: #e6e2da; --track: #e4dfd6;
  --good: #2f7d4f; --good-text: #24653f;
  --fair: #d08a16; --fair-text: #855400;
  --poor: #c8402b; --poor-text: #a93220;
  position: fixed; top: 16px; right: 16px; z-index: 2147483647;
  width: min(372px, calc(100vw - 32px));
  color-scheme: light;
}
/* Moves out of the way when the highlighted item is behind the box. */
:host([data-side="left"]) { right: auto; left: 16px; }
*, *::before, *::after { box-sizing: border-box; margin: 0; }
[hidden] { display: none !important; }
/* Above the phone view, which covers the page. */
.box { position: relative;
  display: flex; flex-direction: column; max-height: calc(100vh - 32px); overflow: hidden;
  background: var(--paper); color: var(--ink);
  border: 1px solid var(--line); border-radius: 18px;
  box-shadow: 0 1px 2px rgb(28 25 23 / .08), 0 18px 48px -12px rgb(28 25 23 / .32);
  font: 400 14px/1.45 "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif;
  animation: arrive .28s cubic-bezier(.2, .8, .3, 1);
}
@keyframes arrive { from { opacity: 0; transform: translateX(14px); } }
button { font: inherit; color: inherit; border: 0; background: none; cursor: pointer; }
button:focus-visible, summary:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.good { --bar: var(--good); --text: var(--good-text); }
.fair { --bar: var(--fair); --text: var(--fair-text); }
.poor { --bar: var(--poor); --text: var(--poor-text); }
.unknown { --bar: var(--track); --text: var(--muted); }

header { display: flex; align-items: center; gap: 12px; padding: 14px 12px 12px 18px; }
.site { flex: 1; min-width: 0; }
.name { font-size: 12px; color: var(--muted); }
.host { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.close { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; color: var(--muted); }
.close:hover { background: var(--line); color: var(--ink); }
.close svg { width: 16px; height: 16px; }

.body { overflow-y: auto; overscroll-behavior: contain; padding: 0 18px 4px; scrollbar-width: thin; }

.total { display: flex; align-items: flex-end; gap: 14px; padding: 4px 0 12px; }
.figure {
  font: 400 68px/.86 "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif;
  letter-spacing: -.05em; font-variant-numeric: tabular-nums;
}
.verdict { font-weight: 600; color: var(--text); }
.scope { font-size: 13px; color: var(--muted); }
.ruler {
  height: 14px; margin-bottom: 14px;
  background: linear-gradient(90deg, var(--bar) var(--score), var(--track) var(--score));
  -webkit-mask: repeating-linear-gradient(90deg, #000 0 2px, transparent 2px 2%);
  mask: repeating-linear-gradient(90deg, #000 0 2px, transparent 2px 2%);
}

.rows { background: var(--card); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
.row + .row { border-top: 1px solid var(--line); }
.row > button {
  display: grid; grid-template-columns: 1fr 56px 34px 14px; align-items: center; gap: 10px;
  width: 100%; min-height: 46px; padding: 8px 12px 8px 14px; text-align: left;
}
.row > button:hover { background: #f6f3ed; }
.row > button:focus-visible { outline-offset: -3px; border-radius: 12px; }
.bar { height: 5px; border-radius: 3px; background: var(--track); overflow: hidden; }
.bar i { display: block; height: 100%; width: var(--score); background: var(--bar); border-radius: 3px; }
.score { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--text); }
.chevron { width: 14px; height: 14px; color: var(--muted); transition: transform .18s; }
[aria-expanded="true"] .chevron { transform: rotate(180deg); }

/* One card for each problem. */
.problem { margin-bottom: 14px; padding: 14px 16px 12px; background: var(--card); border: 1px solid var(--line); border-radius: 14px; }
.problem h3 { margin-top: 2px; font-size: 18px; font-weight: 600; line-height: 1.3; letter-spacing: -.01em; text-wrap: balance; }
.problem h4 { margin-top: 12px; font-size: 12.5px; font-weight: 600; color: var(--muted); }
.problem p { font-size: 15px; }
.problem .facts { font-size: 12.5px; color: var(--muted); }
.look { margin-top: 12px; }
.shot, .drawing { display: block; width: 100%; border-radius: 10px; }
.shot { max-height: 340px; object-fit: contain; border: 1px solid var(--line); background: #f1ede4; }
.drawing { background: #f1ede4; }
.problem .where { margin-top: 6px; font-size: 12.5px; color: var(--muted); overflow-wrap: anywhere; }
.show { display: grid; place-items: center; width: 100%; min-height: 44px; margin-top: 14px; padding: 6px 14px; border: 1px solid #cfc9be; border-radius: 22px; font-size: 14px; font-weight: 600; text-align: center; text-decoration: none; color: var(--ink); }
.show:hover { background: var(--line); }
.show:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.problem .note { padding-top: 6px; font-size: 12.5px; }
.problem .note:empty { display: none; }
.developer { margin-top: 10px; }
.developer > summary { font-size: 13px; }
.problem .developer p { font-size: 13px; }
.sizes { margin: 4px 0 14px; }
.sizes h3 { font-size: 14px; font-weight: 600; }
.unchecked { margin-bottom: 14px; padding: 10px 12px; border-radius: 10px; background: #f1ede4; font-size: 13px; }
.unchecked b { font-weight: 600; }
.unchecked p + p { margin-top: 6px; }
.more { margin: 0 0 14px; }
.more > summary { padding: 8px 0; font-size: 13px; }
.more > .note { padding: 0 0 10px; }

.details { padding: 0 14px 12px; }
.issue { padding: 10px 0; border-top: 1px solid var(--line); }
.issue h3 { font-size: 14px; font-weight: 600; line-height: 1.35; }
.meta { font-size: 12px; color: var(--muted); margin: 1px 0 5px; }
.issue p { font-size: 13px; }
.fix { margin-top: 5px; }
.fix b { font-weight: 600; }
details { margin-top: 6px; font-size: 12px; }
summary { cursor: pointer; color: var(--muted); padding: 3px 0; border-radius: 4px; }
summary:hover { color: var(--ink); }
.tip { margin-top: 4px; padding: 8px 10px; border-radius: 8px; background: #f1ede4; }
.issue .tip { font-size: 12px; }
.page { padding-top: 10px; }
.page h4 { font-size: 13px; font-weight: 600; }
.issue .path { font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
a.path:hover, a.path:focus-visible { color: var(--ink); }
.page ul { list-style: none; padding: 0; }
.page li { margin-top: 6px; padding-left: 10px; border-left: 2px solid var(--line); color: var(--muted); overflow-wrap: anywhere; }
.what { color: var(--ink); font-weight: 600; }
.on { color: var(--poor-text); }
.finds { display: flex; flex-wrap: wrap; gap: 6px; }
.find, .ai-button { margin-top: 4px; min-height: 28px; padding: 2px 12px; border: 1px solid #cfc9be; border-radius: 14px; color: var(--ink); font-weight: 600; }
.find:hover, .ai-button:hover { background: var(--line); }
.ai ol { margin: 6px 0; padding-left: 20px; font-size: 13px; }
.ai li { margin-top: 3px; }
.ai button:disabled { color: var(--muted); cursor: default; }
.ai .note:empty { display: none; }
.copy-helper { position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; }
.answer { margin-top: 6px; }
.code { margin-top: 6px; font-size: 12px; }
.ai pre { margin-top: 3px; padding: 8px 10px; max-height: 220px; overflow: auto; border-radius: 8px; background: #f1ede4; color: var(--ink); font: 400 12px/1.45 Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
.screens { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding: 8px 0 0; }
.screen { display: grid; padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; text-align: left; font-size: 12px; }
.screens button:hover { background: #f6f3ed; }
.screens strong { font-weight: 600; }
.screens span { color: var(--muted); }
.screens b { font-weight: 600; color: var(--text); }

.preview { position: fixed; inset: 0; display: grid; place-items: center; background: rgb(28 25 23 / .72); }
.stage { overflow: hidden; border-radius: 14px; background: var(--paper); box-shadow: 0 24px 60px rgb(0 0 0 / .4); }
.title { display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 6px 0 16px; font: 400 14px/1.2 "Segoe UI", system-ui, sans-serif; color: var(--ink); }
.title strong { font-weight: 600; white-space: nowrap; }
.title span { flex: 1; color: var(--muted); white-space: nowrap; }
.slot { overflow: hidden; }
.device { position: relative; overflow: hidden; transform-origin: 0 0; background: #fff; }
.opening { position: absolute; inset: 0; display: grid; place-items: center; padding: 24px; text-align: center; font: 400 16px/1.4 "Segoe UI", system-ui, sans-serif; color: var(--muted); }
.live { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; user-select: none; cursor: pointer; }
/* While a picture is taken, only the page and the red box stay visible. */
:host([data-picture]) .box, :host([data-picture]) .title .close { visibility: hidden; }
.ring {
  position: fixed; pointer-events: none; border: 3px solid var(--poor); border-radius: 8px;
  box-shadow: 0 0 0 4px rgb(255 255 255 / .9), 0 0 0 100vmax rgb(28 25 23 / .38);
}
.bugs { margin-left: 8px; padding: 1px 8px; border-radius: 10px; background: #f8e4de; color: var(--poor-text); font-size: 11.5px; font-weight: 600; white-space: nowrap; }
.found { font-size: 17px; font-weight: 600; line-height: 1.3; }
.clear { padding: 10px 0 2px; border-top: 1px solid var(--line); font-size: 13px; }
.note { font-size: 12px; color: var(--muted); padding-top: 8px; }

.busy { padding: 8px 0 18px; }
.busy strong { display: block; font-size: 17px; font-weight: 600; }
.busy p { font-size: 13px; color: var(--muted); overflow-wrap: anywhere; min-height: 1.45em; }
.busy .ruler { margin: 14px 0 0; transition: none; }
.busy .waiting { --score: 100%; --bar: var(--ink); animation: pulse 1.2s ease-in-out infinite alternate; }
@keyframes pulse { from { opacity: .18; } to { opacity: .6; } }
.message { margin-bottom: 12px; padding: 10px 12px; border-radius: 10px; background: #f8e9e3; color: #7d2415; font-size: 13px; }

footer { display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 18px 16px; }
footer button { min-height: 40px; padding: 0 16px; border-radius: 20px; font-weight: 600; }
.main { flex: 1 0 auto; background: var(--ink); color: #fff; }
.main:hover { background: #3a3430; }
.grow { flex: 1 0 auto; }
.side { border: 1px solid #cfc9be; }
.side:hover { background: var(--line); }

@media (prefers-reduced-motion: reduce) {
  *, .box { animation: none !important; transition: none !important; }
}
`;
