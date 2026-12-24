import { issue, repeatedPenalty, scoreFromIssues } from '../score';
import type { CategoryResult, Issue } from '../types';
import { isVisible, textBlocks, type TextBlock } from './dom';
import { findTextLeftovers } from './leftovers';
import { placesOf } from './place';
import { findVisibleCode } from './visible-code';

const MAX_FONTS = 3;
const MAX_TEXT_SIZES = 10;
/** A font or size must cover this share of the text to count, so one odd word is ignored. */
const MIN_SHARE = 0.01;

function shares(blocks: TextBlock[], key: (block: TextBlock) => string): string[] {
  const totals = new Map<string, number>();
  let all = 0;
  for (const block of blocks) {
    totals.set(key(block), (totals.get(key(block)) ?? 0) + block.length);
    all += block.length;
  }
  return [...totals].filter(([, length]) => length / all >= MIN_SHARE)
    .sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

const firstFont = (style: CSSStyleDeclaration) =>
  (style.fontFamily.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '');

function checkHeadings(): Issue[] {
  const issues: Issue[] = [];
  const headings = [...document.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].filter(
    (heading) => isVisible(heading) && heading.textContent?.trim(),
  );
  const level = (heading: HTMLElement) => Number(heading.tagName[1]);
  // A heading kept only for screen readers, or a logo image inside it, still counts as a main heading.
  const mainHeadings = [...document.querySelectorAll('h1')].filter((heading) =>
    heading.checkVisibility({ visibilityProperty: true }));

  if (mainHeadings.length === 0) {
    issues.push(issue({
      id: 'no-main-heading', kind: 'tip', severity: 'medium', penalty: 12,
      title: 'No main heading',
      why: 'Visitors and search engines use it to understand what the page is about.',
      fix: 'Put the page topic in one <h1>.',
    }));
  } else if (mainHeadings.length > 1) {
    issues.push(issue({
      id: 'many-main-headings', kind: 'tip', severity: 'low', penalty: 5, count: mainHeadings.length,
      title: 'More than one main heading',
      why: 'It is unclear which one is the real topic of the page.',
      fix: 'Keep one <h1> and change the others to <h2>.',
      places: placesOf(mainHeadings),
    }));
  }

  const skipped = headings.filter((heading, index) => {
    const previous = headings[index - 1];
    return previous !== undefined && level(heading) > level(previous) + 1;
  });
  if (skipped.length > 0) {
    issues.push(issue({
      id: 'heading-order', kind: 'tip', severity: 'low', penalty: repeatedPenalty(5, skipped.length, 12), count: skipped.length,
      title: 'Heading levels are skipped',
      why: 'Jumping from, say, <h2> to <h4> makes the page structure confusing.',
      fix: 'Go down one level at a time, and use CSS to change the size.',
      places: placesOf(skipped),
    }));
  }

  const largest = new Map<number, number>();
  for (const heading of headings) {
    const fontSize = parseFloat(getComputedStyle(heading).fontSize);
    largest.set(level(heading), Math.max(largest.get(level(heading)) ?? 0, fontSize));
  }
  const main = largest.get(1);
  const bigger = [...largest].filter(([headingLevel, fontSize]) => main && headingLevel > 1 && fontSize > main * 1.1);
  if (main && bigger.length > 0) {
    issues.push(issue({
      id: 'heading-size', kind: 'tip', severity: 'low', penalty: 6, count: bigger.length,
      title: 'Smaller headings look bigger than the main one',
      why: 'Visitors look at the biggest text first, so the page order feels wrong.',
      fix: 'Make the <h1> the largest heading on the page.',
      places: bigger.map(([headingLevel, fontSize]) =>
        `h${headingLevel} is ${Math.round(fontSize)}px, h1 is ${Math.round(main)}px`),
    }));
  }
  return issues;
}

/** Only plain, still text counts: sliders and animated text are often bigger than their box on purpose. */
function isCutOff({ element, style }: TextBlock): boolean {
  const hides = (value: string) => value === 'hidden' || value === 'clip';
  const box = element.getBoundingClientRect();
  // Tiny boxes are the usual way of hiding text for screen readers only.
  if (box.width < 8 || box.height < 8 || style.clipPath !== 'none' || element.childElementCount > 0) return false;
  // Icons often keep their name as text pushed out of sight.
  if (parseFloat(style.textIndent) < 0 || style.backgroundImage !== 'none') return false;
  if (style.animationName !== 'none' || element.closest('[aria-hidden="true"], marquee, [class*="marquee" i]')) return false;
  const cutSideways = hides(style.overflowX) && style.textOverflow !== 'ellipsis' &&
    element.scrollWidth > element.clientWidth * 1.1 + 4;
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
  // "Read more" boxes fade or shorten long text, so only a box too small for one line is certain.
  const cutBelow = hides(style.overflowY) && style.webkitLineClamp === 'none' && element.clientHeight < lineHeight * 0.7 &&
    element.scrollHeight >= lineHeight;
  return cutSideways || cutBelow;
}

export function scanDesign(): CategoryResult {
  const blocks = textBlocks();
  if (blocks.length === 0) {
    return { id: 'design', score: null, issues: [], note: 'No visible text was found on this page.' };
  }
  const issues = [...findTextLeftovers(blocks), ...findVisibleCode(), ...checkHeadings()];

  const prose = blocks.filter(({ element }) => !element.closest('code, pre, kbd, samp'));
  const fonts = shares(prose, ({ style }) => firstFont(style));
  if (fonts.length > MAX_FONTS) {
    issues.push(issue({
      id: 'many-fonts', kind: 'tip', severity: 'medium', penalty: Math.min(20, 8 + (fonts.length - MAX_FONTS - 1) * 4),
      title: `Uses ${fonts.length} different fonts`,
      why: 'Too many fonts make a site look untidy and slower to load.',
      fix: 'Keep one font for headings and one for normal text.',
      places: fonts,
    }));
  }

  const textSizes = shares(prose, ({ style }) => `${Math.round(parseFloat(style.fontSize))}px`);
  if (textSizes.length > MAX_TEXT_SIZES) {
    issues.push(issue({
      id: 'many-text-sizes', kind: 'tip', severity: 'low', penalty: 6,
      title: `Uses ${textSizes.length} different text sizes`,
      why: 'So many sizes make it hard to see what is important.',
      fix: 'Choose about six sizes and use them everywhere.',
      places: textSizes,
    }));
  }

  const tiny = blocks.filter(({ style, length }) => parseFloat(style.fontSize) < 12 && length > 3);
  const allText = blocks.reduce((sum, block) => sum + block.length, 0);
  const tinyShare = tiny.reduce((sum, block) => sum + block.length, 0) / allText;
  if (tinyShare > 0.05) {
    issues.push(issue({
      id: 'tiny-text', kind: 'tip', severity: tinyShare > 0.25 ? 'medium' : 'low', penalty: tinyShare > 0.25 ? 12 : 6,
      count: tiny.length,
      title: 'Text is very small',
      why: `About ${Math.round(tinyShare * 100)}% of the text is under 12px, which many people struggle to read.`,
      fix: 'Use at least 12px for small notes and 16px for normal text.',
      places: placesOf(tiny.map(({ element }) => element)),
    }));
  }

  const cutOff = blocks.filter(isCutOff);
  if (cutOff.length > 0) {
    issues.push(issue({
      id: 'cut-off-text', kind: 'bug', severity: 'medium', penalty: repeatedPenalty(8, cutOff.length, 24), count: cutOff.length,
      title: 'Some text is cut off',
      why: 'Part of the text is missing, so they cannot read all of it.',
      fix: 'Ask your developer to make this box bigger.',
      developer: 'The text is bigger than its box. Let the box grow with its text, or remove the fixed height or width.',
      places: placesOf(cutOff.map(({ element }) => element)),
    }));
  }

  const cramped = prose.filter(({ element, style, length }) => {
    const fontSize = parseFloat(style.fontSize);
    const lineHeight = parseFloat(style.lineHeight);
    return length > 120 && fontSize < 24 && lineHeight / fontSize < 1.2 &&
      element.getBoundingClientRect().height > lineHeight * 2.5;
  });
  if (cramped.length > 0) {
    issues.push(issue({
      id: 'tight-lines', kind: 'tip', severity: 'low', penalty: repeatedPenalty(4, cramped.length, 10), count: cramped.length,
      title: 'Lines of text are too close together',
      why: 'Tight paragraphs are tiring to read.',
      fix: 'Set line-height to about 1.5 for normal text.',
      places: placesOf(cramped.map(({ element }) => element)),
    }));
  }

  return { id: 'design', score: scoreFromIssues(issues), issues };
}
