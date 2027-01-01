/**
 * What must be said of « a fight waits for the players » when the mission changed since, or when somebody chose two forces that will not
 * fight as he thinks.
 */
import { distance } from '../geo.js';
import { groupById } from '../views.js';
import { meetsAtS } from './hours.js';
import { sentencesOf } from './ours.js';

/** Two forces this near are there for each other. */
export const FACING_M = 15000;
/** Nearer than this, they fire as soon as they wake, and it is soon over. */
const TOO_NEAR_M = 1000;
/** Less than this, and the flight is there in time all the same. */
const LEAST_SOONER_S = 60;
/** The way of a force is looked at in so many places between two of its points. */
const PLACES_IN_A_LEG = 12;

const refOf = ({ id }) => ({ kind: 'group', id });

/** How far apart two forces are as the mission starts, from the one of each that is the nearest to the other. */
const apartM = (a, b) => Math.min(...a.units.flatMap((unit) => b.units.map((other) => distance(unit, other))));

/** The places that a force goes by. */
const wayOf = ({ x, y, route }) => [
  { x, y },
  ...route.slice(1).flatMap((to, i) => Array.from({ length: PLACES_IN_A_LEG }, (_, k) => {
    const share = (k + 1) / PLACES_IN_A_LEG, from = route[i];
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
  })),
];

/** The nearest that two forces may come to each other, by their routes. */
const nearestM = (a, b) => Math.min(apartM(a, b), ...wayOf(a).flatMap((place) => wayOf(b).map((other) => distance(place, other))));

const isOfBoth = ({ values: { groupId, otherId } }, ids) => ids.includes(groupId) && ids.includes(otherId);

/**
 * FORCES_OF_ONE_SIDE: one of them has changed sides. WATCHED_IS_FOE: the flight that it waits for is not of its side. FORCE_LATER: a force
 * is not there yet when they are put to sleep. FORCES_TOO_NEAR, FORCES_TOO_FAR: `distanceM`. FIGHT_TWICE: another sentence, `name`, holds
 * the same two: whichever comes true first wakes them. WAKES_WITHOUT: those that are enough from an hour on have come when that hour is
 * there, and the flight that is waited for is only near `minutes` later.
 * @param {object} state
 * @param {import('./sentences.js').Sentence} sentence whose groups are all there
 * @param {object} tables
 * @returns {{ code: string, params: object, refs: { kind: string, id: number }[] }[]}
 */
export function ofFight(state, { id, recipe, values }, tables) {
  if (recipe !== 'fightWaits') return [];
  const ids = [values.groupId, values.otherId], forces = ids.map((one) => groupById(state, one)), [a, b] = forces, found = [];
  const say = (code, refs, params = {}) => found.push({ code, params, refs: refs.map(refOf) });
  const watched = [...(values.flights ?? []), ...(values.others ?? [])].map((one) => groupById(state, one));
  const strangers = watched.filter(({ side }) => side !== values.side);
  const late = forces.filter(({ lateActivation }) => lateActivation);
  const twin = sentencesOf(state, tables).find((one) => one.id !== id && one.recipe === recipe && isOfBoth(one, ids));
  if (strangers.length) say('WATCHED_IS_FOE', strangers, { flight: strangers[0].name });
  if (late.length) say('FORCE_LATER', late);
  if (twin) say('FIGHT_TWICE', forces, { name: twin.name });
  if (a.side === b.side) say('FORCES_OF_ONE_SIDE', forces);
  else if (apartM(a, b) < TOO_NEAR_M) say('FORCES_TOO_NEAR', forces, { distanceM: apartM(a, b) });
  else if (nearestM(a, b) > FACING_M) say('FORCES_TOO_FAR', forces, { distanceM: nearestM(a, b) });
  const soonS = soonerS(state, values, watched), [awaited] = watched;
  if (soonS !== null)
    say('WAKES_WITHOUT', [awaited], { flight: awaited.name, flightId: awaited.id, minutes: Math.round(soonS / 60) });
  return found;
}

/** How long before the first flight that is waited for the others wake two forces, by the routes; null when they do not come first. */
function soonerS(state, { groupId, distanceM, flights = [], others = [], othersAfterS, othersM }, watched) {
  if (!others.length || watched.some(({ route }) => route.length < 2)) return null;
  const { x, y } = groupById(state, groupId), there = [{ x, y, etaS: 0 }];
  const firstS = (some, withinM) => Math.min(...some.map((flight) => meetsAtS(flight, there, withinM)));
  const [its, theirs] = [watched.slice(0, flights.length), watched.slice(flights.length)];
  const soonS = firstS(its, distanceM) - Math.max(othersAfterS, firstS(theirs, othersM));
  return Number.isFinite(soonS) && soonS >= LEAST_SOONER_S ? soonS : null;
}
