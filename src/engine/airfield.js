/** An enemy airfield as an objective: guns and missiles along its runway, stores, and aircraft parked in the open. */

import { distance, headingTo, offset } from '../core/geo.js';
import { standsFor } from '../core/stands.js';
import { roundDeg, roundM, travel } from './geometry.js';
import { rangeOf, threatPoints } from './budget.js';
import { LEVELS, typeInYear } from './templates.js';

const SEARCH_STEP_M = 22;
const SEARCH_MAX_M = 420;

/** Centre, heading and half length of the main runway, and the side its stands are on: 1 right, -1 left. */
export function runwayFrame(airfield) {
  const runway = airfield.runways.reduce((a, b) => (b.lengthM > a.lengthM ? b : a));
  const right = airfield.stands.reduce((sum, s) => {
    const off = headingTo(runway, s) - runway.headingDeg;
    return sum + distance(runway, s) * Math.sin(off * Math.PI / 180);
  }, 0);
  return { x: runway.x, y: runway.y, headingDeg: runway.headingDeg, halfM: runway.lengthM / 2, standSide: right >= 0 ? 1 : -1, runway };
}

/** The pieces of a level, with the types in service that year. */
function piecesOf(level, means) {
  return means.tables.templates.airfield[means.family].pieces
    .filter((p) => p.level <= LEVELS.indexOf(level))
    .map((p) => ({ ...p, type: p.part === 'static' ? p.type : typeInYear(p.type, means.year, [], means.tables) }))
    .filter((p) => p.type !== null);
}

export const airfieldDefencePoints = (level, means) => threatPoints(piecesOf(level, means), level, means.tables);

/**
 * Everything that stands on the airfield: { defence, stores, parked }, each a list of units.
 * A piece without free ground close to its place is left out.
 * @param {string|null} defended the level of its defence; null when the budget allows none
 */
export function furnishAirfield(airfield, defended, means, world, playersBase) {
  const level = defended || 'easy';
  const frame = runwayFrame(airfield);
  const headingDeg = headingTo(frame, playersBase);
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
    frame, defence, stores, parked, headingDeg,
    points: threatPoints(defence, level, means.tables),
    /** How far from the middle of the runway its weapons reach. */
    reachM: rangeOf(defence, means.tables) + Math.max(0, ...defence.map((u) => distance(u, airfield))),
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

/** Aircraft on open stands, nose away from the runway. */
function parkedAircraft(airfield, frame, level, means, world) {
  const { airfield: table } = means.tables.templates;
  const { types } = table[means.family].parked.find((p) => p.to === null || means.year <= p.to);
  const type = types.find((t) => means.tables.serviceYears.aircraft[t][0] <= means.year) || types[0];
  const nose = roundDeg(frame.headingDeg + 90 * frame.standSide);
  return standsFor(world, airfield.id, 'plane', type).filter((s) => !s.sheltered && s.takenBy === null)
    .slice(0, table.parkedCount[level])
    .map((s) => ({ type, category: 'static', part: 'parked', x: s.x, y: s.y, headingDeg: nose }));
}
