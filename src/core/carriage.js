/**
 * Who takes whom where: a flight of the AI that has orders to take a group aboard, or a sentence of the triggers for one of players. Only
 * what the mission says is read, whoever wrote it.
 *
 * @typedef {{ how: 'ai' | 'sentence', flightId: number, troops: number[], from: { x: number, y: number } | null,
 *   to: { x: number, y: number } | null, sentenceId?: number }} Carriage  `troops`: the groups that it takes, this one among them
 */
import { groupById, groups, tasksAt } from './views.js';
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

/** What the flights of the AI are told. */
const told = memo((state) =>
  groups(state)
    .filter(({ category }) => category === 'helicopter')
    .flatMap(({ id, route }) => {
      const all = route.flatMap((_, index) => tasksAt(state, id, index)),
        find = (job) => all.filter(({ task }) => task === job);
      return find('pickUp').map(({ params }) => {
        const drop = find('dropOff').find(({ params: { groupIds } }) => groupIds.some((group) => params.groupIds.includes(group)));
        return { how: 'ai', flightId: id, troops: params.groupIds.filter(isThere(state)), from: params.pos, to: drop?.params.pos ?? null };
      });
    }),
);

/** Everything that is carried in the mission. @returns {Carriage[]} */
export const carriages = (state, tables) => [...bySentence(state, tables), ...told(state)];

/** How a group is carried, or undefined. */
export const carriageOf = (state, tables, groupId) => carriages(state, tables).find(({ troops }) => troops.includes(groupId));

/** What a flight carries. */
export const carriedBy = (state, tables, flightId) => carriages(state, tables).filter((one) => one.flightId === flightId);
