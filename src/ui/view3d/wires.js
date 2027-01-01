/** The power lines of the map of DCS in the view: where they pass is known, how they look and how high they are is supposed. No DOM. */
import { LINE_M, linesOf } from '../../core/power-lines.js';
import { toDcs, toView } from './ground.js';

/** The wires follow the ground in steps of this length, for nobody knows how far they hang. */
const STEP_M = 50;
const USUAL_M = (LINE_M.pylons[0] + LINE_M.pylons[1]) / 2;

/**
 * @typedef {{ x: number, y: number, z: number, turn: number, lengthM: number, heightM: number }} Wire  a piece of a line: its middle, in
 *   the frame of the view, `y` the ground there; `turn` the heading of its length, in radians
 * @typedef {{ x: number, y: number, z: number, turn: number, heightM: number }} Pylon
 */

/**
 * The lines around a point of the view, as far as `reachM`, and the pylons of those whose pylons are known.
 * @param {Object|null} terrain @param {{ x: number, y: number }} centre  of the view @param {(x: number, z: number) => number} heightAt
 * @param {{ x: number, z: number }} spot @returns {{ wires: Wire[], pylons: Pylon[] }}
 */
export function linesAround(terrain, centre, heightAt, spot, reachM) {
  const point = toDcs(centre, spot), isClose = ({ x, y }) => Math.abs(x - point.x) < reachM && Math.abs(y - point.y) < reachM;
  const placed = ({ x, y }, rest) => {
    const at = toView(centre, { x, y });
    return { ...at, y: heightAt(at.x, at.z), ...rest };
  };
  const wires = [], pylons = [];
  for (const line of linesOf(terrain)?.all ?? []) {
    line.slice(1).forEach((to, i) => {
      const from = line[i], lengthM = Math.hypot(to.x - from.x, to.y - from.y), turn = Math.atan2(to.y - from.y, to.x - from.x);
      const heightM = Math.min(from.heightM ?? USUAL_M, to.heightM ?? USUAL_M);
      if (distanceTo(point, from, to, lengthM) > 2 * reachM) return;
      const count = Math.ceil(lengthM / STEP_M);
      const at = (share) => ({ x: from.x + share * (to.x - from.x), y: from.y + share * (to.y - from.y) });
      for (let k = 0; k < count; k++) {
        const middle = at((k + 0.5) / count);
        if (isClose(middle)) wires.push(placed(middle, { turn, lengthM: lengthM / count, heightM }));
      }
    });
    line.forEach((place, i) => {
      if (place.heightM === undefined || !isClose(place)) return;
      const [from, to] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
      pylons.push(placed(place, { turn: Math.atan2(to.y - from.y, to.x - from.x), heightM: place.heightM ?? USUAL_M }));
    });
  }
  return { wires, pylons };
}

function distanceTo({ x, y }, from, to, lengthM) {
  const share = lengthM ? Math.min(1, Math.max(0, ((x - from.x) * (to.x - from.x) + (y - from.y) * (to.y - from.y)) / lengthM ** 2)) : 0;
  return Math.hypot(from.x + share * (to.x - from.x) - x, from.y + share * (to.y - from.y) - y);
}
