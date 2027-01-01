/**
 * Giving life to the bases: what is there for the eye, and changes nothing of the mission. It is worked out here and put by the operations
 * of the core; nothing is changed by itself. Each kind has its own file, which says what it puts, in the same form as the whole.
 */
import { LIFE_KINDS, lifeName, lifeSite, siteOfLife, sortLife } from '../../core/life.js';
import { runOperation } from '../../core/ops/registry.js';
import { clock } from '../../core/views.js';
import { createRandom } from '../random.js';
import { basesFor } from './bases.js';
import { battlesLife } from './battles.js';
import { MOST_IN_SIGHT, withoutCrowd } from './crowd.js';
import { decksLife } from './decks.js';
import { padsLife } from './pads.js';
import { standsLife } from './stands.js';
import { trafficLife } from './traffic.js';

/**
 * @typedef {{ level: 'light'|'normal'|'rich', kinds: string[], where: 'players'|'side'|'chosen', chosen?: object[], side?: 'blue'|'red',
 *   keepFree?: number, radioLang?: 'en'|'fr', seed: string }} Asked  LIFE_ASKED of src/core/life.js
 * @typedef {{ operations: { op: string, input: object }[], told: { code: string, params: object }[],
 *   count: { statics: number, flights: number, bases: number, ships: number } }} Life
 *   told: what could not be done, and why; the screen has the words. The whole also has `bases`, with how many `pieces` each was given
 *
 * @typedef {object} LifeWorld what a kind works with
 * @property {object} state the mission, without the life that goes away, and with what moves of the one that comes: it is put first
 * @property {object|null} terrain @property {object} tables
 * @property {number} year
 * @property {object} level the numbers of the level, from life.json
 * @property {{ statics: number }} room what is left of the ceiling of the mission
 * @property {import('./bases.js').LifeBase[]} bases those that are to be given life, in order
 * @property {(base: object, role: string, input: object) => { op: string, input: object }} put the operation that adds a static of a base:
 *   its name, its country, its notes, and that no map of the game shows it. `input`: what `add_static` takes besides
 * @property {(base: object, role: string, notes?: object) => { name: string, meta: object }} named the name and the notes alone, of
 *   anything else that belongs to a base
 * @property {(place: object) => void} found a place that is no base, a fight far away, is given a code of its own, as if it were one
 */

/**
 * One function for each kind: `(asked, world, random) => Life`. In its operations, `$0` is its own first one. `count` says what it put, and
 * of `bases` and `ships` those that no other kind had given anything.
 */
const MAKERS = { stands: standsLife, decks: decksLife, pads: padsLife, traffic: trafficLife, battles: battlesLife };
/** What moves goes first: what stands on the ground then keeps off its stands. */
const FIRST = ['traffic', 'battles'];

/** The kinds that the page can offer. */
export const KINDS_READY = LIFE_KINDS.filter((kind) => Object.hasOwn(MAKERS, kind));
/** Those that are ticked at first: what moves and what fights is asked for. */
export const KINDS_USUAL = KINDS_READY.filter((kind) => !FIRST.includes(kind));

const NOTHING = { statics: 0, flights: 0, bases: 0, ships: 0 };
const added = (a, b) => Object.fromEntries(Object.keys(NOTHING).map((name) => [name, a[name] + (b[name] ?? 0)]));

/**
 * The one operation that takes the life of the mission away and puts another one. The same thing asked of the same mission gives the same.
 * @param {Asked} asked
 * @param {{ state: object, terrain: object|null, tables: object }} context
 * @returns {Life}
 */
