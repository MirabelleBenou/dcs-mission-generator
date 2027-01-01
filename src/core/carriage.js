/**
 * Who takes whom where: a flight of the AI that has orders to take a group aboard, or a sentence of the triggers for one of players. Only
 * what the mission says is read, whoever wrote it.
 *
 * @typedef {{ how: 'ai' | 'sentence', flightId: number, troops: number[], from: { x: number, y: number } | null,
 *   to: { x: number, y: number } | null, sentenceId?: number, hours?: { fromS: number | null, toS: number | null } }} Carriage  `troops`:
 *   the groups that it takes, this one among them; `hours`: when a flight of the AI has its wheels on the ground at each place
 */
import { distance } from './geo.js';
import { groupById, groups, tasksAt } from './views.js';
import { stopOfAi } from './transport.js';
import { memo } from './walk.js';
import { sentencesOf } from './triggers/ours.js';
import { fromZoneOfValues } from './triggers/recipes.js';

const isThere = (state) => (id) => groupById(state, id) !== undefined;

/** What the sentences carry. */
const bySentence = (state, tables) =>
  sentencesOf(state, tables)
    .filter(({ recipe, values }) => recipe === 'troopsCarried' && [values.flightId, ...values.troops].every(isThere(state)))
    .map(({ id, values, made }) => {
      const { x, y } = fromZoneOfValues(state, values, made);
      return { how: 'sentence', sentenceId: id, flightId: values.flightId, troops: values.troops, from: { x, y }, to: values.to };
    });

/** A point of a route that is this close to a place is there for it. */
export const AT_STOP_M = 1000;

/**
 * The stops of a flight of the AI for the men that it takes, each with the hour at which its wheels touch the ground. The hours of its
 * route count neither its approach nor its time on the ground: every stop makes the next ones later by so much, up to a point whose hour is
 * fixed, which is the one that the flight keeps. No hour where it starts, nor for a place that is far from the point: nobody knows how long
 * it takes from there.
 */
function stopsOf(state, { id, route }) {
  let lateS = 0;
  return route.flatMap((point, index) => {
    if (point.timeLocked) lateS = 0;
    return tasksAt(state, id, index)
      .filter(({ task }) => task === 'pickUp' || task === 'dropOff')
      .map(({ task, params }) => {
        const men = params.groupIds.flatMap((group) => groupById(state, group)?.units ?? []).length,
          { approachS, groundS } = stopOfAi(task, men),
          isKnown = point.etaS > 0 && distance(point, params.pos) < AT_STOP_M,
          atS = isKnown ? point.etaS + lateS + approachS : null;
        lateS += approachS + groundS;
        return { task, params, atS };
      });
  });
}

/** What the flights of the AI are told. @type {(state: object) => Carriage[]} */
export const liftsOfAi = memo((state) =>
  groups(state)
    .filter(({ category }) => category === 'helicopter')
    .flatMap((flight) => {
      const all = stopsOf(state, flight),
        find = (job) => all.filter(({ task }) => task === job);
      return find('pickUp').map(({ params, atS }) => {
        const drop = find('dropOff').find(({ params: { groupIds } }) => groupIds.some((group) => params.groupIds.includes(group)));
        return {
          ...{ how: 'ai', flightId: flight.id, troops: params.groupIds.filter(isThere(state)) },
          ...{ from: params.pos, to: drop?.params.pos ?? null, hours: { fromS: atS, toS: drop?.atS ?? null } },
        };
      });
    }),
);

/** How many aircraft of a flight go: all of them, or those that the order of the draw expected, while it still takes as many groups. */
export function crewsOf({ meta }, { id, units }, count) {
  const load = [meta.generator?.summary?.lift?.loads ?? []].flat().find((one) => one?.groupId === id && one.groups === count);
  return Number.isInteger(load?.come) && load.come > 0 ? Math.min(load.come, units.length) : units.length;
}

/** Everything that is carried in the mission. @returns {Carriage[]} */
export const carriages = (state, tables) => [...bySentence(state, tables), ...liftsOfAi(state)];

/** How a group is carried, or undefined. */
export const carriageOf = (state, tables, groupId) => carriages(state, tables).find(({ troops }) => troops.includes(groupId));

/** What a flight carries. */
export const carriedBy = (state, tables, flightId) => carriages(state, tables).filter((one) => one.flightId === flightId);
