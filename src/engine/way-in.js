/** The defences and the way in, which answer each other: the players turn away from what fires, and what fires waits on their way. */

import { headingTo } from '../core/geo.js';
import { isLongArm } from '../core/threats.js';
import { angleBetween } from './geometry.js';
import { kindOfSlot } from './names.js';

/** From the way in, seen from the objective: further round, a site is on the flank or behind. */
const IN_FRONT_DEG = 90;
const TURNS_TO_TRY = 3;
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
  if (objective.friends || !way) return [];
  const awayDeg = ({ units }) => angleBetween(headingTo(objective, units[0]), way.arrivalDeg);
  return groups.filter((plan) => kindOfSlot(plan.slot) === 'short' && awayDeg(plan) > IN_FRONT_DEG).map(({ slot }) => slot);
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
  return leftOut.length ? defended(goal, leftOut) : drawn;
}
