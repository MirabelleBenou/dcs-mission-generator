/** An enemy airfield as an objective: guns and missiles along its runway, stores, and aircraft parked in the open. */

import { distance, headingTo, offset } from '../core/geo.js';
import { hasRunwayFor } from '../core/runways.js';
import { standsFor } from '../core/stands.js';
import { roundDeg, roundM, travel } from './geometry.js';
import { rangeOf, threatPoints } from '../core/budget.js';
import { LEVELS, typeInYear } from './templates.js';
import { hasNothing } from './nothing.js';
import { FIRST_YEAR } from './order.js';

const SEARCH_STEP_M = 22;
const SEARCH_MAX_M = 420;

/** The runway that an attack is about, for the target, the guns and the words alike: the one at a point, or else the longest. */
export const runwayOf = ({ runways }, at = null) => runways.reduce((a, b) => (
  (at ? distance(b, at) < distance(a, at) : b.lengthM > a.lengthM) ? b : a));

/** Centre, heading and half length of a runway, and the side its stands are on: 1 right, -1 left. */
function frameOf(airfield, runway) {
  const right = airfield.stands.reduce((sum, s) => {
    const off = headingTo(runway, s) - runway.headingDeg;
    return sum + distance(runway, s) * Math.sin(off * Math.PI / 180);
  }, 0);
  return { x: runway.x, y: runway.y, headingDeg: runway.headingDeg, halfM: runway.lengthM / 2, standSide: right >= 0 ? 1 : -1 };
}

/** Before the first year of the generator, nothing stands there that was born later: not a building of it before the side has anything. */
const isOfItsTime = (type, { year, tables }) => year >= FIRST_YEAR || (tables.serviceYears.vehicles[type]?.[0] ?? year) <= year;

/** The pieces of a level, with the types in service that year. */
function piecesOf(level, means) {
  if (hasNothing(means.family, means)) return [];
  return means.tables.templates.airfield[means.family].pieces
    .filter((p) => p.level <= LEVELS.indexOf(level))
    .map((p) => ({ ...p, type: p.part === 'static' ? p.type : typeInYear(p.type, means.year, [], means.tables) }))
    .filter((p) => p.type !== null && isOfItsTime(p.type, means));
}

export const airfieldDefencePoints = (level, means) => threatPoints(piecesOf(level, means), level, means.tables);

/**
 * Everything that stands on the airfield: { defence, stores, parked }, each a list of units.
 * A piece without free ground close to its place is left out.
 * @param {object} objective { airfield, runway, level }; the level is null when the budget allows no defence
 * @param {{ x: number, y: number }} faced where the players come from
 */
export function furnishAirfield({ airfield, runway, level: defended }, world, faced) {
  const { means } = world;
  const level = defended || 'easy';
  const frame = frameOf(airfield, runway);
  const headingDeg = headingTo(frame, faced);
  const defence = [];
  const stores = [];
  let lastTank = null;
  piecesOf(level, means).filter((p) => defended || p.part === 'static').forEach((piece) => {
    const wanted = piece.besideM === undefined
      ? offset(frame, frame.headingDeg, piece.along * frame.halfM, piece.acrossM * frame.standSide)
      : lastTank && travel(lastTank, frame.headingDeg, piece.besideM);
    if (!wanted) return;
    if (piece.type === 'Tank' && !lastTank) lastTank = wanted;
    const category = piece.part === 'static' ? 'static' : 'vehicle';
    const spot = freeSpot(wanted, { type: piece.type, category, part: piece.part }, world.ground, [...defence, ...stores]);
    if (!spot) return;
    (category === 'static' ? stores : defence).push({ ...spot, headingDeg: category === 'static' ? frame.headingDeg : headingDeg });
  });
  const parked = parkedAircraft(airfield, frame, level, means, world);
  return {
    defence, stores, parked, level, headingDeg,
    units: [...defence, ...stores, ...parked],
    points: defended ? threatPoints(defence, level, means.tables) : 0,
    rangeM: rangeOf(defence, means.tables),
    radiusM: Math.max(0, ...defence.map((u) => distance(u, frame))),
  };
}

/** The free ground nearest to a point, in a spiral. */
function freeSpot(wanted, unit, ground, placed) {
  const gap = unit.category === 'static' ? 24 : 18;
  for (let r = 0; r <= SEARCH_MAX_M; r += SEARCH_STEP_M) {
    for (let a = 0; a < 360; a += r ? 45 : 360) {
      const at = travel(wanted, a, r);
      const candidate = { ...unit, x: roundM(at.x), y: roundM(at.y) };
      if (ground.holds([candidate]) && placed.every((p) => distance(p, candidate) >= gap)) return candidate;
    }
  }
  return null;
}

/** Aircraft on open stands, nose away from the runway; none where no runway is long enough for those of the year. */
function parkedAircraft(airfield, frame, level, means, world) {
  const { airfield: table } = means.tables.templates;
  const { types } = table[means.family].parked.find((p) => p.to === null || means.year <= p.to);
  const landing = types.filter((type) => hasRunwayFor(airfield, { type, category: 'plane' }, means.tables));
  // without one of the year, a later one stands in: never before the first year of the generator
  const type = landing.find((t) => means.tables.serviceYears.aircraft[t][0] <= means.year)
    || (means.year >= FIRST_YEAR ? landing[0] : undefined);
  if (!type) return [];
  const nose = roundDeg(frame.headingDeg + 90 * frame.standSide);
  return standsFor(world, airfield.id, 'plane', type).filter((s) => !s.sheltered && s.takenBy === null)
    .slice(0, table.parkedCount[level])
    .map((s) => ({ type, category: 'static', part: 'parked', x: s.x, y: s.y, headingDeg: nose }));
}
