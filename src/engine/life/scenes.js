/** The scene of a stand: what stands around a parked aircraft, all of it in the box of the stand. */
import { offset } from '../../core/geo.js';
import { roundDeg, roundM } from '../geometry.js';
import { pick } from '../random.js';
import { FIGHTS, gearOf } from './things.js';

/** What is going on around an aircraft, the most usual several times; the sorts in the order in which they are put. */
const SCENES = {
  fights: [['ladder', 'extinguisher', 'cone'], ['ladder', 'extinguisher', 'cone', 'cone'], ['tug', 'cone', 'ladder'],
    ['light', 'tools', 'ladder', 'extinguisher'], ['tools', 'drums', 'extinguisher'], ['cone', 'cone', 'extinguisher'], ['cone', 'cone']],
  others: [['extinguisher', 'cone', 'cone'], ['fuelTruck', 'extinguisher', 'cone'], ['light', 'tools', 'extinguisher'],
    ['pallet', 'pallet', 'cone'], ['tug', 'cone', 'cone']],
};
const MOST_AROUND = 4;
/** Half of a fuselage, and what is kept between two things. */
const BODY_M = 1.2, APART_M = 0.4, EDGE_M = 0.3;

/**
 * Where a sort may go, `[ahead, right, heading]`, from the middle of the aircraft and with it. `l`, `w`: half of its length and of its
 * span; `r`: how far the thing goes around its middle; `tip`, `rim`: how far ahead and aside that middle may go in the box of the stand.
 * On one side, then on the other.
 */
const SPOTS = {
  ladder: ({ l }, side) => [[l * 0.55, side * (BODY_M + 0.5), -side * 90]],
  tools: ({ l }, side) => [[-l * 0.2, side * 2, side * 20], [l * 0.3, side * 2.2, side * 20]],
  extinguisher: ({ l, rim }, side) => [[l * 0.8, side * Math.min(rim, 3.4), side * 35], [-l * 0.8, side * Math.min(rim, 4.5), 0]],
  cone: ({ l, w }, side) => [[-l * 0.2, side * (w + 0.6), 0], [l + 0.7, 0, 0], [-l - 0.7, 0, 0]],
  light: ({ l, tip, rim }, side) => [[l * 0.7, side * rim, 180], [-tip, side * rim, 0]],
  drums: ({ r, tip, rim }, side) => [[-tip, side * rim, 0], [-tip, side * (rim - 2 * r - APART_M), 0]],
  pallet: ({ tip, rim }, side) => [[-tip, side * rim, 0], [tip, side * rim, 10]],
  tug: ({ l, r, tip, rim }, side) => [[Math.min(l + r + 1.5, tip), 0, 180], [l * 0.75, side * rim, 180]],
  fuelTruck: ({ l, w, r, tip, rim }, side) => [[0, side * Math.min(w + r, rim), 0], [tip, side * rim, 90], [Math.min(l + r, tip), 0, 90]],
};
/** What goes under a wing, or against the body: what it may touch. */
const CLOSE = ['ladder', 'tools'];

/** Is a thing of this size clear of the aircraft: of its body, and of its wings or its rotor? */
function isClear([ahead, right], r, { l, w }) {
  if (Math.abs(right) < BODY_M + r && Math.abs(ahead) < l + r - APART_M) return false;
  return !(ahead < l * 0.2 + r && ahead > -l * 0.6 - r && Math.abs(right) < w + r);
}

/**
 * @param {{ tables: object, year: number }} world
 * @param {{ x: number, y: number, lengthM: number, widthM: number }} stand @param {number} headingDeg that of the aircraft
 * @param {{ sizeM: number[], sort: string }} aircraft @param {string} country @param {number} most how many things, at most
 * @returns {{ type: string, pos: { x: number, y: number }, headingDeg: number, radiusM: number }[]}
 */
export function sceneAround({ tables, year }, random, { stand, headingDeg, aircraft, country, most }) {
  const wanted = pick(random, SCENES[FIGHTS.includes(aircraft.sort) ? 'fights' : 'others']), first = random() < 0.5 ? 1 : -1;
  const [l, w] = aircraft.sizeM.map((size) => size / 2), placed = [];
  for (const sort of wanted.slice(0, Math.min(most, MOST_AROUND))) {
    const types = gearOf(tables, sort, country, year);
    if (!types.length) continue;
    const { type, radiusM: r } = pick(random, types), tip = stand.lengthM / 2 - r - EDGE_M, rim = stand.widthM / 2 - r - EDGE_M;
    const spots = [first, -first].flatMap((side) => SPOTS[sort]({ l, w, r, tip, rim }, side));
    const isIn = ([ahead, right]) => Math.abs(ahead) <= tip + EDGE_M && Math.abs(right) <= rim + EDGE_M;
    const isApart = ([ahead, right]) => placed
      .every((other) => Math.hypot(other.ahead - ahead, other.right - right) >= other.r + r + APART_M);
    const spot = spots.find((one) => isIn(one) && isApart(one) && (CLOSE.includes(sort) || isClear(one, r, { l, w })));
    if (spot) placed.push({ type, r, ahead: spot[0], right: spot[1], turn: spot[2] });
  }
  return placed.map(({ type, r, ahead, right, turn }) => {
    const { x, y } = offset(stand, headingDeg, ahead, right);
    return { type, pos: { x: roundM(x), y: roundM(y) }, headingDeg: roundDeg(headingDeg + turn), radiusM: r };
  });
}
