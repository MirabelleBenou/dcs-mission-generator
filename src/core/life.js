/**
 * What is there for the eye alone: parked aircraft, tents, crates, and whatever else gives life to a base. It carries `source: 'life'` in
 * the notes, and a name of its own, by which it is still known once the DCS editor has thrown our notes away.
 */
import { problemWith } from './schema.js';
import { siteKey } from './locks.js';
import { referencesTo } from './references.js';
import { groups } from './views.js';

export const LIFE_LEVELS = ['light', 'normal', 'rich'];
/** In the order in which they are put: what is left of the ceiling goes to the next. */
export const LIFE_KINDS = ['stands', 'decks', 'pads', 'traffic', 'battles', 'radio'];
/** The bases of the players, those of a side that somebody uses, or those that were shown. */
export const LIFE_PLACES = ['players', 'side', 'chosen'];

const ID = { type: 'integer', minimum: 1 };
/** What is asked of it. `chosen`: airfields by their id, pads and ships by that of their unit. */
export const LIFE_ASKED = {
  type: 'object',
  properties: {
    level: { enum: LIFE_LEVELS },
    kinds: { type: 'array', items: { enum: LIFE_KINDS } },
    where: { enum: LIFE_PLACES },
    chosen: {
      type: 'array',
      items: { type: 'object', properties: { airbaseId: ID, padId: ID, shipId: ID }, additionalProperties: false },
    },
    side: { enum: ['blue', 'red'] }, // of a base that is nobody's
    keepFree: { type: 'integer', minimum: 0, maximum: 99 },
    radioLang: { enum: ['en', 'fr'] },
    seed: { type: 'string' },
  },
  required: ['level', 'kinds', 'where', 'seed'],
  additionalProperties: false,
};
/** The same in an order of the generator: what is not said is as usual, and the seed is that of the order. */
export const LIFE_ORDER = { ...LIFE_ASKED, required: [] };
/** What is asked when nobody says more. The kinds are those that the page has. */
export const usualLife = (kinds) => ({ level: 'normal', kinds, where: 'players' });
const HOW_MANY = { type: 'integer', minimum: 0 };
export const LIFE_COUNT = {
  type: 'object',
  properties: { statics: HOW_MANY, flights: HOW_MANY, bases: HOW_MANY, ships: HOW_MANY },
  required: ['statics', 'flights', 'bases', 'ships'],
  additionalProperties: false,
};
const LIFE = {
  type: 'object',
  properties: { asked: LIFE_ASKED, count: LIFE_COUNT },
  required: ['asked', 'count'],
  additionalProperties: false,
};

/** What was asked the last time and what came of it, or null. It may come from a file: what does not hold is none. */
export const lifeOf = ({ meta: { life } }) => (life && !problemWith(LIFE, life) ? life : null);

const NAMED = /^(AMB-\d{2,})-\d{2,}$/;
/** The name of a piece: the code of its base, then its number there. */
export const lifeName = (site, n) => `${site}-${String(n).padStart(2, '0')}`;
export const lifeSite = (n) => `AMB-${String(n).padStart(2, '0')}`;

/** @param {import('./views.js').GroupView} group */
export const isLife = ({ name, meta }) => meta?.source === 'life' || (meta?.source === undefined && NAMED.test(name));

/** The code of the base that a piece belongs to. */
export const siteOfLife = ({ name, meta }) => meta?.site ?? NAMED.exec(name)?.[1] ?? name;

/**
 * The pieces that stay when the life is drawn again or taken away, each with its scene, which is one thing.
 * `named`: those that something of the mission names, and those whose padlock is on; `touched`: those that somebody took in hand.
 * @returns {{ gone: object[], held: object[], touched: object[] }} views of groups
 */
export function sortLife(state) {
  const all = groups(state).filter(isLife), notes = state.meta.groups, sceneOf = ({ id }) => siteKey(notes, id);
  const cited = new Set(all.length ? citedAmong(state, all) : []);
  const scenes = (isOne) => new Set(all.filter(isOne).map(sceneOf));
  const held = scenes(({ id, meta }) => meta?.locked || cited.has(id)), touched = scenes(({ meta }) => meta?.touched);
  const sorted = { gone: [], held: [], touched: [] };
  for (const group of all) sorted[held.has(sceneOf(group)) ? 'held' : touched.has(sceneOf(group)) ? 'touched' : 'gone'].push(group);
  return sorted;
}

/** Those that a trigger, a task, a link or the objective names: taking them away would break something that somebody wrote. */
function citedAmong(state, all) {
  const refs = all.map(({ id }) => ({ kind: 'group', id }));
  if (!referencesTo(state, refs).some(({ breaks, by }) => breaks || by.kind === 'objective')) return [];
  return refs.filter((ref) => referencesTo(state, [ref]).some(({ breaks, by }) => (breaks || by.kind === 'objective')
    && !(by.kind === 'group' && refs.some(({ id }) => id === by.id)))).map(({ id }) => id);
}
