/**
 * Two forces face to face: how strong each is, and how long the weaker one holds. Everything here is assumed: a tank is worth two armoured
 * carriers, crews weigh as they do in the threat budget, and at two kilometres an equal force loses one vehicle in twenty every minute.
 */

const WORTH = { tank: 1, carrier: 0.5, infantry: 0.1 };
const LOSS_PER_MIN = 0.05;
/** A force that is down to a quarter no longer holds. */
const BROKEN_AT = 0.25;
const LONGEST_MIN = 60;
/** Carriers with a missile against tanks. The others have guns that hardly reach the other force; to be measured in DCS. */
const CARRY_MISSILES = new Set(['BMP-1', 'BMP-2', 'BMP-3', 'BMD-1', 'BRDM-2_malyutka', 'M-2 Bradley', 'M1045 HMMWV TOW',
  'M1134 Stryker ATGM', 'VAB_Mephisto', 'ZBD04A']);

/** What a set of units is worth against vehicles on the ground. @param {'easy'|'normal'|'hard'} level that of its crews */
export function strengthOf(units, level, { vehicles, threatWeights }) {
  const worthOf = ({ type }) => WORTH[vehicles.types[type]?.family] ?? 0;
  return units.reduce((sum, u) => sum + worthOf(u), 0) * threatWeights.skill[level];
}

/** Minutes until the first force is broken by the second when nobody helps, an hour at most. Both fire from the first minute. */
export function holdsMin(own, foe) {
  let [left, against] = [own, foe];
  for (let minute = 1; minute <= LONGEST_MIN; minute++) {
    [left, against] = [left - against * LOSS_PER_MIN, against - left * LOSS_PER_MIN];
    if (left <= own * BROKEN_AT) return minute - 1;
    if (against <= foe * BROKEN_AT) return LONGEST_MIN;
  }
  return LONGEST_MIN;
}

/** Can this vehicle hit another at two or three kilometres? */
export const reachesFar = ({ type }, { vehicles }) => vehicles.types[type]?.family === 'tank' || CARRY_MISSILES.has(type);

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
