import { pageName } from './page-name';
import { screenNames } from './screens';
import type { Place, Report, ReportIssue, Severity } from './types';

export interface CompanyBug {
  /** Same as the issue it came from; used to match its picture. */
  id: string;
  title: string;
  severity: Severity;
  why: string;
  fix: string;
  /** Missing in reports of older scans. */
  developer?: string;
  pages: { name: string; url: string; count: number; places: Place[] }[];
  picture?: string;
}

export interface CompanyReport {
  site: string;
  url: string;
  madeAt: string;
  pagesChecked: number;
  screensChecked: boolean;
  bugs: CompanyBug[];
}

export interface Contact {
  name: string;
  details: string;
}

const BUGS_IN_MESSAGE = 3;

/** Real bugs only, most serious first. Suggestions are not something to show a company. */
export function realBugs(report: Report): ReportIssue[] {
  const order = { high: 0, medium: 1, low: 2 } as const;
  return report.categories
    .flatMap(({ issues }) => issues)
    .filter(({ kind }) => kind === 'bug')
    .sort((a, b) => order[a.severity] - order[b.severity] || b.penalty - a.penalty);
}

export function buildCompanyReport(report: Report, pictures: ReadonlyMap<string, string>, madeAt: Date): CompanyReport {
  return {
    site: new URL(report.url).host.replace(/^www\./, ''),
    url: report.url,
    madeAt: madeAt.toISOString(),
    pagesChecked: report.pagesChecked,
    screensChecked: report.categories.some(({ screens }) => screens?.some(({ problems }) => problems !== null)),
    bugs: realBugs(report).map(({ id, title, severity, why, fix, developer, pages }) => {
      const picture = pictures.get(id);
      return {
        id, title, severity, why, fix, ...(developer ? { developer } : {}),
        pages: pages.map(({ url, count, places }) => ({ name: pageName(url), url, count, places })),
        ...(picture ? { picture } : {}),
      };
    }),
  };
}

function shortPlace({ pages }: CompanyBug): string {
  const [first] = pages;
  if (!first) return '';
  const screens = first.places[0]?.screens;
  const where = pages.length > 1 ? `on ${pages.length} pages` : `on the ${first.name.replace(/^Home/, 'home')}`;
  return screens ? `${where} (${screenNames(screens)})` : where;
}

/** A short, polite first message with the most serious problems. */
export function buildMessage(report: Pick<CompanyReport, 'site' | 'bugs'>, contact: Contact): string {
  const top = report.bugs.slice(0, BUGS_IN_MESSAGE);
  const more = report.bugs.length - top.length;
  const lines = [
    `Hello ${report.site} team,`, '',
    `I was looking at your website and noticed ${top.length === 1 ? 'a problem' : 'a few problems'} your visitors may run into:`, '',
    ...top.map((bug, index) => `${index + 1}. ${bug.title}, ${shortPlace(bug)}`), '',
    `I made a short report with ${more > 0 ? `these and ${more} more, ` : ''}where each one is and how to fix it. Would you like me to send it?`, '',
    'Thank you,', contact.name.trim() || '[Your name]',
  ];
  if (contact.details.trim()) lines.push(contact.details.trim());
  return lines.join('\n');
}
