// Simple drawings for problems that cannot be photographed, such as old software.
const NAMESPACE = 'http://www.w3.org/2000/svg';
const INK = '#1c1917';
const LINE = '#cfc9be';
const PAPER = '#ffffff';
const RED = '#c8402b';

type Shape = [tag: 'rect' | 'path' | 'circle', attributes: Record<string, string | number>];
type Scene = 'lock' | 'old' | 'slow' | 'crash' | 'name' | 'page';

const rect = (x: number, y: number, width: number, height: number, fill: string, more: Record<string, string | number> = {}): Shape =>
  ['rect', { x, y, width, height, rx: 4, fill, ...more }];
const line = (d: string, stroke = INK, width = 3): Shape =>
  ['path', { d, fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }];
/** A browser window. */
const WINDOW: Shape[] = [rect(80, 16, 176, 108, PAPER, { stroke: LINE, 'stroke-width': 2, rx: 8 }), line('M80 38h176', LINE, 2),
  ...[92, 102, 112].map((cx): Shape => ['circle', { cx, cy: 27, r: 3, fill: LINE }])];
const WARNING: Shape[] = [['circle', { cx: 256, cy: 112, r: 20, fill: RED }], line('M256 101v12M256 121v.1', PAPER, 4)];

const SCENES: Record<Scene, Shape[]> = {
  // An open lock on the page.
  lock: [...WINDOW, rect(148, 76, 40, 32, RED, { rx: 6 }), line('M156 76v-10a12 12 0 0 1 23-5', RED, 5), line('M168 88v8', PAPER, 4)],
  // An old computer with a warning.
  old: [rect(112, 20, 112, 76, PAPER, { stroke: INK, 'stroke-width': 3, rx: 8 }), rect(124, 32, 88, 52, '#e4dfd6'),
    line('M150 96v14M186 96v14M136 112h64'), line('M140 46h38M140 58h56M140 70h26', '#8b847a'), ...WARNING],
  // A clock in front of an empty page.
  slow: [...WINDOW, ['circle', { cx: 168, cy: 80, r: 28, fill: PAPER, stroke: RED, 'stroke-width': 5 }], line('M168 64v17l11 8', INK, 4)],
  // A page that is torn in two.
  crash: [...WINDOW, line('M96 54h54M96 68h40M198 90h42M190 104h50', LINE, 5), line('M186 38l-18 28 16 12-26 46', RED, 4), ...WARNING],
  // The name on a browser tab.
  name: [rect(80, 40, 176, 84, PAPER, { stroke: LINE, 'stroke-width': 2, rx: 8 }), rect(92, 18, 88, 24, PAPER, { stroke: RED, 'stroke-width': 4 }),
    line('M104 30h52', '#8b847a', 5), line('M96 62h120M96 78h144M96 94h90', LINE, 5)],
  // Something on a page.
  page: [...WINDOW, line('M96 54h84M96 112h112', LINE, 5), rect(94, 66, 92, 32, '#fbeae5', { stroke: RED, 'stroke-width': 4 })],
};

const SCENE_OF: Record<string, Scene> = {
  'no-https': 'lock', 'insecure-form': 'lock', 'old-software': 'old', 'default-title': 'name',
  'mixed-content': 'crash', 'code-errors': 'crash', 'failed-files': 'crash', 'press-crash': 'crash', 'form-crash': 'crash',
  'slow-main-content': 'slow', 'slow-load': 'slow', 'slow-server': 'slow', 'layout-shift': 'slow', 'heavy-images': 'slow',
};

/** Decoration only: the words next to it say the same. */
export function drawingFor(problem: string): SVGSVGElement {
  const svg = document.createElementNS(NAMESPACE, 'svg');
  svg.setAttribute('viewBox', '0 0 336 140');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'drawing');
  for (const [tag, attributes] of SCENES[SCENE_OF[problem] ?? 'page']) {
    const shape = document.createElementNS(NAMESPACE, tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, String(value));
    svg.append(shape);
  }
  return svg;
}
