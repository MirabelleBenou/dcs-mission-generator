/** What the players should keep out of: one way to say whether a site counts and how far it reaches, for the generator and the checks. */

import { distance, entryInCircle, lengthInCircle } from './geo.js';
import { rangeOf, threatPoints } from './budget.js';
import { BRUSH_M, SHORT_ARM_M } from './limits.js';

/** Does this range shape a route, or is it only met on the objective? */
export const isLongArm = (rangeM) => rangeM > SHORT_ARM_M;

/**
 * The circle that a site covers: the range of its weapons, from its outermost piece.
 * @param {{ x: number, y: number, rangeM: number, radiusM?: number }} site
 * @returns {{ x: number, y: number, reachM: number }}
 */
export const circleOf = ({ x, y, rangeM, radiusM = 0 }) => ({ x, y, reachM: rangeM + radiusM });

/** Is this point in the circle, or less than a margin from it? */
export const covers = (circle, point, marginM = 0) => distance(circle, point) < circle.reachM + marginM;

/** From this long after the hunters are on station, a site that they hunt no longer counts for those who come behind them. */
export const SILENT_AFTER_S = 60;

/**
 * The hour at which somebody first comes within a circle, at an even pace between the points of his way; Infinity when he never does.
 * @param {{ x: number, y: number, etaS: number }[]} way
 * @param {{ x: number, y: number, reachM: number }} circle
 */
export function entersAtS(way, circle) {
  for (let i = 1; i < way.length; i++) {
    const [a, b] = [way[i - 1], way[i]],
      metres = entryInCircle(a, b, circle, circle.reachM);
    if (metres !== null) return a.etaS + (metres ? (b.etaS - a.etaS) * metres / distance(a, b) : 0);
  }
  return Infinity;
}

/** From where a group is to its outermost unit. */
export const radiusOf = (group) => Math.max(0, ...group.units.map((u) => distance(u, group)));

/**
 * What a group of the mission is worth against the players. A template notes what it costs on its first group; once somebody changed one of
 * its groups (`isAsPlaced` false), each counts for its units.
 */
export function threatOf(group, isAsPlaced, tables) {
  const isNoted = isAsPlaced && typeof group.meta.threatPoints === 'number';
  const points = isNoted ? group.meta.threatPoints : threatPoints(group.units, levelOf(group, tables), tables);
  return { id: group.id, x: group.x, y: group.y, radiusM: radiusOf(group), rangeM: rangeOf(group.units, tables), points };
}

/** The level that its crews stand for, from their skill. */
export function levelOf(group, { templates: { skills } }) {
  const skill = group.units[0] && group.units[0].skill;
  return Object.keys(skills).find((level) => skills[level] === skill) || 'normal';
}

/**
 * How much of a way is under fire, all told (`underFireM`) and where a detour could help (`avoidableM`), with the leg that suffers most:
 * nobody can keep out of what covers the objective itself while he attacks it.
 * @param {{ from: object, to: object, isAttack: boolean }[]} legs  `isAttack`: the leg to the objective, and the one that leaves it
 * @param {{ x: number, y: number, reachM: number }[]} circles
 * @param {{ x: number, y: number } | null} objective
 */
export function underFire(legs, circles, objective) {
  let [underFireM, avoidableM, worst] = [0, 0, null];
  legs.forEach((leg, index) => {
    let [longest, avoidable] = [0, 0];
    circles.forEach((circle) => {
      const metres = lengthInCircle(leg.from, leg.to, circle, circle.reachM);
      longest = Math.max(longest, metres);
      if (leg.isAttack && objective && covers(circle, objective)) return;
      avoidable = Math.max(avoidable, metres);
      if (metres > BRUSH_M && (!worst || metres > worst.metres)) worst = { index, metres, circle };
    });
    underFireM += longest;
    avoidableM += avoidable;
  });
  return { underFireM, avoidableM, worst };
}
