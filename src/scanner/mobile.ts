import { issue, repeatedPenalty, scoreFromIssues } from '../score';
import type { CategoryResult, Issue } from '../types';
import { isVisible } from './dom';
import { findLayoutProblems, isSetUpForPhones, type LayoutType } from './layout';
import { placesOf } from './place';
import { checkScreens } from './screen-check';

type LayoutBug = Pick<Issue, 'title' | 'why' | 'fix' | 'developer' | 'severity' | 'penalty'>;

const LAYOUT_BUGS: Record<LayoutType, LayoutBug> = {
  wide: {
    severity: 'high', penalty: 28,
    title: 'The page is too wide for the screen',
    why: 'They have to drag the page sideways, or everything looks tiny.',
    fix: 'Ask your developer to make the page fit this screen.',
    developer: 'Use max-width: 100% on the items below, and avoid fixed widths.',
  },
  'no-menu': {
    severity: 'high', penalty: 24,
    title: 'The menu disappears on phones',
    why: 'No menu and no menu button, so people on phones cannot reach your other pages.',
    fix: 'Ask your developer to add a menu button for phones.',
    developer: 'Add a menu button that opens the links on small screens.',
  },
  cut: {
    severity: 'high', penalty: 22,
    title: 'Text runs off the edge of the screen',
    why: 'Part of the text is cut off, and they cannot scroll to read it.',
    fix: 'Ask your developer to let the text continue on the next line.',
    developer: 'Let the text wrap (white-space: normal), or make it smaller on this screen size.',
  },
  overlap: {
    severity: 'high', penalty: 20,
    title: 'Things lie on top of each other',
    why: 'Text or buttons overlap, so they are hard to read or tap.',
    fix: 'Ask your developer to give them more room.',
    developer: 'Give them room on this screen size: remove fixed heights, negative margins and position: absolute, or stack them with flex-wrap.',
  },
  covered: {
    severity: 'medium', penalty: 14,
    title: 'The top bar covers the main heading',
    why: 'They cannot read the heading when the page opens.',
    fix: 'Ask your developer to move the heading below the bar.',
    developer: 'Add space at the top of the page (padding-top) as tall as the bar.',
  },
  squeezed: {
    severity: 'medium', penalty: 14,
    title: 'Text is squeezed into a thin column',
    why: 'Only a few letters fit on each line, so it is very hard to read.',
    fix: 'Ask your developer to make this column wider.',
    developer: 'Put the columns under each other on this screen size.',
  },
  stretched: {
    severity: 'medium', penalty: 10,
    title: 'Pictures are stretched or squashed',
    why: 'People and products look the wrong shape.',
    fix: 'Ask your developer to keep the real shape of these pictures.',
    developer: 'Use height: auto, or object-fit: cover, on the picture.',
  },
};
const LAYOUT_TYPES = Object.keys(LAYOUT_BUGS) as LayoutType[];

/** Smallest comfortable tap area, from WCAG 2.2 (target size, minimum). */
const MIN_TAP_SIZE = 24;

function isSmallTarget(element: Element): boolean {
  if (!isVisible(element)) return false;
  // Links inside a sentence are allowed to be as small as the text.
  if (getComputedStyle(element).display === 'inline') return false;
  const input = element instanceof HTMLInputElement ? element : null;
  if (input && ['checkbox', 'radio'].includes(input.type) && input.labels?.length) return false;
  const box = element.getBoundingClientRect();
  return box.width < MIN_TAP_SIZE || box.height < MIN_TAP_SIZE;
}

/**
 * WCAG allows small targets that have enough room around them: a 24px circle on the
 * middle of the target must not touch another target.
 */
function crowded(small: Element[], targets: Element[]): Element[] {
  const boxes = targets.filter(isVisible).map((element) => ({ element, box: element.getBoundingClientRect() }));
  return small.filter((element) => {
    const own = element.getBoundingClientRect();
    const x = own.left + own.width / 2;
    const y = own.top + own.height / 2;
    return boxes.some(({ element: other, box }) => {
      if (other === element || other.contains(element) || element.contains(other)) return false;
      const distanceX = Math.max(box.left - x, 0, x - box.right);
      const distanceY = Math.max(box.top - y, 0, y - box.bottom);
      return Math.hypot(distanceX, distanceY) < MIN_TAP_SIZE / 2;
    });
  });
}

