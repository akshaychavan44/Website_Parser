import { openFrame, resizeFrame, waitUntilDrawn } from '../frame';
import { SCREENS, type Screen } from '../screens';
import { CHECK_PHONES, type CheckPhonesRequest, type PhonesAnswer, type Place, type ScreenLook, type ScreenResult } from '../types';
import { isSetUpForPhones, lookAt, type LayoutProblem, type LayoutType } from './layout';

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
/** From this width a window shows the same menu as a laptop. */
const LAPTOP_WIDTH = 1200;

export interface FoundOnScreens {
  type: LayoutType;
  place: Place;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface ScreenCheck {
  screens: ScreenResult[];
  found: FoundOnScreens[];
  /** False when phones could only be checked in a narrow window, which many websites treat as a computer. */
  isRealPhone: boolean;
  isSetUpForPhones: boolean;
}

/** A first and second look at a screen size; `again` is only needed when the first one found something. */
interface Looks {
  screen: Screen;
  first: ScreenLook;
  again(): Promise<ScreenLook | null>;
}

function missingMenu(phone: ScreenLook['menu'], laptop: ScreenLook['menu'] | undefined): LayoutProblem[] {
  if (!laptop || laptop.links < REAL_MENU || phone.links > 1 || phone.canOpen) return [];
  const detail = `A laptop shows ${laptop.links} menu links, but here there is no way to open them`;
  return [{ type: 'no-menu', place: phone.place ? { ...phone.place, what: 'Top menu', detail } : { what: 'Top menu', detail } }];
}

async function lookAtPhones(): Promise<Looks[] | null> {
  const request: CheckPhonesRequest = { type: CHECK_PHONES, url: location.href };
  const answer = await chrome.runtime.sendMessage<CheckPhonesRequest, PhonesAnswer | undefined>(request).catch(() => null);
  if (!answer?.length) return null;
  return answer.flatMap(({ id, first, again }) => {
    const screen = SCREENS.find((candidate) => candidate.id === id);
    return screen ? [{ screen, first, again: () => Promise.resolve(again) }] : [];
  });
}

/** null when the website does not open in a hidden copy. */
async function lookInFrame(inside: Node, sizes: readonly Screen[], deadline: number): Promise<Looks[] | null> {
  const [first] = sizes;
  const opened = first && (await openFrame(inside, first));
  if (!opened) return null;
  try {
    // When the layer never leaves it is not a loading screen, so there is no point in waiting for it again.
    const loadingMs = (await waitUntilDrawn(opened.view, SETTLE_MS, LOADING_MS)) ? LOADING_MS : 0;
    const looks: Looks[] = [];
    for (const screen of sizes) {
      resizeFrame(opened.frame, screen);
      // Chrome slows timers in background tabs, and measuring updates the layout anyway.
      if (!document.hidden) await wait(RESIZE_MS);
      looks.push({
        screen, first: lookAt(opened.view, true),
        async again() {
          const copy = Date.now() < deadline ? await openFrame(inside, screen) : null;
          if (!copy) return null;
          await waitUntilDrawn(copy.view, SETTLE_MS, loadingMs);
          const second = lookAt(copy.view, true);
          copy.frame.remove();
          return second;
        },
      });
    }
    return looks;
  } finally {
    opened.frame.remove();
  }
}

/**
 * Tries the page at every screen size. A size that looks broken is opened again from the start,
 * and only problems seen both times are kept. "blocked" when no other size could be opened.
 */
export async function checkScreens(): Promise<ScreenCheck | 'blocked'> {
  const holder = document.createElement(HOLDER_TAG);
  holder.style.cssText = 'all:initial;position:fixed;left:-10000px;top:0;pointer-events:none';
  const inside = holder.attachShadow({ mode: 'closed' });
  document.documentElement.append(holder);
  try {
    const [phones, larger] = await Promise.all([
      lookAtPhones(),
      lookInFrame(inside, SCREENS.filter(({ isPhone }) => !isPhone), Date.now() + TIME_LIMIT_MS),
    ]);
    const isRealPhone = phones !== null;
    const small = phones ?? (larger && (await lookInFrame(inside, SCREENS.filter(({ isPhone }) => isPhone), Date.now() + TIME_LIMIT_MS)));
    if (!small && !larger) return 'blocked';

    const laptop = larger?.find(({ screen }) => screen.id === 'laptop')?.first.menu ?? (innerWidth >= LAPTOP_WIDTH ? lookAt(window, false).menu : undefined);
    const problemsOf = ({ isPhone }: Screen, { problems, menu }: ScreenLook) => [...problems, ...(isPhone ? missingMenu(menu, laptop) : [])];
    const screens: ScreenResult[] = [];
    const found = new Map<string, FoundOnScreens>();
    for (const { screen, first, again } of [...(small ?? []), ...(larger ?? [])]) {
      const problems = problemsOf(screen, first);
      if (problems.length === 0) {
        screens.push({ id: screen.id, problems: 0 });
        continue;
      }
      const second = await again();
      if (!second) {
        screens.push({ id: screen.id, problems: null }); // Not confirmed, so neither a pass nor a bug.
        continue;
      }
      const confirmed = problemsOf(screen, second).filter(({ type, place }) => problems.some((earlier) =>
        earlier.type === type && (type === 'wide' || earlier.place.selector === place.selector)));
      screens.push({ id: screen.id, problems: confirmed.length });
      for (const { type, place } of confirmed) {
        const key = `${type} ${place.selector ?? place.what}`;
        const known = found.get(key);
        if (known) known.place.screens?.push(screen.id);
        else found.set(key, { type, place: { ...place, screens: [screen.id] } });
      }
    }
    return {
      screens, found: [...found.values()], isRealPhone,
      // Phones may get a page of their own, so theirs counts when it is known.
      isSetUpForPhones: phones?.[0]?.first.isSetUpForPhones ?? isSetUpForPhones(document),
    };
  } finally {
    holder.remove();
  }
}
