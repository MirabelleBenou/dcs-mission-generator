/** Having troops taken somewhere by a flight, and what a crate weighs. */
import { assign, get, list, relist, setIn } from '../lua.js';
import { carriageOf, carriedBy } from '../carriage.js';
import { findGroup, freeName, insertGroup, nextIds, saveGroup, usedNames } from '../edit.js';
import { centre, distance, headingTo, offset } from '../geo.js';
import { requireGround } from '../ground.js';
import { fitsAt, placesBeside } from '../landing.js';
import { LANDS, pointsOf } from '../route.js';
import { placeOf } from '../kinds.js';
import { Refusal } from '../refusal.js';
import { roleFor } from '../job-roles.js';
import { isInfantry, menFor, squadSizes, withoutCabin } from '../transport.js';
import { groupById, tasksAt } from '../views.js';
import { sentencesOf } from '../triggers/ours.js';
import { fromZoneOfValues, recipeOf, startValues, thereValues } from '../triggers/recipes.js';
import { massOf } from './add.js';
import { addFlight } from './flight.js';
import { addTask, changeTask, removeTask } from './jobs.js';
import { setTask } from './payload.js';
import { addTrigger, deleteTrigger, setTrigger } from './triggers.js';
import { addWaypoint, deleteWaypoint } from './waypoints.js';
import { ID, NAME, POINT, REFUSALS, YES_NO, defineOp, fields } from './define.js';

/** How many men a squad has, when nobody says it. */
export const SQUAD = 8;
/** The sentence that takes men somewhere. */
export const RECIPE = 'troopsCarried';
/** The one that counts those whom a flight of the AI has put down. */
export const ARRIVED = 'troopsArrived';
const MARKED = [RECIPE, ARRIVED];
/** How close to the men a flight of the AI may land. */
const CLEAR_M = 30;
/** From how far the men come to a flight of the AI. */
export const WAIT_M = 200;
/** A flight of the AI comes low and slow, its point short of the place: as in the mission where DCS was seen to do it. */
export const LOW = { altM: 80, altRef: 'AGL', speedKmh: 160 };
export const SHORT_M = 700;
const COMES_FROM_M = 6000;
const groupRef = (id) => ({ kind: 'group', id });

// ---------------------------------------------------------------- the squads

/** The state where a group has no more than `most` men: the others are in groups of their own, where they stand, as even as can be. */
function inSquads(ctx, state, groupId, most) {
  const placement = findGroup(state, groupId),
    { table, side, country, category } = placement,
    units = list(get(table, 'units')),
    sizes = squadSizes(units.length, most),
    firsts = sizes.map((_, i) => sizes.slice(0, i).reduce((sum, size) => sum + size, 0)),
    parts = sizes.map((size, i) => units.slice(firsts[i], firsts[i] + size));
  if (parts.length < 2) return { state, ids: [groupId] };
  const { name } = groupById(state, groupId),
    notes = state.meta.groups[groupId],
    [start] = pointsOf(table),
    withMen = (from, men) => setIn(from, ['units'], relist(get(table, 'units'), men));
  const ids = [groupId];
  let next = saveGroup(state, placement, withMen(table, parts[0]));
  for (const men of parts.slice(1)) {
    const place = placeOf(men[0]),
      id = nextIds(next).group,
      own = { groupId: id, name: freeName(`${name}-${ids.length + 1}`, usedNames(next).group), ...place };
    const way = relist(get(table, 'route', 'points'), [assign(start, place)]),
      alone = setIn(assign(withMen(table, men), own), ['route', 'points'], way);
    next = insertGroup(ctx, next, { side, country, category }, alone, notes ?? { source: 'placed', role: 'placed' });
    ids.push(id);
  }
  return { state: next, ids };
}

/** Refuses who cannot be carried: NOT_ON_FOOT, WRONG_TARGET for groups of two sides. */
function requireMen({ state, tables }, ids) {
  const all = ids.map((id) => groupById(state, findGroup(state, id).id)),
    strange = all.find((group) => !isInfantry(tables, group)),
    other = all.find(({ side }) => side !== all[0].side);
  if (strange) throw new Refusal('NOT_ON_FOOT', { id: strange.id, type: strange.units[0]?.type });
  if (other) throw new Refusal('WRONG_TARGET', { field: 'groupIds', why: 'enemy', id: other.id, side: other.side });
  return all;
}