/** true / false, or null when stylesheets from other sites cannot be read. */
function hasScreenSizeRules(): boolean | null {
  let unreadable = false;
  const search = (rules: CSSRuleList): boolean =>
    [...rules].some((rule) => {
      if (rule instanceof CSSMediaRule && /width/.test(rule.conditionText)) return true;
      if (rule instanceof CSSContainerRule) return true;
      if (rule instanceof CSSImportRule) {
        if (/width/.test(rule.media.mediaText)) return true;
        try {
          return rule.styleSheet ? search(rule.styleSheet.cssRules) : false;
        } catch {
          unreadable = true;
          return false;
        }
      }
      return rule instanceof CSSGroupingRule && search(rule.cssRules);
    });
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    try {
      if (/width/.test(sheet.media.mediaText) || search(sheet.cssRules)) return true;
    } catch {
      unreadable = true;
    }
  }
  return unreadable ? null : false;
}

export async function scanMobile(): Promise<CategoryResult> {
  const issues: Issue[] = [];

  const checked = await checkScreens();
  const isBlocked = checked === 'blocked';
  if (!(isBlocked ? isSetUpForPhones(document) : checked.isSetUpForPhones)) {
    issues.push(issue({
      id: 'no-viewport', kind: 'bug', severity: 'high', penalty: 40,
      title: 'The page is not made for phones',
      why: 'On a phone everything is tiny, so they must zoom in to read.',
      fix: 'Ask your developer to set the page up for phones. It starts with one line of code.',
      developer: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the page.',
    }));
  }

  // Without other sizes, at least the visitor's own window can be checked.
  const found = isBlocked ? findLayoutProblems(window, false) : checked.found;
  for (const type of LAYOUT_TYPES) {
    const places = found.filter((problem) => problem.type === type).map(({ place }) => place);
    if (places.length === 0) continue;
    const { penalty, ...words } = LAYOUT_BUGS[type];
    issues.push(issue({
      id: `layout-${type}`, kind: 'bug', ...words, count: places.length, places,
      penalty: repeatedPenalty(penalty, places.length, penalty * 1.6),
    }));
  }

  // The real phone check gives a better answer when it works.
  if (isBlocked && hasScreenSizeRules() === false) {
    issues.push(issue({
      id: 'no-screen-rules', kind: 'tip', severity: 'low', penalty: 8,
      title: 'No separate layout for small screens found',
      why: 'The page may still fit phones, but its styles never change with screen size.',
      fix: 'Open the page on a phone. If it looks cramped, add CSS media queries.',
    }));
  }

  const targets = [...document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, [role="button"]')];
  const small = crowded(targets.filter(isSmallTarget), targets);
  if (small.length > 0) {
    issues.push(issue({
      id: 'small-targets', kind: 'tip', severity: 'medium', penalty: repeatedPenalty(6, small.length, 20), count: small.length,
      title: 'Buttons or links are too small to tap',
      why: `They are under ${MIN_TAP_SIZE}px, with others close by, so people may miss them or tap the wrong one.`,
      fix: 'Add padding so each one is at least 24px, and ideally 44px, in both directions.',
      places: placesOf(small),
    }));
  }

  const zooming = [...document.querySelectorAll('input:not([type="hidden"]), select, textarea')].filter(
    (field) => isVisible(field) && parseFloat(getComputedStyle(field).fontSize) < 16 &&
      !['checkbox', 'radio', 'submit', 'button', 'range', 'color', 'file'].includes(field.getAttribute('type') ?? ''),
  );
  if (zooming.length > 0) {
    issues.push(issue({
      id: 'input-zoom', kind: 'tip', severity: 'low', penalty: 5, count: zooming.length,
      title: 'iPhones may zoom in on form boxes',
      why: 'This happens when the text in a box is under 16px, and it feels jumpy.',
      fix: 'Use a font size of at least 16px in form boxes on phones.',
      places: placesOf(zooming),
    }));
  }

  return {
    id: 'mobile', score: scoreFromIssues(issues), issues,
    ...(isBlocked ? {} : { screens: checked.screens }),
    note: isBlocked
      ? `Other screen sizes could not be opened (some websites block it), so only your window (${window.innerWidth}px wide) was checked.`
      : checked.isRealPhone
        ? "Phones were checked in Chrome's own phone mode, so Chrome shows a \"started debugging\" bar for a moment. Sizes that looked broken were opened twice to be sure."
        : "Chrome's phone mode could not be used, so phones were checked in a narrow window. A real phone may look different.",
  };
}
