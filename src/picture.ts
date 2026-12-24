// Pictures of problems, and which part of them a small card shows.

export interface Box { x: number; y: number; width: number; height: number }

export interface Picture {
  /** The whole view as an image address, as used in the company report. */
  image: string;
  /** The red box with a little of the page around it, as shares of the whole from 0 to 1. Missing in older scans. */
  focus?: Box;
}

/** Below this width, words in the picture are too small to read in a card. */
const MIN_WIDTH = 440;
const SPACE = 48;
const SHAPE = 1.6;

/** Both in the same pixels. The result never leaves `whole`. */
export function focusOn(spot: Box, whole: Box): Box {
  const width = Math.min(whole.width, Math.max(MIN_WIDTH, spot.width + SPACE * 2));
  const height = Math.min(whole.height, Math.max(width / SHAPE, spot.height + SPACE * 2));
  const start = (middle: number, size: number, room: number) => Math.min(Math.max(0, middle - size / 2), room - size);
  return {
    x: start(spot.x + spot.width / 2 - whole.x, width, whole.width) / whole.width,
    y: start(spot.y + spot.height / 2 - whole.y, height, whole.height) / whole.height,
    width: width / whole.width,
    height: height / whole.height,
  };
}
