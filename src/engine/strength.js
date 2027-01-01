/**
 * Two forces face to face: how strong each is, and how far its weapons go. What each vehicle is worth is assumed: a tank is worth two
 * armoured carriers, crews weigh as they do in the threat budget. How long the weaker one holds is told by nobody here: in DCS, on
 * 1 January 2027, three M-2 were gone, or all but one, 97 s after the first shot, twice out of twice. How far each type fires is in
 * data/tables/ground_ranges.json, with where each number comes from.
 */

const WORTH = { tank: 1, carrier: 0.5, infantry: 0.1 };
/** More than this, and nobody would come in time. */
const OUTWEIGHED_AT_MOST = 1.7;

/** What a set of units is worth against vehicles on the ground. @param {'easy'|'normal'|'hard'} level that of its crews */
export function strengthOf(units, level, { vehicles, threatWeights }) {
  const worthOf = ({ type }) => WORTH[vehicles.types[type]?.family] ?? 0;
  return units.reduce((sum, u) => sum + worthOf(u), 0) * threatWeights.skill[level];
}

/** Is there anybody left to save when somebody comes to the help of this force? */
export const standsAgainst = (own, foe) => own > 0 && foe <= own * OUTWEIGHED_AT_MOST;
/** Which of the two is gone in no time, when somebody chose their size: `ours`, `theirs`, or null. @param {number} ratio foe / own */
export const crushedBy = (ratio) => (ratio > OUTWEIGHED_AT_MOST ? 'ours' : ratio < 1 / OUTWEIGHED_AT_MOST ? 'theirs' : null);

const NONE = { m: 0 };
/** How far a type hits another vehicle with its gun, and with the missiles that it only launches standing still; from how far it opens. */
function rangesOf({ type }, { vehicles, groundRanges: { types, usual } }) {
  const own = types[type] ?? {}, its = usual[vehicles.types[type]?.family] ?? {};
  return { gun: own.gun ?? its.gun ?? NONE, missile: own.missile ?? NONE, opens: own.opens ?? null };
}
const gunM = (unit, tables) => rangesOf(unit, tables).gun.m;
const missileM = (unit, tables) => rangesOf(unit, tables).missile.m;
/** The same, without those that are only launched from as near as a gun. */
const launchedM = (unit, tables) => (rangesOf(unit, tables).missile.heldBack ? 0 : missileM(unit, tables));
const farthest = (units, rangeOf) => Math.max(0, ...units.map(rangeOf));

/** How many times the stronger of two forces is worth the other, to a tenth. @param {number} ratio foe / own */
export const timesAsStrong = (ratio) => Math.round(Math.max(ratio, 1 / ratio) * 10) / 10;

/** As far as any weapon of a force may go, in metres: nobody who stays further is hit. */
export const reachM = (units, tables) => farthest(units, (u) => Math.max(gunM(u, tables), missileM(u, tables)));
/** The same for the weakest arm of a force that drives: a gun. */
export const shortestOnTheMoveM = (units, tables) => Math.min(...units.map((u) => gunM(u, tables)));
const isTank = ({ type }, { vehicles }) => vehicles.types[type]?.family === 'tank';
/** From how far one vehicle fires first: a tank with the longest of its weapons, a carrier with its gun, or its missiles standing still. */
function firesAtM(unit, tables, isStill) {
  const { opens } = rangesOf(unit, tables), missileAtM = isStill ? launchedM(unit, tables) : 0;
  if (opens && isTank(unit, tables)) return Math.max(opens.m, missileAtM);
  return Math.max(opens?.by === 'shell' ? opens.m : 0, gunM(unit, tables), missileAtM);
}
/**
 * How far apart the first shot is fired between a force that stands and one that comes to it. In DCS, on 1 January 2027, T-55 opened with
 * high explosive at 3.77 km, two seconds after they woke: tanks are often in range of each other as soon as that.
 */
export const firstShotAtM = (still, comes, tables) => Math.max(farthest(comes, (u) => firesAtM(u, tables, false)),
  farthest(still, (u) => firesAtM(u, tables, true)));
/** How far apart two forces are counted on to hit each other, one that stands and one that comes: it says how far they are placed. */
export const opensAtM = (still, comes, tables) => Math.max(farthest(comes, (u) => gunM(u, tables)),
  farthest(still, (u) => Math.max(gunM(u, tables), launchedM(u, tables))));

/** Can this vehicle hit another at two or three kilometres? */
export const reachesFar = (unit, tables) => isTank(unit, tables) || missileM(unit, tables) > 0;

/** The fewest vehicles of a template that are worth this much, or all of them when they are not. */
export function trimmedTo(resolved, worth, level, tables) {
  const isEnough = (count) => strengthOf(resolved.units.slice(0, count), level, tables) >= worth;
  const count = resolved.units.findIndex((_, i) => isEnough(i + 1)) + 1;
  return withUnits(resolved, resolved.units.slice(0, count || resolved.units.length));
}

/** The first vehicles of a template, so many of them. */
export const cutTo = (resolved, count) => withUnits(resolved, resolved.units.slice(0, count));

const withUnits = (resolved, units) => ({ ...resolved, units, radiusM: Math.max(...units.map((u) => Math.hypot(u.x, u.y)), 1) });

/** What rolls into contact: no truck, nobody on foot. It is one group, since DCS keeps a formation only inside a group. */
export function rolling(resolved, { vehicles }) {
  const rolls = ({ type }) => ['tank', 'carrier'].includes(vehicles.types[type]?.family);
  return { ...withUnits(resolved, resolved.units.filter(rolls)), moving: true };
}