export function lifeFor(asked, { state, terrain, tables }) {
  const bare = runOperation({ state, terrain, tables }, 'set_life', { asked: null }).state;
  const level = tables.life.levels[asked.level], { bases, told } = basesFor(asked, { state: bare, terrain, tables, level });
  const world = { state: bare, terrain, tables, year: Number(clock(bare).date.slice(0, 4)), level, bases,
    room: { statics: level.statics } };
  const { sites, siteOf, countOf, ...names } = putter(bare, bases);
  Object.assign(world, names);
  let life = { operations: [], told, count: NOTHING };
  for (const kind of [...FIRST, ...KINDS_USUAL].filter((one) => asked.kinds.includes(one))) {
    const made = MAKERS[kind](asked, world, createRandom(asked.seed, 'life', kind));
    life = { operations: [...life.operations, ...shifted(made.operations, life.operations.length)], told: [...life.told, ...made.told],
      count: added(life.count, made.count) };
    world.room = { statics: world.room.statics - made.count.statics };
    if (FIRST.includes(kind) && made.operations.length) {
      world.state = runOperation({ state: world.state, terrain, tables }, 'apply_batch',
        { label: kind, operations: made.operations }).state;
    }
  }
  const { operations, left } = withoutCrowd(life.operations, bare), leftAt = (base) => left.get(siteOf(base)) ?? 0;
  const crowded = bases.filter((base) => leftAt(base) > 0), isBare = (base) => countOf(base) === leftAt(base);
  const emptied = (isShip) => crowded.filter((base) => isBare(base) && (base.kind === 'ship') === isShip).length;
  const count = { ...life.count, statics: life.count.statics - [...left.values()].reduce((sum, n) => sum + n, 0),
    bases: life.count.bases - emptied(false),
    ships: life.count.ships - emptied(true) };
  const said = { asked, count, sites, told: [...life.told, ...crowded.map((base) => ({ code: 'CROWDED',
    params: { base: base.name, n: leftAt(base), most: MOST_IN_SIGHT } }))] };
  return { told: said.told, count, operations: [{ op: 'set_life', input: { ...said, operations } }],
    bases: bases.map((base) => ({ kind: base.kind, id: base.id, name: base.name, side: base.side,
      pieces: countOf(base) - leftAt(base) })) };
}

const EARLIER = /^\$(\d+)\./;
/** Operations that come after `by` others: what one says of an earlier one (`$0.groupId`) follows. */
function shifted(operations, by) {
  const moved = (value) => {
    if (Array.isArray(value)) return value.map(moved);
    if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, moved(v)]));
    return typeof value === 'string' ? value.replace(EARLIER, (_, index) => `$${Number(index) + by}.`) : value;
  };
  return by ? operations.map(({ op, input }) => ({ op, input: moved(input) })) : operations;
}

/**
 * Names the pieces base by base, around those that stay from before.
 * @returns {{ put: LifeWorld['put'], named: LifeWorld['named'], found: LifeWorld['found'], sites: Object<string, string>,
 *   siteOf: (base: object) => string, countOf: (base: object) => number }}
 */
function putter(state, bases) {
  const { held, touched } = sortLife(state), names = new Set([...held, ...touched].map(({ name }) => name));
  const old = new Set([...held, ...touched].map(siteOfLife)), sites = new Map(), last = new Map();
  for (let n = 1; sites.size < bases.length; n++) if (!old.has(lifeSite(n))) sites.set(bases[sites.size], lifeSite(n));
  const named = (base, role, notes) => {
    const site = sites.get(base);
    let n = last.get(site) ?? 0, name;
    do name = lifeName(site, ++n); while (names.has(name));
    last.set(site, n);
    return { name, meta: { source: 'life', role, site, ...notes } };
  };
  const put = (base, role, { meta, ...input }) => ({ op: 'add_static', input: { side: base.side, country: base.country, ...input,
    hidden: true, ...named(base, role, meta) } });
  const found = (place) => {
    let n = 1;
    while (old.has(lifeSite(n)) || [...sites.values()].includes(lifeSite(n))) n++;
    sites.set(place, lifeSite(n));
  };
  return { put, named, found, sites: Object.fromEntries(bases.map((base) => [sites.get(base), base.name])),
    siteOf: (base) => sites.get(base), countOf: (base) => last.get(sites.get(base)) ?? 0 };
}
