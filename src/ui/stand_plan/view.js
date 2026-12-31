/**
 * What the plan shows: which metres of the game fall on which pixels. The north is up: a point, x north and y east, is at
 * `cx + (y - east)·k`, `cy + (-x - south)·k`, `k` in pixels for a metre. Pure.
 */

const MOST_K = 12, MARGIN_PX = 34, PAN_M = 150;

/** @typedef {{ width: number, height: number, k: number, east: number, south: number }} View  its centre is at `east`, `south` */

export const toScreen = ({ width, height, k, east, south }, { x, y }) => ({ x: width / 2 + (y - east) * k,
  y: height / 2 + (-x - south) * k });

const span = values => [Math.min(...values), Math.max(...values)];

/** The box of the stands: `[east, west, north, south]` as `[min y, max y, min -x, max -x]`. */
export const boxOf = stands => [...span(stands.map(({ y }) => y)), ...span(stands.map(({ x }) => -x))];

/** The view that holds all these stands. @param {{ width: number, height: number }} size */
export function fitTo(size, stands) {
  const [west, east, north, south] = boxOf(stands);
  const room = side => Math.max(side - 2 * MARGIN_PX, 40);
  const k = Math.min(room(size.width) / Math.max(east - west, 60), room(size.height) / Math.max(south - north, 60), 4);
  return { ...size, k, east: (west + east) / 2, south: (north + south) / 2 };
}

/** The view within its limits: no further out than a little more than everything, no further in than 12 pixels for a metre. */
export function bounded(view, all) {
  const [west, east, north, south] = boxOf(all), least = fitTo(view, all).k * 0.6;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  return { ...view, k: clamp(view.k, least, MOST_K), east: clamp(view.east, west - PAN_M, east + PAN_M),
    south: clamp(view.south, north - PAN_M, south + PAN_M) };
}

/** Moved by pixels, as a finger drags it. */
export const panned = (view, dx, dy) => ({ ...view, east: view.east - dx / view.k, south: view.south - dy / view.k });

/** Closer or further by `ratio`, the ground under the point `at` of the screen staying there. */
export function zoomed(view, at, ratio, all) {
  const east = view.east + (at.x - view.width / 2) / view.k, south = view.south + (at.y - view.height / 2) / view.k;
  const k = bounded({ ...view, k: view.k * ratio }, all).k;
  return bounded({ ...view, k, east: east - (at.x - view.width / 2) / k, south: south - (at.y - view.height / 2) / k }, all);
}

/** Where the drawing of a plan goes in this view: the `matrix(a 0 0 a x y)` of the SVG.
 *  @param {{ S: number, OX: number, OY: number }} plan */
export function drawingMatrix({ width, height, k, east, south }, { S, OX, OY }) {
  const a = k / S;
  return [a, 0, 0, a, width / 2 - (OX / S + east) * k, height / 2 - (OY / S + south) * k];
}

const BARS_M = [5, 10, 20, 50, 100, 200, 500, 1000, 2000];

/** The length of the scale: the shortest one of at least 60 pixels. */
export const scaleBarM = ({ k }) => BARS_M.find(metres => metres * k >= 60) ?? BARS_M.at(-1);
