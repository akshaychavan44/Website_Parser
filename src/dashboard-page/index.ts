import { buildCompanyReport } from '../company-report';
import { compareReports, groupByWebsite, isSameScoring, previousOf, readBackup, writeBackup, type ScanSummary, type Website } from '../history/scans';
import { allScans, deleteScans, listScans, readPictures, readReport, restoreScans } from '../history/store';
import { keepReport } from '../keep-report';
import { pageName } from '../page-name';
import { aiActions } from '../panel/ai-actions';
import { styles } from '../panel/styles';
import { h, problemCount, resultsView, VERDICTS } from '../panel/view';
import { rate } from '../score';

const page = document.querySelector<HTMLElement>('#page');
const ai = aiActions();
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const day = (time: number) => new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const dayAndTime = (time: number) => new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const kindOfScan = ({ scope, pagesChecked, url }: ScanSummary) => (scope === 'site' ? `Whole website, ${plural(pagesChecked, 'page')}` : pageName(url));
const address = (site: string, scan?: number) => `#${new URLSearchParams({ site, ...(scan ? { scan: String(scan) } : {}) })}`;

const message = h('p', { class: 'message', role: 'status' });

function button(text: string, look: string, onClick: () => Promise<void> | void): HTMLButtonElement {
  const element = h('button', { type: 'button', class: `button ${look}` }, text);
  element.addEventListener('click', async () => {
    element.disabled = true;
    try {
      await onClick();
    } catch (error) {
      console.error(`WebAudit AI could not finish "${text}"`, error);
      message.textContent = 'That did not work. Reload this page and try again.';
    } finally {
      element.disabled = false;
    }
  });
  return element;
}

function askFirst(title: string, text: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    const form = h('form', { method: 'dialog', class: 'buttons' },
      h('button', { class: 'button', value: 'no' }, 'Keep'), h('button', { class: 'button danger', value: 'yes' }, action));
    const dialog = h('dialog', { 'aria-labelledby': 'ask' }, h('h2', { id: 'ask' }, title), h('p', { class: 'muted' }, text), form);
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'yes');
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

function scoreView(score: number | null): HTMLElement {
  return h('span', { class: `number ${rate(score)}`, 'aria-label': score === null ? 'Not measured' : `${score} out of 100` }, score === null ? '–' : String(score));
}

function changeView({ latest, previous, scans }: Website): HTMLElement {
  if (!previous || latest.overall === null || previous.overall === null) return h('span', { class: 'change muted' }, scans === 1 ? 'First scan' : '');
  if (!isSameScoring(latest, previous)) return h('span', { class: 'change muted' }, 'New way of scoring');
  const change = latest.overall - previous.overall;
  if (change === 0) return h('span', { class: 'change muted' }, `Same as ${day(previous.savedAt)}`);
  return h('span', { class: `change ${change > 0 ? 'good' : 'poor'}` }, `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change)} since ${day(previous.savedAt)}`);
}

// ---- All websites ------------------------------------------------------------

