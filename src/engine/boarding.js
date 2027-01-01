/** What is written for men who are taken somewhere: the squads that wait, and who takes each of them, by the sentence or by the AI. */

import { distance, headingTo, offset } from '../core/geo.js';
import { carriedBy } from '../core/carriage.js';
import { ARRIVED, LOW, RECIPE, SHORT_M, WAIT_M, marksIn, wordsOf } from '../core/ops/transport.js';
import { recipeOf, startValues, thereValues } from '../core/triggers/recipes.js';
import { roundM } from './geometry.js';
import { MARK_RADIUS_M } from './landing.js';
import { enoughOf } from './lift.js';
import { pieceOf } from './templates.js';
import { whyMen } from './why.js';

const placeOf = ({ x, y }) => ({ x: roundM(x), y: roundM(y) });
const isCarrying = (flight) => Boolean(flight.lift);

/**
 * What the crews of each flight read on their map: one mark where their men wait, one where these get off, with a number from the second
 * flight on. The same words as those of « Carry troops » placed by hand. With several flights, each message says which drop-off it is
 * about: the men of one are not the whole mission.
 * @returns {Map<string, object>} the words of the sentence, by the slot of the flight
 */
export function wordsFor({ state, tables, order: { lang } }, flights) {
  const marks = marksIn({ tables, state }), carriers = flights.filter(isCarrying);
  return new Map(carriers.map(({ slot }) => {
    const words = wordsOf(tables, marks, lang);
    [words.fromMark, words.toMark].forEach((mark) => marks.add(mark));
    return [slot, carriers.length > 1 ? { ...words, ...thereValues(tables, RECIPE, lang, words.toMark) } : words];
  }));
}

/** What a point of the route of a carrier is called: the names of the two marks, and nothing that an attack would be read in. */
export const nameOfStop = ({ fromMark, toMark }, { name }, i) =>
  ({ PICK: fromMark.toUpperCase(), OBJ: toMark.toUpperCase(), IP: `WP${i}` })[name] ?? name;

/** A flight of the AI comes low to where it lands, its point short of the place: as in the mission where DCS was seen to do it. */
export const shortOf = (place, from) => ({ altM: LOW.altM, altRef: LOW.altRef,
  pos: placeOf(distance(place, from) > 2 * SHORT_M ? offset(place, headingTo(place, from), SHORT_M) : place) });

/**
 * The squads that wait, as one site: those that were there stay as they are.
 * @returns {Map<string, (string|number)[]>} the groups of each flight, by its slot
 */
export function writeMen({ world, scene, push, nameFor }, flights) {
  const { pickup } = scene.objective, { side } = world.order, country = world.mission.countryOf(side);
  const isNew = pickup.zones.some(({ squads }) => squads.some(({ groupId }) => groupId === undefined));
  const site = isNew ? nameFor('pickup') : null;
  let n = 0;
  return new Map(flights.filter(isCarrying).map((flight) => {
    const { squads } = pickup.zones.find(({ slot }) => slot === flight.slot);
    return [flight.slot, squads.map(({ groupId, units }) => {
      if (groupId !== undefined) return groupId;
      n += 1;
      const meta = { source: 'generated', role: 'friendly', slot: 'pickup', site, why: whyMen(world, scene, flight) };
      const at = push('add_group', { side, country, name: n > 1 ? `${site}-${n}` : site, pos: placeOf(units[0]),
        units: units.map(pieceOf), meta });
      return `$${at}.groupId`;
    })];
  }));
}

/** The sentence « Carry troops » for a flight of players: what it says and what it does is written there, and nowhere else. */
function bySentence({ world: { tables, order: { lang, side } }, scene, push }, { groupId, troops, words, pickup, drop }) {
  const recipe = recipeOf(tables, RECIPE), enough = enoughOf(troops.length);
  const values = { ...words, flightId: groupId, troops, to: placeOf(drop), from: placeOf(pickup), side, radiusM: MARK_RADIUS_M,
    beforeS: scene.story.byS, ...(enough < troops.length && { enough }) };
  return `$${push('add_trigger', { recipe: RECIPE, name: recipe.title[lang], values })}.sentenceId`;
}

