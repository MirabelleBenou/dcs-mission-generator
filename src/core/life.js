/**
 * What is there for the eye alone: parked aircraft, tents, crates, and whatever else gives life to a base. It carries `source: 'life'` in
 * the notes, and a name of its own, by which it is still known once the DCS editor has thrown our notes away.
 */
import { problemWith } from './schema.js';
import { heldGroups, siteKey } from './locks.js';
import { referencesTo } from './references.js';
import { isAircraft } from './kinds.js';
import { endsAt } from './landing-stands.js';
import { groupById, groups } from './views.js';
import { distance } from './geo.js';

export const LIFE_LEVELS = ['light', 'normal', 'rich'];
/** In the order in which they are shown, and that in which they are put, but for what moves, which comes first. */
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
    foe: { type: 'string', minLength: 1 }, // the country that fights far away, where the mission has no enemy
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
/** What could not be done, as codes: the screen writes the sentence. */
export const LIFE_TOLD = {
  type: 'array',
  items: {
    type: 'object',
    properties: { code: { type: 'string' }, params: { type: 'object' } },
    required: ['code', 'params'],
    additionalProperties: false,
  },
};
/** The name of each base, by its code: `{ 'AMB-01': 'Hama' }`. */
export const LIFE_SITES = { type: 'object', additionalProperties: { type: 'string' } };
const LIFE = {
  type: 'object',
  properties: { asked: LIFE_ASKED, count: LIFE_COUNT, told: LIFE_TOLD, sites: LIFE_SITES },
  required: ['asked', 'count'],
  additionalProperties: false,
};

/** What was asked the last time and what came of it, or null. It may come from a file: what does not hold is none. */
export const lifeOf = ({ meta: { life } }) => (life && !problemWith(LIFE, life) ? life : null);

const NAMED = /^(AMB-\d{2,})-\d{2,}$/;
/** The name of a piece: the code of its base, then its number there. */
export const lifeName = (site, n) => `${site}-${String(n).padStart(2, '0')}`;
export const lifeSite = (n) => `AMB-${String(n).padStart(2, '0')}`;

/** What nobody sits in, and that the maps of the game do not show. */
const isNobodys = ({ category, hidden, players }) => category === 'static' || (hidden && !players);

/** @param {import('./views.js').GroupView} group */
export const isLife = (group) => group.meta?.source === 'life'
  || (group.meta?.source === undefined && NAMED.test(group.name) && isNobodys(group));
/** Of those, does it fly? */
export const isLifeFlight = (group) => isAircraft(group.category) && isLife(group);

/** Is there anything of it in a mission, or anything asked? */
export const hasLife = (state) => Boolean(state.meta.life) || groups(state).some(isLife);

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

/** Does a piece leave its place to a flight? Yes, but for one whose padlock is on. */
export function makesWay(state, groupId) {
  const group = groupById(state, groupId);
  return isLife(group) && !heldGroups(state).has(groupId);
}

/** This close to the middle of a stand, a piece is on it, whatever it is: that of stands.js. The next stand may be three metres further. */
const IN_THE_WAY_M = 10;

/**
 * The pieces that stand where an aircraft of these groups starts, each with its scene: they go away, and nobody is asked.
 * @param {{ kind: string, id: number }[]} changed @returns {number[]} ids of groups
 */
export function inTheWayOf(state, changed) {
  const coming = [...new Set(changed.filter(({ kind }) => kind === 'group').map(({ id }) => id))].map((id) => groupById(state, id))
    .filter((group) => group && isAircraft(group.category) && !isLife(group) && group.route[0]?.type !== 'turningPoint');
  if (!coming.length) return [];
  const units = coming.flatMap((group) => group.units), notes = state.meta.groups;
  const pieces = groups(state).filter((group) => isLife(group) && makesWay(state, group.id));
  // the stand of somebody who comes later is his too
  const taken = new Set(coming.flatMap((group) => [...group.units.map(({ standId }) => [group.route[0].airbaseId, standId]),
    ...group.units.map(({ landingStandId }) => [endsAt(group), landingStandId])]).filter(([base, id]) => base && id).map(String));
  const isKept = (piece) => piece.units.some(({ landingStandId }) => landingStandId && taken.has(String([endsAt(piece), landingStandId])));
  const isUp = ({ category, route }) => isAircraft(category) && route[0].type === 'turningPoint';
  const isHit = (piece) => isKept(piece) || (!isUp(piece) && units.some((unit) => piece.units
    .some((one) => distance(unit, one) < IN_THE_WAY_M)));
  const hit = new Set(pieces.filter(isHit).map(({ id }) => siteKey(notes, id)));
  return pieces.filter(({ id }) => hit.has(siteKey(notes, id))).map(({ id }) => id);
}
