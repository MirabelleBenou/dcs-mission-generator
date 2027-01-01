/** What stands on open ground beside a base: tents, trucks, stores, and the men who live there. A layout is put whole, or not at all. */
import { distance, headingTo } from '../../core/geo.js';
import { placeUnits } from '../ground.js';
import { pick } from '../random.js';
import { gearOf } from './things.js';

/** How far from those who see it a camp of an airfield goes, the nearest first. */
const AWAY_M = [150, 190, 230, 280, 330, 390, 450, 520, 600];
const AROUND = 16;

/**
 * The pieces of a layout of life.json with what the year and the country have for each. What the year had nothing for is left out.
 * @returns {{ type: string, x: number, y: number, headingDeg: number, radiusM: number }[]} from the middle of the layout, heading north
 */
export function piecesOf({ tables, year }, random, { pieces }, country) {
  const had = new Map();
  return pieces.flatMap(([sort, x, y, headingDeg]) => {
    if (!had.has(sort)) had.set(sort, gearOf(tables, sort, country, year));
    const types = had.get(sort);
    // tents and boxes of one camp are of one sort; its trucks are not
    const kind = types.length && (['tent', 'box'].includes(sort) ? types[0] : pick(random, types));
    return kind ? [{ ...kind, x, y, headingDeg }] : [];
  });
}

/**
 * The first place around a point that takes the whole layout, turned one way or another: its pieces, where they stand, or null.
 * @param {object} room that of room.js
 * @param {{ x: number, y: number }} eye
 * @param {{ awayM: number[], headingDeg?: number, isHere?: (p: object) => boolean }} how
 */
export function layAround(random, room, eye, pieces, { awayM, headingDeg = 0, isHere = () => true }) {
  if (!pieces.length) return null;
  const first = random() * 360, turns = [0, 90, 180, 270];
  for (const metres of awayM) {
    for (let i = 0; i < AROUND; i++) {
      const towards = first + i * 360 / AROUND, middle = placeUnits([{ x: metres, y: 0, headingDeg: 0 }], eye, towards)[0];
      if (!isHere(middle)) continue;
      for (const turn of turns) {
        const laid = placeUnits(pieces, middle, headingDeg + turn);
        if (laid.every((one) => room.isOpen(one, one.radiusM))) return laid;
      }
    }
  }
  return null;
}

/** The operations that put a layout: its pieces are one scene, led by the first. */
export function operationsOf(world, base, role, laid, from) {
  return laid.map(({ type, x, y, headingDeg }, i) => world.put(base, role, { type, pos: { x, y }, headingDeg,
    ...(i && { meta: { set: `$${from}.groupId` } }) }));
}

/** So many camps beside an airfield, each of another sort, a whole one each time. */
export function campsBeside(world, random, { base, room, eye, count, left, kind, from }) {
  const layouts = [...world.tables.life.camps], operations = [];
  const runway = base.field?.runways.find(({ headingDeg }) => headingDeg !== undefined);
  for (let n = 0; n < count && layouts.length; n++) {
    const layout = pick(random, layouts);
    layouts.splice(layouts.indexOf(layout), 1);
    const pieces = piecesOf(world, random, layout, base.country);
    if (pieces.length > left - operations.length) continue;
    const laid = layAround(random, room, eye, pieces, { awayM: AWAY_M, headingDeg: runway?.headingDeg ?? headingTo(base, eye) });
    if (!laid) break;
    laid.forEach((one) => room.take(one, one.radiusM));
    operations.push(...operationsOf(world, base, kind, laid, from + operations.length));
  }
  return operations;
}

/** Is anybody of the mission's author there already: a camp of his own, or one of the page? */
export const isFurnished = (all, base, withinM, isMine) => all.filter((one) => one.category === 'static' && !isMine(one)
  && distance(one, base) < withinM).length;