// ---------------------------------------------------------------- the places

/** A place near the men where some aircraft can land side by side, the closest to the way that they will take. Refused: BAD_GROUND. */
function landingNear({ terrain }, men, to, count = 1) {
  const way = headingTo(centre(men), to),
    places = placesBeside(men, to),
    abreast = (first) => Array.from({ length: count }, (_, i) => offset(first, way, 0, i * 30));
  const found = places.find((first) => abreast(first).every((place) => fitsAt({ terrain }, place, men, CLEAR_M)));
  if (!found) requireGround(terrain, 'static', places[0], { aircraft: true }, { field: 'groupIds' });
  return found ?? places[0];
}

/** A new flight: that of players waits beside the men, that of the AI comes from a few kilometres away. */
function newFlight(ctx, { type, count, player, country }, men, to) {
  const [{ side, country: own }] = men,
    units = men.flatMap((group) => group.units),
    who = { side, country: country ?? own, type, count, player, role: 'transport' };
  if (player) {
    const pos = landingNear(ctx, units, to, count);
    return addFlight.run(ctx, { ...who, start: 'groundCold', pos, headingDeg: headingTo(pos, to) });
  }
  const pick = centre(units),
    from = offset(pick, headingTo(to, pick), COMES_FROM_M);
  return addFlight.run(ctx, { ...who, start: 'air', pos: from, route: [{ pos: offset(to, headingTo(pick, to), COMES_FROM_M), ...LOW }] });
}

// ---------------------------------------------------------------- by the AI

/** The place in a route after which a flight goes and takes the men: before it comes down for good. */
const lastInTheAir = ({ route }) =>
  Math.max(
    0,
    route.findLastIndex(({ type }) => !LANDS.includes(type)),
  );

/** The tasks of both, and the two points of the flight, after the point `at`. */
function byAi(ctx, state, { flightId, squads, to, words, at }) {
  const { tables } = ctx,
    flight = groupById(state, flightId),
    type = withoutCabin(tables, flight.units.map((unit) => unit.type)),
    task = roleFor(tables, state, flight, 'pickUp');
  if (type !== undefined) throw new Refusal('NO_CABIN', { type });
  // whatever has a cabin may be a transport: only a type that is not in our tables may have no task that serves
  if (task === undefined) throw new Refusal('UNKNOWN_TYPE', { category: flight.category, type: flight.units[0].type });
  const men = squads.flatMap((id) => groupById(state, id).units),
    pick = landingNear(ctx, men, to);
  requireGround(ctx.terrain, 'static', to, { aircraft: true }, { field: 'to' });
  let now = state;
  const run = (op, input) => {
    const result = op.run({ ...ctx, state: now }, input);
    now = result.state;
    return result;
  };
  if (task) run(setTask, { groupId: flightId, task });
  for (const groupId of squads) {
    const index = groupById(now, groupId).route.length - 1;
    run(addTask, { groupId, index, task: 'waitForTransport', params: { pos: pick, radiusM: WAIT_M } });
  }
  const before = flight.route[at];
  const short = (from, place) => (distance(from, place) > 2 * SHORT_M ? offset(place, headingTo(place, from), SHORT_M) : place);
  const legs = [
    { afterIndex: at, point: { pos: short(before, pick), name: words.from, ...LOW }, task: 'pickUp', pos: pick },
    { afterIndex: at + 1, point: { pos: short(pick, to), name: words.to, ...LOW }, task: 'dropOff', pos: to },
  ];
  for (const { afterIndex, point, task: job, pos } of legs) {
    const { index } = run(addWaypoint, { groupId: flightId, afterIndex, point });
    run(addTask, { groupId: flightId, index, task: job, params: { groupIds: squads, pos } });
  }
  const tooMany = squads.length > flight.units.length;
  return {
    state: now,
    warnings: tooMany
      ? [{ code: 'MORE_SQUADS_THAN_AIRCRAFT', params: { squads: squads.length, n: flight.units.length }, refs: [groupRef(flightId)] }]
      : [],
  };
}

