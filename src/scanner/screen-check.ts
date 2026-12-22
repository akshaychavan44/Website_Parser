import { openFrame, resizeFrame, waitUntilDrawn } from '../frame';
import { SCREENS, type Screen, type ScreenId } from '../screens';
import type { Place, ScreenResult } from '../types';
import { findLayoutProblems, readMenu, type LayoutProblem, type LayoutType, type MenuState } from './layout';
import { placeOf } from './place';

const HOLDER_TAG = 'webaudit-screens';
/** Lets pages that draw themselves with JavaScript finish. */
const SETTLE_MS = 800;
const RESIZE_MS = 300;
/** How long a website's own loading screen may stay up. */
const LOADING_MS = 4_000;
/** Checking the same page many times must not take forever on slow sites. */
const TIME_LIMIT_MS = 25_000;
/** A menu with this many links on a laptop should be reachable on a phone. */
const REAL_MENU = 3;

export interface FoundOnScreens {
  type: LayoutType;
  place: Place;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function missingMenu(phone: MenuState, laptop: MenuState | undefined): LayoutProblem[] {
  if (!laptop || laptop.links < REAL_MENU || phone.links > 1 || phone.canOpen) return [];
  const detail = `A laptop shows ${laptop.links} menu links, but here there is no way to open them`;
  return [{
    type: 'no-menu',
    place: phone.header ? { ...placeOf(phone.header, detail), what: 'Top menu' } : { what: 'Top menu', detail },
  }];
}

/**
 * Tries the page at every screen size. A size that looks broken is opened again from the start,
 * and only problems seen both times are kept. "blocked" when the site blocks this or is too slow.
 */
export async function checkScreens(): Promise<{ screens: ScreenResult[]; found: FoundOnScreens[] } | 'blocked'> {
  const deadline = Date.now() + TIME_LIMIT_MS;
  const holder = document.createElement(HOLDER_TAG);
  holder.style.cssText = 'all:initial;position:fixed;left:-10000px;top:0;pointer-events:none';
  const inside = holder.attachShadow({ mode: 'closed' });
  document.documentElement.append(holder);
  try {
    const [first] = SCREENS;
    const opened = first && (await openFrame(inside, first));
    if (!opened) return 'blocked';
    // When the layer never leaves it is not a loading screen, so there is no point in waiting for it again.
    const loadingMs = (await waitUntilDrawn(opened.view, SETTLE_MS, LOADING_MS)) ? LOADING_MS : 0;

    const menus = new Map<ScreenId, MenuState>();
    const suspects = new Map<Screen, LayoutProblem[]>();
    for (const screen of SCREENS) {
      resizeFrame(opened.frame, screen);
      // Chrome slows timers in background tabs, and measuring updates the layout anyway.
      if (!document.hidden) await wait(RESIZE_MS);
      menus.set(screen.id, readMenu(opened.view));
      suspects.set(screen, findLayoutProblems(opened.view, true));
    }
    const laptop = menus.get('laptop');
    for (const [screen, problems] of suspects) {
      const menu = menus.get(screen.id);
      if (screen.isPhone && menu) problems.push(...missingMenu(menu, laptop));
    }
    opened.frame.remove();

    const screens: ScreenResult[] = [];
    const found = new Map<string, FoundOnScreens>();
    for (const [screen, problems] of suspects) {
      if (problems.length === 0) {
        screens.push({ id: screen.id, problems: 0 });
        continue;
      }
      const again = Date.now() < deadline ? await openFrame(inside, screen) : null;
      if (!again) {
        screens.push({ id: screen.id, problems: null }); // Not confirmed, so neither a pass nor a bug.
        continue;
      }
      await waitUntilDrawn(again.view, SETTLE_MS, loadingMs);
      const fresh = findLayoutProblems(again.view, true);
      if (screen.isPhone) fresh.push(...missingMenu(readMenu(again.view), laptop));
      again.frame.remove();
      const confirmed = fresh.filter(({ type, place }) => problems.some((earlier) =>
        earlier.type === type && (type === 'wide' || earlier.place.selector === place.selector)));
      screens.push({ id: screen.id, problems: confirmed.length });
      for (const { type, place } of confirmed) {
        const key = `${type} ${place.selector ?? place.what}`;
        const known = found.get(key);
        if (known) known.place.screens?.push(screen.id);
        else found.set(key, { type, place: { ...place, screens: [screen.id] } });
      }
    }
    return { screens, found: [...found.values()] };
  } finally {
    holder.remove();
  }
}