async function saveBackup(): Promise<void> {
  const file = URL.createObjectURL(new Blob([writeBackup(await allScans())], { type: 'application/json' }));
  h('a', { href: file, download: `my-websites-${new Date().toISOString().slice(0, 10)}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(file), 60_000);
  message.textContent = 'Backup saved in your Downloads. Pictures are not part of it.';
}

function restoreButton(): HTMLElement[] {
  const chooser = h('input', { type: 'file', accept: '.json,application/json', hidden: '', 'aria-label': 'Backup file' });
  chooser.addEventListener('change', async () => {
    const [file] = chooser.files ?? [];
    if (!file) return;
    chooser.value = '';
    try {
      const scans = readBackup(await file.text());
      if (!scans) {
        message.textContent = 'This file is not a WebAudit AI backup, or it is damaged. Nothing was changed.';
        return;
      }
      const added = await restoreScans(scans);
      message.textContent = added === 0 ? 'Everything in this backup is already here.' : `${plural(added, 'scan')} restored.`;
      await draw();
    } catch (error) {
      console.error('WebAudit AI could not restore the backup', error);
      message.textContent = 'The backup could not be restored. Nothing was changed.';
    }
  });
  return [button('Restore a backup', '', () => chooser.click()), chooser];
}

function siteRow(website: Website): HTMLElement {
  const { site, latest, scans } = website;
  const facts = [problemCount(latest.bugs), kindOfScan(latest), day(latest.savedAt), scans > 1 && `${scans} scans`];
  return h('li', {}, h('a', { href: address(site) }, scoreView(latest.overall),
    h('span', {}, h('span', { class: 'site' }, site), h('br'), h('span', { class: 'muted' }, facts.filter(Boolean).join(' · '))),
    changeView(website)));
}

function listView(websites: Website[]): Node[] {
  return [
    h('header', { class: 'top' },
      h('div', {}, h('h1', {}, 'My websites'),
        h('p', {}, websites.length === 0 ? 'Every website you scan is saved here.' : `${plural(websites.length, 'website')}, saved only in this browser`)),
      h('div', { class: 'buttons' }, websites.length > 0 && button('Save a backup', '', saveBackup), ...restoreButton())),
    message,
    websites.length > 0
      ? h('ul', { class: 'card sites' }, ...websites.map(siteRow))
      : h('section', { class: 'card empty' }, h('h2', {}, 'Nothing here yet'),
        h('ol', {}, h('li', {}, 'Open any website.'), h('li', {}, 'Click the WebAudit AI icon at the top of Chrome.'), h('li', {}, 'Come back here to see its score and problems.'))),
  ];
}

// ---- One website ---------------------------------------------------------------

function changesView(added: string[], gone: string[], scan: ScanSummary, before: ScanSummary): HTMLElement {
  return h('div', { class: 'changes' }, h('b', {}, `Since ${dayAndTime(before.savedAt)}`),
    added.length > 0 && h('span', {}, h('b', { class: 'poor' }, 'New: '), added.join(', ')),
    gone.length > 0 && h('span', {}, h('b', { class: 'good' }, 'No longer found: '), gone.join(', ')),
    added.length + gone.length === 0 && h('span', {}, 'The same kinds of problems as before.'),
    !isSameScoring(scan, before) && h('span', { class: 'muted' },
      'WebAudit AI was updated in between. Some changes, and a different score, can come from that and not from the website.'));
}

async function resultView(scan: ScanSummary, scans: ScanSummary[]): Promise<HTMLElement> {
  const report = await readReport(scan.id);
  if (!report) return h('section', { class: 'card result' }, h('p', {}, 'The details of this scan are missing.'));
  const before = previousOf(scan, scans);
  const earlier = before && (await readReport(before.id));
  const changes = earlier && compareReports(report, earlier);

  const areas = h('div', { class: 'areas' });
  const sheet = new CSSStyleSheet();
  // The same look as the box on websites, but as a normal part of this page.
  sheet.replaceSync(`${styles} :host { position: static; width: auto; z-index: auto; color: var(--ink); font: 400 15px/1.5 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; }`);
  const root = areas.attachShadow({ mode: 'open' });
  root.adoptedStyleSheets = [sheet];
  const pictures = new Map(Object.entries(await readPictures(scan.id)));
  root.append(...resultsView(report, { ai }, pictures));

  return h('section', { class: 'card result', 'aria-label': 'Chosen scan' },
    h('div', { class: 'total' }, scoreView(scan.overall),
      h('div', {}, h('b', { class: rate(scan.overall) }, VERDICTS[rate(scan.overall)]), h('br'),
        problemCount(scan.bugs), h('br'),
        h('span', { class: 'muted' }, `${kindOfScan(scan)}, ${dayAndTime(scan.savedAt)}${report.stoppedEarly ? ' (stopped early)' : ''}`))),
    before && changes && changesView(changes.added, changes.gone, scan, before),
    areas,
    h('div', { class: 'buttons' },
      scan.bugs > 0 && button('Open company report', 'main', async () => {
        const images = new Map([...pictures].map(([id, { image }]) => [id, image]));
        await chrome.tabs.create({ url: await keepReport(buildCompanyReport(report, images, new Date(scan.savedAt))) });
      }),
      button('Delete this scan', '', async () => {
        if (!(await askFirst('Delete this scan?', `The scan from ${dayAndTime(scan.savedAt)} will be gone for good.`, 'Delete scan'))) return;
        await deleteScans([scan.id]);
        location.hash = scans.length > 1 ? address(scan.site) : '';
        await draw();
      })));
}

async function siteView(site: string, scans: ScanSummary[], chosen: ScanSummary): Promise<Node[]> {
  return [
    h('header', { class: 'top' },
      h('div', {}, h('a', { class: 'back', href: '#' }, '← My websites'), h('h1', {}, site)),
      h('div', { class: 'buttons' },
        h('a', { class: 'button', href: chosen.url, target: '_blank', rel: 'noopener' }, 'Open website'),
        button('Delete website', '', async () => {
          if (!(await askFirst(`Delete ${site}?`, `${plural(scans.length, 'saved scan')} will be gone for good. The website itself is not touched.`, 'Delete website'))) return;
          await deleteScans(scans.map(({ id }) => id));
          location.hash = '';
          await draw();
        }))),
    message,
    h('div', { class: 'columns' },
      h('nav', { class: 'card scans', 'aria-label': 'Scans' }, h('h2', {}, plural(scans.length, 'scan')),
        h('ul', {}, ...scans.map((scan) => h('li', {},
          h('a', { href: address(site, scan.id), ...(scan === chosen ? { 'aria-current': 'true' } : {}) },
            dayAndTime(scan.savedAt), h('b', { class: rate(scan.overall) }, scan.overall === null ? '–' : String(scan.overall)),
            h('span', { class: 'muted' }, `${kindOfScan(scan)} · ${plural(scan.bugs, 'problem')}`)))))),
      await resultView(chosen, scans)),
  ];
}

// ---- Drawing -------------------------------------------------------------------

let drawing = 0;
let shown = '';

async function draw(): Promise<void> {
  if (!page) return;
  drawing += 1;
  const turn = drawing;
  try {
    const place = new URLSearchParams(location.hash.slice(1));
    const all = await listScans();
    const site = place.get('site');
    const scans = all.filter((scan) => scan.site === site).sort((a, b) => b.savedAt - a.savedAt || b.id - a.id);
    const chosen = scans.find(({ id }) => String(id) === place.get('scan')) ?? scans[0];
    const content = site && chosen ? await siteView(site, scans, chosen) : listView(groupByWebsite(all));
    if (turn !== drawing) return; // A newer drawing has started.
    page.replaceChildren(...content);
    document.title = site && chosen ? `${site} · My websites` : 'My websites';
    shown = JSON.stringify([location.hash, all]);
  } catch (error) {
    console.error('WebAudit AI could not open the saved websites', error);
    page.replaceChildren(h('h1', {}, 'My websites'), h('p', { role: 'alert' }, 'Your saved websites could not be opened. Reload this page and try again.'));
  }
  page.removeAttribute('aria-busy');
}

addEventListener('hashchange', () => {
  message.textContent = '';
  void draw().then(() => scrollTo({ top: 0 }));
});
// Shows scans made in another tab, without closing what is open when nothing is new.
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && JSON.stringify([location.hash, await listScans()]) !== shown) await draw();
});
void draw();
