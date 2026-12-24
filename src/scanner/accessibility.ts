import axe from 'axe-core';
import { issue, repeatedPenalty, scoreFromIssues } from '../score';
import { shortUrl } from './dom';
import { placeOf } from './place';
import { PLAIN_WORDS, RULE_TAGS } from './plain-words';
import { PANEL_TAG, type CategoryResult, type Issue, type Severity } from '../types';

const BASE_PENALTY = { critical: 14, serious: 10, moderate: 5, minor: 2 } as const;
const SEVERITY: Record<keyof typeof BASE_PENALTY, Severity> = {
  // Only what stops people completely is "Fix first", such as a form box nobody can identify.
  critical: 'high', serious: 'medium', moderate: 'medium', minor: 'low',
};

/** The exact fact behind the problem, for the rules where the element alone does not explain it. */
function detailFor(rule: string, node: axe.NodeResult): string | undefined {
  if (rule === 'label-content-name-mismatch') {
    const hidden = node.element?.getAttribute('aria-label');
    return hidden ? `Its hidden name is "${hidden}"` : undefined;
  }
  if (rule === 'link-name' && node.element instanceof HTMLAnchorElement) {
    return `Goes to ${shortUrl(node.element.href)}`;
  }
  if (rule === 'color-contrast') {
    const data = node.any[0]?.data as { contrastRatio?: number; expectedContrastRatio?: string } | undefined;
    return data?.contrastRatio
      ? `Contrast is ${data.contrastRatio} to 1, but it needs ${parseFloat(data.expectedContrastRatio ?? '4.5')} to 1`
      : undefined;
  }
  return undefined;
}

const ADVERT = /(?:^|[\s_-])(?:ads?|advert\w*|sponsor\w*|carbon\w*)(?:$|[\s_-])/i;

/** Below 3 to 1 text is hard to read for everyone. Half-faded items may still be appearing, so they are left out,
 * and so are adverts, which the website does not design. */
function isUnreadable(node: axe.NodeResult): boolean {
  const ratio = (node.any[0]?.data as { contrastRatio?: number } | undefined)?.contrastRatio;
  if (!ratio || ratio >= 3) return false;
  for (let element = node.element; element; element = element.parentElement ?? undefined) {
    if (Number(getComputedStyle(element).opacity) < 1) return false;
    if (ADVERT.test(`${element.id} ${element.getAttribute('class') ?? ''}`)) return false;
  }
  return true;
}

export async function scanAccessibility(): Promise<CategoryResult> {
  const results = await axe.run(
    { exclude: [[PANEL_TAG]] },
    {
      runOnly: { type: 'tag', values: RULE_TAGS },
      resultTypes: ['violations'],
      iframes: false,
      preload: false,
      elementRef: true,
      rules: { 'document-title': { enabled: false } }, // Reported as a bug under Text & Design.
    },
  );
  const issues: Issue[] = [];
  const pale = results.violations.find(({ id }) => id === 'color-contrast')?.nodes.filter(isUnreadable) ?? [];
  if (pale.length > 0) {
    issues.push(issue({
      id: 'unreadable-text', kind: 'bug', severity: 'medium', penalty: repeatedPenalty(14, pale.length, 30), count: pale.length,
      title: 'Some text is too pale to read',
      why: 'The text has almost the same colour as its background.',
      fix: 'Choose a darker text colour or a lighter background.',
      developer: 'Normal text needs a contrast of at least 4.5 to 1 with its background.',
      places: pale.slice(0, 8).map((node) =>
        node.element instanceof Element ? placeOf(node.element, detailFor('color-contrast', node)) : node.target.join(' ')),
    }));
  }
  for (const violation of results.violations) {
    const nodes = violation.nodes.filter((node) => !pale.includes(node));
    if (nodes.length === 0) continue;
    const impact = violation.impact ?? 'moderate';
    const plain = PLAIN_WORDS[violation.id];
    const count = nodes.length;
    issues.push(issue({
      id: `axe-${violation.id}`, kind: 'tip',
      title: plain?.title ?? violation.help,
      why: plain?.why ?? `${violation.description}.`,
      fix: plain?.fix ?? `See the guide: ${violation.helpUrl}`,
      severity: SEVERITY[impact],
      penalty: repeatedPenalty(BASE_PENALTY[impact], count, BASE_PENALTY[impact] * 2),
      count,
      places: nodes.slice(0, 8).map((node) =>
        node.element instanceof Element
          ? placeOf(node.element, detailFor(violation.id, node))
          : node.target.flat().join(' ')),
    }));
  }
  return {
    id: 'accessibility', score: scoreFromIssues(issues), issues,
    note: 'Accessibility means everyone can use the site, including people who cannot see the screen.',
  };
}
