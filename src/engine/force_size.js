/**
 * How large the two forces of a close support are, when somebody chose it. What fights is counted, tanks and armoured carriers: no truck,
 * and nobody on foot.
 */

import { threatPoints } from '../core/budget.js';
import { reachesFar, rolling } from './strength.js';

/** From how many vehicles to how many: as many as our templates have, 10 tanks or 11 vehicles of a mechanised company at most. */
export const FORCE_SIZES = { small: [3, 4], medium: [5, 7], large: [8, 11] };
/** The levels of a template are nested: a force of the enemy has the size of one, and the crews of the mission, or lower. */
const LEVEL_OF = { small: 'easy', medium: 'normal', large: 'hard' };
const SIZES = Object.keys(FORCE_SIZES);

/** The sizes that were asked for; null where nothing was. @param {{ enemy?: string, friends?: string }} [asked] */
export const sizesAsked = ({ enemy = null, friends = null } = {}) => ({ enemy, friends });

/**
 * The next sizes to try, one step down; null when there are none. An enemy that costs more than the flights can meet gives way alone, as
 * long as it can: ours cost nothing. Where there is no room, the larger of the two does.
 * @param {{ enemy: string|null, friends: string|null }} sizes @param {string} code why nothing came of them
 */
export function smallerSizes({ enemy, friends }, code) {
  const [theirs, ours] = [enemy, friends].map((size) => SIZES.indexOf(size));
  if (theirs > 0 && (code === 'BUDGET_SPENT' || theirs >= ours)) return { enemy: SIZES[theirs - 1], friends };
  return ours > 0 ? { enemy, friends: SIZES[ours - 1] } : null;
}

/** What a force may have of vehicles, held inside the bounds of a size. @param {string|null} [size] */
export function heldIn(size, count) {
  const [least, most] = FORCE_SIZES[size] ?? [count, count];
  return Math.min(most, Math.max(least, count));
}

/** How many vehicles of a force fight. @param {{ type: string }[]} units */
export const fightersIn = (units, tables) => rolling({ units }, tables).units.length;

/** What the enemy may field, at one size whatever the level: this one only says who the crews are. @param {string|null} size */
export function withSize(means, size) {
  if (!size) return means;
  const { tables } = means;
  const resolve = (id, level, layout) => {
    const { units: all, radiusM } = means.resolve(id, LEVEL_OF[size], layout), crews = means.resolve(id, level, layout);
    const units = withOneThatReaches(all, () => means.resolve(id, 'hard', layout).units, tables);
    return { ...crews, units, radiusM: Math.max(radiusM, ...units.map((u) => Math.hypot(u.x, u.y))),
      threatPoints: threatPoints(units, level, tables) };
  };
  return { ...means, resolve };
}

/** A company of light carriers comes with its tank: here it takes the place of one of them, and the force keeps its size. */
function withOneThatReaches(units, larger, tables) {
  const rolls = rolling({ units }, tables).units;
  if (!rolls.length || rolls.some((u) => reachesFar(u, tables))) return units;
  const [tank] = larger().filter((u) => reachesFar(u, tables));
  return tank ? [...units.filter((u) => u !== rolls.at(-1)), tank] : units;
}