/**
 * The sentence that counts those whom the AI puts down, and that puts the same mark on the map. `carriers`: how many flights take men; with
 * several, its message says which drop-off it is about.
 */
function byArrival({ world: { tables, order: { lang, side } }, scene, push }, { troops, words: { toMark }, drop }, carriers) {
  const enough = enoughOf(troops.length), there = carriers > 1 ? thereValues(tables, ARRIVED, lang, toMark) : {};
  const values = { ...startValues(tables, ARRIVED, lang), ...there, toMark, troops, to: placeOf(drop), distanceM: MARK_RADIUS_M, side,
    beforeS: scene.story.byS, ...(enough < troops.length && { enough }) };
  return `$${push('add_trigger', { recipe: ARRIVED, name: recipeOf(tables, ARRIVED).title[lang], values })}.sentenceId`;
}

/** What a flight that keeps its own route takes and where, by the orders that its author gave it: that is what can be counted. */
function asOrdered({ world: { state, tables } }, { id }) {
  const own = carriedBy(state, tables, id).find(({ how, to, troops }) => how === 'ai' && to && troops.length);
  return own && { troops: own.troops, drop: own.to };
}

/** The orders of a flight of the AI, and those of the men who wait for it. */
function byOrders({ push }, { groupId, troops, route, pickup, drop }) {
  const stopAt = (name) => route.points.findIndex((p) => p.name === name);
  troops.forEach((men) => push('add_task', { groupId: men, index: 0, task: 'waitForTransport',
    params: { pos: placeOf(pickup), radiusM: WAIT_M }, touch: false }));
  [['PICK', 'pickUp', pickup], ['OBJ', 'dropOff', drop]].forEach(([name, task, place]) => push('add_task', {
    groupId, index: stopAt(name), task, params: { groupIds: troops, pos: placeOf(place) }, touch: false }));
}

/**
 * Who takes whom: once every flight and every squad has its number.
 * @param {{ [slot: string]: { ref?: number|string } }} written the group of each flight whose route is ours
 * @returns {object} what the notes keep of it: the sentences, which the next draw takes away, the places, the hour and the loads
 */
export function writeCarriages(context, flights, { written, men, words }) {
  const { scene, forFlight } = context, { objective, story } = scene;
  const at = (marks, slot) => marks.find((mark) => mark.slot === slot);
  const sentences = [], loads = [], carriers = flights.filter(isCarrying);
  carriers.forEach((flight) => forFlight(flight, () => {
    const { slot, crew, group, lift, route } = flight, groupId = written[slot].ref ?? group.id, troops = men.get(slot);
    const marks = { pickup: at(objective.pickup.zones, slot), drop: at(objective.marks, slot) };
    const all = { groupId, troops, route, words: words.get(slot), ...marks };
    // the route of somebody else is his: he gives the orders on it
    const isOurRoute = written[slot].ref !== undefined, told = crew !== 'ai' || isOurRoute ? {} : asOrdered(context, group);
    if (crew !== 'ai') sentences.push(bySentence(context, all));
    else if (isOurRoute) byOrders(context, all);
    if (crew === 'ai' && told) sentences.push(byArrival(context, { ...all, ...told }, carriers.length));
    loads.push({ groupId, men: lift.men, groups: troops.length, come: lift.come, trips: lift.trips, enough: enoughOf(troops.length) });
  }));
  const { x, y } = objective.pickup, late = context.late?.comesS;
  return { sentences, pickup: placeOf({ x, y }), drop: placeOf(objective), byS: story.byS, loads,
    ...(late !== undefined && { lateS: late }) };
}