// ---------------------------------------------------------------- nobody takes them any more

/** The state where a flight of the AI no longer takes these groups: what it did for them alone goes away, its points with it. */
function withoutOrders(ctx, state, flightId, ids) {
  let now = state;
  const run = (op, input) => ({ state: now } = op.run({ ...ctx, state: now }, { groupId: flightId, ...input }));
  for (let index = groupById(now, flightId).route.length - 1; index >= 0; index--) {
    const tasks = tasksAt(now, flightId, index);
    for (let taskIndex = tasks.length - 1; taskIndex >= 0; taskIndex--) {
      const { task, params } = tasks[taskIndex];
      if (!['pickUp', 'dropOff'].includes(task) || !params.groupIds.some((id) => ids.includes(id))) continue;
      const groupIds = params.groupIds.filter((id) => !ids.includes(id));
      if (groupIds.length) run(changeTask, { index, taskIndex, params: { groupIds } });
      else run(removeTask, { index, taskIndex });
    }
    const wasFor = tasks.length && !tasksAt(now, flightId, index).length;
    if (wasFor && index > 0 && groupById(now, flightId).route.length > 2) run(deleteWaypoint, { index });
  }
  return now;
}

/** The state where nobody takes these groups any more, and the flights that did. */
function unasked(ctx, state, ids) {
  let now = state;
  const flights = new Set();
  for (const id of ids) {
    for (let index = groupById(now, id).route.length - 1; index >= 0; index--)
      tasksAt(now, id, index).forEach(({ task }, taskIndex) => {
        if (task === 'waitForTransport') ({ state: now } = removeTask.run({ ...ctx, state: now }, { groupId: id, index, taskIndex }));
      });
    for (let one = carriageOf(now, ctx.tables, id); one; one = carriageOf(now, ctx.tables, id)) {
      flights.add(one.flightId);
      if (one.how === 'ai') now = withoutOrders(ctx, now, one.flightId, [id]);
      else {
        const troops = one.troops.filter((other) => !ids.includes(other)),
          [op, more] = troops.length ? [setTrigger, { values: { troops } }] : [deleteTrigger, {}];
        ({ state: now } = op.run({ ...ctx, state: now }, { sentenceId: one.sentenceId, ...more }));
      }
    }
  }
  return { state: now, flights: [...flights] };
}

// ---------------------------------------------------------------- by the sentence

/** Men who wait this close to a pick-up are taken from there: further away, the sentence says itself that they are far. */
const SAME_PICKUP_M = 500;
const LANGUAGES = ['fr', 'en'];

/** The names that the transports of a mission have on the map of the crews. */
export const marksIn = ({ tables, state }) =>
  new Set(
    sentencesOf(state, tables)
      .filter(({ recipe }) => MARKED.includes(recipe))
      .flatMap(({ values }) => [values.fromMark, values.toMark]),
  );

/**
 * The marks of one more transport have a number, and its messages say which drop-off they are about. `toMark`: the name of a drop-off that
 * is marked already.
 * @param {Set<string>} marks  those that are taken
 */
export function wordsOf(tables, marks, language, toMark) {
  const start = startValues(tables, RECIPE, language);
  const named = (mark, n) => (n > 1 ? `${start[mark]} ${n}` : start[mark]),
    isTaken = (n) => ['fromMark', 'toMark'].some((mark) => marks.has(named(mark, n)));
  let n = 1;
  while (isTaken(n)) n += 1;
  if (n === 1) return start;
  const own = { fromMark: named('fromMark', n), toMark: toMark ?? named('toMark', n) };
  return { ...start, ...own, ...thereValues(tables, RECIPE, language, own.toMark) };
}

/** What the other transports of a flight have to say from now on: which drop-off they mean, if nobody had changed their words. */
function saidAgain(tables, { values }) {
  if (!values.toMark) return null;
  const changed = LANGUAGES.flatMap((language) => {
    const start = startValues(tables, RECIPE, language);
    return Object.entries(thereValues(tables, RECIPE, language, values.toMark)).filter(([name]) => values[name] === start[name]);
  });
  return changed.length ? Object.fromEntries(changed) : null;
}

