/**
 * Two forces face to face: how strong each is, and how far its weapons go. What each vehicle is worth is assumed: a tank is worth two
 * armoured carriers, crews weigh as they do in the threat budget. How long the weaker one holds is told by nobody here: in DCS, on
 * 1 January 2027, three M-2 were gone, or all but one, 97 s after the first shot, twice out of twice.
 */

const WORTH = { tank: 1, carrier: 0.5, infantry: 0.1 };
/** More than this, and nobody would come in time. */
const OUTWEIGHED_AT_MOST = 1.7;

/** How far a gun hits another vehicle. The carriers opened at 2.3 km in DCS; the tanks are assumed. */
const GUN_M = { tank: 3000, carrier: 2500 };
/**
 * How far the missiles of those that have some go: they only launch them standing still. Seen in DCS on 1 January 2027: BMP-2 that stood
 * hit vehicles on the move at 3.96 km. The others are assumed.
 */
const MISSILE_M = {
  'BMP-1': 3000, 'BMP-2': 4000, 'BMP-3': 4000, 'BMD-1': 3000, 'BRDM-2_malyutka': 3000, ZBD04A: 4000,
  'M-2 Bradley': 3800, 'M1045 HMMWV TOW': 3800, 'M1134 Stryker ATGM': 3800, VAB_Mephisto: 3800,
  'T-72B': 4000, 'T-72B3': 5000, 'T-80B': 4000, 'T-80UD': 5000, 'T-90': 5000, ZTZ96B: 5000, CHAP_T64BV: 4000, CHAP_T84OplotM: 5000,
  CHAP_T90M: 5000,
};
/** Nobody has seen these launch one: three M-2 that stood watched BMP-2 come from 5 km to 2.3, and only fired their guns. */
const NOT_LAUNCHED = new Set(['M-2 Bradley']);

/** What a set of units is worth against vehicles on the ground. @param {'easy'|'normal'|'hard'} level that of its crews */
export function strengthOf(units, level, { vehicles, threatWeights }) {
  const worthOf = ({ type }) => WORTH[vehicles.types[type]?.family] ?? 0;
  return units.reduce((sum, u) => sum + worthOf(u), 0) * threatWeights.skill[level];
}

/** Is there anybody left to save when somebody comes to the help of this force? */
export const standsAgainst = (own, foe) => own > 0 && foe <= own * OUTWEIGHED_AT_MOST;

const gunM = ({ type }, { vehicles }) => GUN_M[vehicles.types[type]?.family] ?? 0;
const farthest = (units, rangeOf) => Math.max(0, ...units.map(rangeOf));

/** As far as any weapon of a force may go, in metres: nobody who stays further is hit. */
export const reachM = (units, tables) => farthest(units, (u) => Math.max(gunM(u, tables), MISSILE_M[u.type] ?? 0));
/** The same for the weakest arm of a force that drives: a gun. */
export const shortestOnTheMoveM = (units, tables) => Math.min(...units.map((u) => gunM(u, tables)));
/** How far apart the first shot is fired between a force that stands and one that comes to it, in metres. */
export const opensAtM = (still, comes, tables) => Math.max(farthest(comes, (u) => gunM(u, tables)),
  farthest(still, (u) => Math.max(gunM(u, tables), NOT_LAUNCHED.has(u.type) ? 0 : MISSILE_M[u.type] ?? 0)));

/** Can this vehicle hit another at two or three kilometres? */
export const reachesFar = ({ type }, { vehicles }) => vehicles.types[type]?.family === 'tank' || type in MISSILE_M;

/** The fewest vehicles of a template that are worth this much, or all of them when they are not. */
export function trimmedTo(resolved, worth, level, tables) {
  const isEnough = (count) => strengthOf(resolved.units.slice(0, count), level, tables) >= worth;
  const count = resolved.units.findIndex((_, i) => isEnough(i + 1)) + 1;
  return withUnits(resolved, resolved.units.slice(0, count || resolved.units.length));
}

const withUnits = (resolved, units) => ({ ...resolved, units, radiusM: Math.max(...units.map((u) => Math.hypot(u.x, u.y)), 1) });

/** What rolls into contact: no truck, nobody on foot. It is one group, since DCS keeps a formation only inside a group. */
export function rolling(resolved, { vehicles }) {
  const rolls = ({ type }) => ['tank', 'carrier'].includes(vehicles.types[type]?.family);
  return { ...withUnits(resolved, resolved.units.filter(rolls)), moving: true };
}
