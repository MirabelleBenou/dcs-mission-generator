/** The defences and the way in, which answer each other: the players turn away from what fires, and what fires waits on their way. */

import { headingTo } from '../core/geo.js';
import { BRUSH_M } from '../core/limits.js';
import { circleOf, isLongArm, underFire } from '../core/threats.js';
import { angleBetween } from './geometry.js';
import { kindOfSlot } from './names.js';

/** From the way in, seen from the objective: further round, a site is on the flank or behind. */
const IN_FRONT_DEG = 90;
const TURNS_TO_TRY = 3;
/** Of what fires on the way of men who are taken somewhere, so many at most are left out, one after the other. */
const MOST_LEFT_OUT = 4;
/** A site of missiles was turned to the initial point of before: this much off the one that is flown, it looks elsewhere. */
const LOOKS_ELSEWHERE_DEG = 60;

/** The first flight of the players whose way comes over the objective: the others come by it too. */
export const firstOnItsWay = (flights) => flights.find((f) => f.part === 'main' && (!f.fixed || f.fixed.isOver));

/** The slots of the short range that the way in leaves on its flank, or behind the objective: a missile there guards nothing. */
function leftAside(objective, groups, way) {
  // before friends who face the enemy, it stands behind the line of contact, wherever the players come from
  // nor beside the way of men who are taken somewhere: there, it is on a flank on purpose
  if (objective.friends || objective.pickup || !way) return [];
  const awayDeg = ({ units }) => angleBetween(headingTo(objective, units[0]), way.arrivalDeg);
  return groups.filter((plan) => kindOfSlot(plan.slot) === 'short' && awayDeg(plan) > IN_FRONT_DEG).map(({ slot }) => slot);
}

/** What no way goes round: the men are not taken through it, it is not there. The worst one alone, for the others may do without it. */
function onTheirWay({ objective }, groups, flights) {
  if (!objective.pickup) return [];
  const legs = flights.filter((f) => f.lift && !f.fixed).flatMap(({ route: { points } }) => points.slice(1).map((to, i) => ({ from: points[i], to })));
  const metres = ({ x, y, radiusM, template }) => underFire(legs, [circleOf({ x, y, radiusM, rangeM: template.rangeM })], null).underFireM;
  const met = groups.filter(({ template, slot }) => template?.rangeM && slot !== 'friendly').map((plan) => ({ slot: plan.slot, m: metres(plan) }))
    .filter(({ m }) => m > BRUSH_M).sort((a, b) => b.m - a.m);
  return met.slice(0, 1).map(({ slot }) => slot);
}

/** Does a site of missiles look elsewhere than to where the players come from? */
const looksElsewhere = (groups, faced, way) => Boolean(way) && groups.some(({ template, units: [first] }) => isLongArm(template?.rangeM)
  && angleBetween(headingTo(first, faced.ip), headingTo(first, way.ip)) > LOOKS_ELSEWHERE_DEG);

/**
 * When the way that the players find leaves the short range aside, or comes where no site looks, the defences are placed again around that
 * way, and the players look for theirs again. What no turn puts in front of them is not placed: it is then among what finds no place, and
 * that is said.
 * @template {{ forces: { groups: object[] }, routed: { flights: object[] } }} Drawn
 * @param {{ objective: object, approach: object }} goal
 * @param {(goal: object, leftOut: string[]) => Drawn} defended  the defences and the ways for an approach, without the slots left out
 * @returns {Drawn}
 */
export function onTheWayIn(goal, defended) {
  let drawn = defended(goal, []), { approach } = goal;
  const flown = () => firstOnItsWay(drawn.routed.flights)?.route;
  const aside = () => leftAside(goal.objective, drawn.forces.groups, flown());
  for (let i = 0; i < TURNS_TO_TRY && (aside().length || looksElsewhere(drawn.forces.groups, approach, flown())); i++) {
    approach = flown();
    drawn = defended({ ...goal, approach }, []);
  }
  const leftOut = aside();
  if (leftOut.length) return defended(goal, leftOut);
  for (let out = onTheirWay(goal, drawn.forces.groups, drawn.routed.flights); out.length && leftOut.length < MOST_LEFT_OUT;
    out = onTheirWay(goal, drawn.forces.groups, drawn.routed.flights)) {
    leftOut.push(...out);
    drawn = defended({ ...goal, approach }, leftOut);
  }
  return drawn;
}