/**
 * The state where the sentence of a flight takes these groups. A flight that already goes there from here takes them with the same one, and
 * counts its success once; one that goes elsewhere, or comes from elsewhere, gets another, which knows whether the aircraft is full.
 */
function bySentence(ctx, state, { flightId, squads, to, manKg, language }) {
  const { tables } = ctx,
    weight = manKg !== undefined && { manKg },
    men = centre(squads.flatMap((id) => groupById(state, id).units)),
    its = sentencesOf(state, tables).filter(({ recipe, values }) => recipe === RECIPE && values.flightId === flightId);
  const isWhole = ({ values: { troops } }) => troops.every((id) => groupById(state, id)),
    going = its.filter((one) => distance(one.values.to, to) <= one.values.radiusM && isWhole(one)),
    same = going.find(({ values, made }) => distance(fromZoneOfValues(state, values, made), men) <= SAME_PICKUP_M);
  if (same) {
    const troops = [...same.values.troops, ...squads];
    return setTrigger.run({ ...ctx, state }, { sentenceId: same.id, values: { troops, ...weight } });
  }
  const [there] = going,
    words = wordsOf(tables, marksIn({ tables, state }), language, there?.values.toMark),
    values = { ...words, flightId, troops: squads, to: there?.values.to ?? to, ...weight },
    written = addTrigger.run({ ...ctx, state }, { recipe: RECIPE, name: recipeOf(tables, RECIPE).title[language], values });
  let now = written.state;
  for (const other of its) {
    const again = saidAgain(tables, other);
    if (again) ({ state: now } = setTrigger.run({ ...ctx, state: now }, { sentenceId: other.id, values: again }));
  }
  return { ...written, state: now, changed: [...written.changed, ...its.map(({ id }) => ({ kind: 'sentence', id }))] };
}

/** How many men go in one aircraft: no more than its cabin takes, unless somebody says so for players, whom the triggers serve. */
function mostEach({ state, tables }, { known, wanted, menEach }) {
  const flight = wanted ?? groupById(state, findGroup(state, known).id),
    type = wanted ? wanted.type : flight.units[0].type,
    isAi = wanted ? !wanted.player : !flight.players;
  return menEach !== undefined && !isAi ? menEach : menFor(tables, type, menEach ?? SQUAD);
}

const NEW_FLIGHT = fields({ type: NAME, count: { type: 'integer', minimum: 1, maximum: 4 }, player: YES_NO, 'country?': NAME });
const IDS = { type: 'array', minItems: 1, items: ID };

