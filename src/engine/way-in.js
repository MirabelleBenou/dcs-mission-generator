/** The defences and the way in, which answer each other: the players turn away from what fires, and what fires waits on their way. */

import { headingTo } from '../core/geo.js';
import { BRUSH_M } from '../core/limits.js';
import { circleOf, isLongArm, underFire } from '../core/threats.js';
import { angleBetween } from './geometry.js';
import { kindOfSlot } from './names.js';

/** From the way in, seen from the objective: further round, a site is on the flank or behind. */
const IN_FRONT_DEG = 90;
const TURNS_TO_TRY = 3;
/** What fires on the way of men who are taken somewhere is moved, or left out, one after the other: so many times at most. */
const MOST_MOVED = 8;
/** A site of missiles was turned to the initial point of before: this much off the one that is flown, it looks elsewhere. */
const LOOKS_ELSEWHERE_DEG = 60;

/** The first flight of the players whose way comes over the objective: the others come by it too. */
export const firstOnItsWay = (flights) => flights.find((f) => f.part === 'main' && (!f.fixed || f.fixed.isOver));

/**
 * The slots of the short range that the way in leaves on its flank, or behind the objective: a missile there guards nothing.
 * A column is met further on when the way is longer: it is seen from there.
 */
function leftAside(objective, groups, way) {
  // before friends who face the enemy, it stands behind the line of contact, wherever the players come from
  // nor beside the way of men who are taken somewhere: there, it is on a flank on purpose
  if (objective.friends || objective.pickup || !way) return [];
  const awayDeg = ({ units }) => angleBetween(headingTo(objective, units[0]), way.arrivalDeg);
  return groups.filter((plan) => kindOfSlot(plan.slot) === 'short' && awayDeg(plan) > IN_FRONT_DEG).map(({ slot }) => slot);
}

/** The ways of those who take men somewhere, and the slot of what fires on them the longest: nobody goes through it with men aboard. */
function firesOnThem({ objective }, { forces: { groups }, routed: { flights } }) {
  const ways = objective.pickup ? flights.filter((f) => f.lift && !f.fixed).map(({ route: { points } }) => points) : [];
  const legs = ways.flatMap((points) => points.slice(1).map((to, i) => ({ from: points[i], to })));
  const metres = ({ x, y, radiusM, template }) => underFire(legs, [circleOf({ x, y, radiusM, rangeM: template.rangeM })], null).underFireM;
  const [worst] = groups.filter(({ template, slot }) => template?.rangeM && slot !== 'friendly')
    .map((plan) => ({ slot: plan.slot, metres: metres(plan) })).filter((one) => one.metres > BRUSH_M).sort((a, b) => b.metres - a.metres);
  return worst ? { slot: worst.slot, ways } : null;
}

/**
 * What the ways of these men do not go round is placed again, off the ways that they found; what still fires on them then is not placed,
 * and that is said.
 */
function offTheirWay(goal, drawn, defended) {
  const off = { slots: [], ways: [] }, leftOut = [];
  let now = drawn;
  for (let i = 0, met = firesOnThem(goal, now); met && i < MOST_MOVED; i++, met = firesOnThem(goal, now)) {
    if (off.slots.includes(met.slot)) leftOut.push(met.slot);
    else off.slots.push(met.slot);
    off.ways = [...off.ways, ...met.ways];
    now = defended({ ...goal, off: { ...off } }, leftOut);
  }
  return now;
}

/** Does a site of missiles look elsewhere than to where the players come from? */
const looksElsewhere = (groups, faced, way) => Boolean(way) && groups.some(({ template, units: [first] }) => isLongArm(template?.rangeM)
  && angleBetween(headingTo(first, faced.ip), headingTo(first, way.ip)) > LOOKS_ELSEWHERE_DEG);

/**
 * When the way that the players find leaves the short range aside, or comes where no site looks, the defences are placed again around that
 * way, and the players look for theirs again. What no turn puts in front of them is not placed: it is then among what finds no place, and
 * that is said.
 * @template {{ forces: { groups: object[] }, met: { objective: object }, routed: { flights: object[] } }} Drawn  `met`: where the players
 *   find the objective
 * @param {{ objective: object, approach: object }} goal
 * @param {(goal: object, leftOut: string[]) => Drawn} defended  the defences and the ways for an approach, without the slots left out
 * @returns {Drawn}
 */
export function onTheWayIn(goal, defended) {
  let drawn = defended(goal, []), { approach } = goal;
  const flown = () => firstOnItsWay(drawn.routed.flights)?.route;
  const aside = () => leftAside(drawn.met.objective, drawn.forces.groups, flown());
  for (let i = 0; i < TURNS_TO_TRY && (aside().length || looksElsewhere(drawn.forces.groups, approach, flown())); i++) {
    approach = flown();
    drawn = defended({ ...goal, approach }, []);
  }
  const leftOut = aside();
  if (leftOut.length) return defended(goal, leftOut);
  return offTheirWay({ ...goal, approach }, drawn, defended);
}
