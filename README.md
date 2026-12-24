# WebAudit AI

A Chrome extension. Click its icon on any website and a box opens in the top-right corner with a
score out of 100 and one list of the problems to fix, the most serious first. It covers Links & Images, Buttons & Forms,
Page Errors, Mobile & Layout, Text & Design, Speed, Security and Accessibility.

Every problem is a card in simple words: a picture with a red box around it, what visitors see, and what to do. The technical
fix is in a closed part **For the developer**. Problems that cannot be photographed, such as old software, get a simple drawing.

**Problems** are only shown when they are proven, such as a broken link or a page too wide for a phone. Good practice that
visitors would not notice is kept apart at the bottom under **Scores and small suggestions**, and never changes the score.

- **Six screen sizes:** the page is opened as a small phone, phone, large phone, tablet, laptop and desktop,
  and checked for sideways scrolling, overlapping or cut-off items, squeezed text, stretched pictures and missing menus.
  The three phones use Chrome's own phone mode, the same one as in its developer tools, so websites show their real phone
  page. Click a phone size to see it live, scroll it and tap in it.
- **Buttons & Forms:** presses buttons, menu links and the phone menu in a hidden copy of the page, and finds ones that
  do nothing, crash or open a missing page. Contact and sign-up forms are filled with made-up answers in that copy, to see
  whether their button works. Nothing is ever sent. Login, payment, search and upload forms are only read.
- **Show me / Save picture:** points at a bug (at the screen size where it happens) and saves a picture of it. Pictures for the cards
  are taken by themselves after a scan, so keep the tab in front until the results appear.
- **Copy for Gemini:** copies a bug with a ready question, to paste into "Ask Gemini" in Chrome. Free, no key needed.
- **Explain with AI (optional, paid):** explains one bug in simple words and suggests the code to fix it. Needs your own Claude API key.
- **Make company report:** a page with the real bugs, pictures and fixes, ready to save as PDF, plus a short message to send.
- **My websites:** every scan is saved, with its score, bugs and what changed since the last one. Open old company reports, delete scans, or save a backup.
- **This page:** checked as soon as the box opens.
- **Whole website:** follows the site's own links, up to 25 pages. Chrome asks for permission first.

Checking runs in your browser. No server, no account, and results are not sent anywhere. Your name and contact
details for reports, and your saved scans, stay only in this browser. Scans in private windows are not saved.

**Copy for Gemini** only copies text. Nothing leaves your browser until you paste it somewhere.

The one exception is **Explain with AI**. It is off until you add a key, and it runs only when you press it on a bug. Then that
bug's description and a small, cleaned piece of the page's code go to Anthropic. "See what is shared with the AI" shows it first.

## Install

1. `npm install`, then `npm run build`
2. Open `chrome://extensions` and turn on **Developer mode** (top right)
3. Click **Load unpacked** and choose the `dist` folder

After changing the code, run `npm run build` and press the reload arrow on the extension's card.

## AI help

Right-click the extension's icon, choose **Options**, and paste a key from [platform.claude.com](https://platform.claude.com/).
The **Explain with AI** button then appears on bugs. The key is checked, then saved only in this browser. Each answer is charged to your own account, so set a monthly spending limit there.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Builds the extension into `dist/` |
| `npm test` | Tests scoring, page finding and report joining |
| `npm run test:e2e` | Tests the extension in a real browser (first time: `npx playwright install chromium`) |
| `npm run check` | Type check, all tests and build |

## How it works

- `src/scanner/` runs inside the page. One file per score; each problem takes points off 100.
- `src/scanner/use.ts` presses buttons in a hidden copy. `src/guard.ts` makes that safe: the browser blocks sending data,
  sending forms and leaving the page. If the guard cannot start, nothing is pressed.
- `src/scanner/fill-form.ts` fills in forms. It must run inside the locked copy: Chrome does not apply the lock to requests
  that the extension's separate code sets off.
- Some websites forbid being shown inside another page. `src/background.ts` lifts that rule only for the website inside itself,
  in the tab being checked, while the hidden copy loads.
- `src/phone-tab.ts` opens the page in a background tab in Chrome's phone mode (the `debugger` permission), and
  `src/phone-page.ts` measures it there. While it is open, Chrome shows a "started debugging this browser" bar.
- `src/scanner/use-words.ts` lists buttons that are never pressed, such as Buy, Delete and Log out.
- `src/panel/` draws the box, the screen-size view and takes pictures. `problems.ts` makes the cards, `drawings.ts` the drawings.
- Each problem has its words in three parts: `why` (what visitors see), `fix` (what to do) and `developer` (the technical fix).
- `src/report-page/` is the company report. `src/dashboard-page/` is My websites.
- `src/history/` saves scans in the extension's own database, compares them, and checks backup files before restoring.
- `src/ai/question.ts` decides what is sent to the AI and removes private details. `src/ai/ask.ts` sends it.
- `src/settings-page/` is where the AI key is added. Code running in websites cannot read it.
- `src/background.ts` opens the other pages one at a time in a muted background tab, then closes them.
- `src/scanner/visible-code.ts` finds computer code and server errors printed on the page, `backgrounds.ts` missing background pictures.
- `src/scanner/security.ts` holds the dates when official PHP safety updates end. Add new versions from [php.net](https://www.php.net/supported-versions.php) once a year.
- `src/urls.ts` lists addresses that are never opened, such as log out, delete and checkout.

## Limits

- Scores come from this project's own rules. 100 means "passed our checks", not "perfect" or "cannot be hacked".
- Phone mode acts like Chrome on an Android phone. Safari on an iPhone, and a phone's own fonts and address bar, can still look a little different.
- If Chrome refuses phone mode, for example because its bar was cancelled, phones are checked in a narrow window and the results say so.
- Tablet, laptop and desktop sizes, and trying the phone menu, use a hidden copy of the page. A few websites do not open there.
- The `debugger` permission is a strong one. Chrome warns about it when the extension is installed, and it only gets used on tabs the extension opens itself.
- Pictures can only be taken of the page you have open, not of other pages found by a whole website scan.
  Items hidden in a closed menu or slider get no picture, and the report page tells you how many are missing.
- A company report's own page works until Chrome is closed. Open it again from My websites, or save the PDF. Changes typed into it are not saved.
- Removing the extension deletes the saved scans, so save a backup first. Backups do not include pictures.
- The 50 newest scans of each website are kept, with their pictures.
- Scores from before December 2026 also counted small suggestions, so they are lower and are not compared with newer ones.
- A large pop-up that covers a problem is made invisible while its picture is taken or while it is shown to you, and then put back.
- PHP is only called old when the server names its version. Some hosting companies add safety fixes of their own, which cannot be seen from outside.
- Code errors happen while a page loads, so the page is opened once more in a background tab. Chrome asks for permission once per website.
- Up to 15 buttons and 8 menu links are tried per page. Buttons inside forms, and ones named in another alphabet, are skipped.
  A whole website scan tries the shared top and bottom of the pages only once.
- Forms are tried without sending, so whether a message really arrives cannot be seen. Forms with a robot test are often skipped.
- On pages with constant movement, such as a running slider, a button that does nothing may be missed.
- AI answers can be wrong, and are not added to the company report. Only bugs on the page you have open are sent with their code.
- Links to other websites are not checked, and pages nothing links to are not found.
- Chrome blocks extensions on its own pages and the Chrome Web Store.