export const carryTroops = defineOp({
  name: 'carry_troops',
  touches: true,
  summary:
    'Has infantry taken somewhere by helicopters. A flight of the AI gets its orders and two points, the men wait for it; for one of ' +
    'players, the sentence « Carry troops » does it with triggers: the one that it has, if it already goes there from here. A group that ' +
    'is carried already changes flight, or place.',
  input: fields({
    groupIds: IDS,
    'flightId?': ID,
    'flight?': NEW_FLIGHT,
    'to?': { ...POINT, description: 'where the flight already takes others, if it is not said' },
    'menEach?': { type: 'integer', minimum: 1, maximum: 99 },
    'manKg?': { type: 'number', minimum: 50, maximum: 200 },
    'language?': { enum: ['fr', 'en'] },
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.badGround,
    REFUSALS.outside,
    { code: 'NOT_ON_FOOT', when: 'one of them is no infantry; `type` says which' },
    { code: 'WRONG_TARGET', when: 'the men and the flight are not of one side' },
    { code: 'NOT_FOR_CATEGORY', when: 'the flight is no helicopter' },
    { code: 'MISSING_FIELD', when: 'neither `flightId` nor `flight`, or both; no `to` for a flight that takes nobody anywhere yet' },
    { code: 'NO_CABIN', when: 'DCS lets nobody climb aboard the aircraft of this flight of the AI' },
    { code: 'CARRIED_COUNTS_AS_DEAD', when: 'a sentence waits for the end of one of them: DCS would count it as destroyed once aboard' },
    { code: 'NEVER_REACHED', when: 'the flight, or the men, do something that never ends before that' },
    REFUSALS.unknownType,
    REFUSALS.notInCountry,
    REFUSALS.notFlyable,
  ],
  returns: {
    flightId: 'the flight that takes them',
    how: '`ai` or `sentence`',
    squads:
      'the groups that it takes: one that has more than `menEach` men is made into several. Eight if it is not said, or what the cabin ' +
      'takes when that is less; the AI never takes more than that, whatever is said',
    sentenceId: 'the sentence, or null',
  },
  run(ctx, { groupIds, flightId: known, flight: wanted, to: given, menEach, manKg, language = 'en' }) {
    if ((known === undefined) === (wanted === undefined)) throw new Refusal('MISSING_FIELD', { field: 'flightId' });
    const ids = [...new Set(groupIds)],
      to = given ?? (known && carriedBy(ctx.state, ctx.tables, known).find((one) => one.to)?.to);
    if (!to) throw new Refusal('MISSING_FIELD', { field: 'to' });
    requireMen(ctx, ids);
    let { state, flights } = unasked(ctx, ctx.state, ids);
    const squads = [],
      most = mostEach(ctx, { known, wanted, menEach });
    for (const id of ids) {
      const made = inSquads(ctx, state, id, most);
      ({ state } = made);
      squads.push(...made.ids);
    }
    const men = squads.map((id) => groupById(state, id)),
      made = wanted && newFlight({ ...ctx, state }, wanted, men, to);
    if (made) ({ state } = made);
    const flightId = made?.groupId ?? findGroup(state, known).id,
      flight = groupById(state, flightId);
    if (flight.category !== 'helicopter') throw new Refusal('NOT_FOR_CATEGORY', { field: 'flightId', category: flight.category });
    if (flight.side !== men[0].side) throw new Refusal('WRONG_TARGET', { field: 'flightId', why: 'enemy', id: flightId });
    const refs = [...new Set([...squads, flightId, ...flights])].filter((id) => groupById(state, id)).map(groupRef);
    const said = { flightId, squads, warnings: made?.warnings ?? [] };
    if (!flight.players) {
      const start = startValues(ctx.tables, RECIPE, language),
        words = { from: start.fromMark.toUpperCase(), to: start.toMark.toUpperCase() },
        done = byAi(ctx, state, { flightId, squads, to, words, at: made ? 0 : lastInTheAir(flight) });
      return { ...said, state: done.state, how: 'ai', sentenceId: null, changed: refs, warnings: [...said.warnings, ...done.warnings] };
    }
    const written = bySentence(ctx, state, { flightId, squads, to, manKg, language }),
      { sentenceId } = written;
    return {
      ...said,
      state: written.state,
      how: 'sentence',
      sentenceId,
      changed: [...refs, ...written.changed],
      warnings: [...said.warnings, ...written.warnings],
    };
  },
});

export const leaveTroops = defineOp({
  name: 'leave_troops',
  touches: true,
  summary: 'Nobody takes these groups any more: the orders, the points and the sentence that were for them alone go away. They stay there.',
  input: fields({ groupIds: IDS }),
  refuses: [REFUSALS.notFound],
  returns: { flightIds: 'the flights that took them' },
  run(ctx, { groupIds }) {
    groupIds.forEach((id) => findGroup(ctx.state, id));
    const { state, flights } = unasked(ctx, ctx.state, groupIds);
    return { state, flightIds: flights, changed: [...groupIds, ...flights].map(groupRef) };
  },
});

export const setLoad = defineOp({
  name: 'set_load',
  touches: true,
  summary: 'Says what a crate weighs.',
  input: fields({ groupId: ID, massKg: { type: 'number', minimum: 1 } }),
  refuses: [
    REFUSALS.notFound,
    { code: 'NOT_A_LOAD', when: 'the group is no crate' },
    { code: 'BAD_VALUE', when: 'less than `minimum` or more than `maximum` kilograms' },
  ],
  run({ state, tables }, { groupId, massKg }) {
    const placement = findGroup(state, groupId),
      [unit] = groupById(state, groupId).units,
      mass = massOf(tables, unit ?? {}, massKg);
    const table = setIn(placement.table, ['units', 1, 'mass'], mass);
    return { state: saveGroup(state, placement, table), changed: [groupRef(groupId)] };
  },
});

export const TRANSPORT_OPS = [carryTroops, leaveTroops, setLoad];
