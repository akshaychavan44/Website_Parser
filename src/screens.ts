export type ScreenId = 'small-phone' | 'phone' | 'large-phone' | 'tablet' | 'laptop' | 'desktop';

export interface Screen {
  id: ScreenId;
  name: string;
  width: number;
  height: number;
  isPhone: boolean;
}

export const SCREENS: readonly Screen[] = [
  { id: 'small-phone', name: 'Small phone', width: 320, height: 720, isPhone: true },
  { id: 'phone', name: 'Phone', width: 375, height: 812, isPhone: true },
  { id: 'large-phone', name: 'Large phone', width: 430, height: 932, isPhone: true },
  { id: 'tablet', name: 'Tablet', width: 768, height: 1024, isPhone: false },
  { id: 'laptop', name: 'Laptop', width: 1366, height: 768, isPhone: false },
  { id: 'desktop', name: 'Desktop', width: 1920, height: 1080, isPhone: false },
];

export function screenById(id: ScreenId): Screen {
  const screen = SCREENS.find((candidate) => candidate.id === id);
  if (!screen) throw new Error(`Unknown screen ${id}`);
  return screen;
}

export function screenNames(ids: readonly ScreenId[]): string {
  if (ids.length === SCREENS.length) return 'every screen size';
  return SCREENS.filter(({ id }) => ids.includes(id)).map(({ name }) => name.toLowerCase()).join(', ');
}
