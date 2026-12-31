/** The defences and the way in, which answer each other: the players turn away from what fires, and what fires waits on their way. */

import { headingTo } from '../core/geo.js';
import { angleBetween } from './geometry.js';
import { kindOfSlot } from './names.js';

/** From the way in, seen from the objective: further round, a site is on the flank or behind. */
const IN_FRONT_DEG = 90;
const TURNS_TO_TRY = 3;

/** The first flight of the players whose way comes over the objective: the others come by it too. */
export const firstOnItsWay = (flights) => flights.find((f) => f.part === 'main' && (!f.fixed || f.fixed.isOver));

/** The slots of the short range that the way in leaves on its flank, or behind the objective: a missile there guards nothing. */
function leftAside(objective, groups, way) {
  // before friends who face the enemy, it stands behind the line of contact, wherever the players come from
  if (objective.friends || !way) return [];
  const awayDeg = ({ units }) => angleBetween(headingTo(objective, units[0]), way.arrivalDeg);
  return groups.filter((plan) => kindOfSlot(plan.slot) === 'short' && awayDeg(plan) > IN_FRONT_DEG).map(({ slot }) => slot);
}

/**
 * When the way that the players find leaves the short range aside, the defences are placed again around that way, and the players look for
 * theirs again. What no turn puts in front of them is not placed: it is then among what finds no place, and that is said.
 * @template {{ forces: { groups: object[] }, routed: { flights: object[] } }} Drawn
 * @param {{ objective: object, approach: object }} goal
 * @param {(goal: object, leftOut: string[]) => Drawn} defended  the defences and the ways for an approach, without the slots left out
 * @returns {Drawn}
 */
export function onTheWayIn(goal, defended) {
  let drawn = defended(goal, []);
  const flown = () => firstOnItsWay(drawn.routed.flights)?.route;
  const aside = () => leftAside(goal.objective, drawn.forces.groups, flown());
  for (let i = 0; i < TURNS_TO_TRY && aside().length; i++) drawn = defended({ ...goal, approach: flown() }, []);
  const leftOut = aside();
  return leftOut.length ? defended(goal, leftOut) : drawn;
}
