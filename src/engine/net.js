/**
 * A draw is all or nothing for the core, and one flight must not cost the whole mission. What a draw writes is tried first: an operation
 * that the core refuses is asked again without its hours, then left out, and somebody is told which flight goes without what.
 */

import { Refusal } from '../core/refusal.js';
import { runOperation } from '../core/ops/registry.js';

const RE_EARLIER = /^\$(\d+)(\..+)$/;
/** What a flight is left without, by the operation that was refused. */
const WITHOUT = { add_flight: 'flight', set_route: 'route', set_start: 'start', set_task: 'task', add_task: 'task', set_group: 'radio',
  set_radio: 'radio' };
/** The same for what is no flight's. */
const MISSION_WITHOUT = { set_date_time: 'date', set_airbase: 'airbase', add_trigger: 'signal' };
const unlocked = (points) => points?.map(({ etaS, ...point }) => point);
const withoutHours = ({ op, input: { startS, ...input } }) => (
  { op, input: { ...input, route: unlocked(input.route), points: unlocked(input.points) } });
const clean = ({ op, input }) => ({ op, input: Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) });
const hasHours = ({ input: { startS, route, points } }) => startS !== undefined || [...(route ?? []), ...(points ?? [])]
  .some(({ etaS }) => etaS !== undefined);

/**
 * @param {{ op: string, input: object }[]} operations
 * @param {(string|null)[]} owners the name of the flight that each one is for, null for the rest
 * @param {{ state: object, terrain: object, tables: object }} context
 * @param {Map<string, string>} [servedBy] the name of the flight that each support is there for
 * @returns {{ operations: { op: string, input: object }[], refused: object[], moved: (value: *) => *, noted: (notes: object) => object }}
 *   operations that the core takes, all of them; moved: any value, a list or an object, where what was called `$12` has its new number;
 *   what leads nowhere any more is undefined; noted: the notes of the draw, that only say what the mission holds
 */
export function caught(operations, owners, context, servedBy = new Map()) {
  const refused = [], lost = new Map(), gone = new Set();
  const lose = (name, what, why) => lost.set(name, new Map([...(lost.get(name) ?? []), [what, why]]));
  let left = operations.map((operation, at) => ({ ...operation, at }));
  for (;;) {
    const { index, code } = failureOf(left, context);
    if (index === null) break;
    const { at, ...failed } = left[index], name = owners[at];
    if (hasHours(failed)) {
      left = left.with(index, { ...clean(withoutHours(failed)), at });
      if (name !== null) lose(name, failed.op === 'set_start' ? 'startHour' : 'hours', code);
      continue;
    }
    const without = withoutOne(left, index), isStill = new Set(without.map((one) => one.at));
    // a sentence that cannot follow stays as it was, and says itself what it lacks
    if (name !== null) lose(name, WITHOUT[failed.op] ?? 'task', code);
    else if (failed.op !== 'set_trigger') refused.push(aboutMission(failed));
    // what leaned on it goes with it: a flight that was to attack a group that is not there has no target
    left.filter((one) => !isStill.has(one.at) && owners[one.at] !== null && owners[one.at] !== name)
      .forEach((one) => lose(owners[one.at], 'target', code));
    left = without;
    if (failed.op !== 'add_flight') continue;
    // nobody is left to serve: whoever was there for this flight goes with it
    const isTheirs = ({ op, at: own }) => op === 'add_flight' && name !== null && servedBy.get(owners[own]) === name;
    for (let one = left.findIndex(isTheirs); one >= 0; one = left.findIndex(isTheirs)) {
      const { at: own, input: { type, count } } = left[one];
      refused.push({ role: 'flight', code: 'SUPPORT_GONE', params: { type, count, served: failed.input.type } });
      lose(owners[own], 'flight', code);
      gone.add(owners[own]);
      left = withoutOne(left, one);
    }
  }
  const places = new Map(left.map(({ at }, i) => [at, i])), moved = (value) => renamed(value, places);
  return {
    operations: left.map(({ op, input }) => ({ op, input })), moved,
    refused: distinct([...refused, ...[...lost].filter(([name]) => !gone.has(name)).flatMap(([name, whats]) => saidOf(name, whats))]),
    noted: (notes) => moved(notesWithout(notes, { lost, operations, owners, state: context.state })),
  };
}

const aboutMission = ({ op, input: { meta } }) => (meta?.role ? { role: meta.role, code: 'NO_PLACE' }
  : { role: 'order', code: 'DRAW_WITHOUT', params: { what: MISSION_WITHOUT[op] ?? 'part' } });

/** What takes in the rest is said alone: a flight that is not there has neither hours nor target. */
const SAYS_IT_ALL = { route: ['hours'], start: ['startHour'], task: ['target'] };
function saidOf(name, whats) {
  const said = whats.has('flight') ? ['flight'] : [...whats.keys()]
    .filter((what) => ![...whats.keys()].some((other) => SAYS_IT_ALL[other]?.includes(what)));
  return said.map((what) => ({ role: 'flight', code: 'FLIGHT_WITHOUT', params: { name, what, why: whats.get(what) } }));
}

/**
 * What the draw notes of its flights is what the next one knows its own work by: hours that were not written, or a route that stayed as it
 * was, would pass for somebody else's. Whoever is not there, or does not go where the draw wanted, is not told with the others.
 */
function notesWithout({ routes, package: team, ...notes }, { lost, operations, owners, state }) {
  if (!lost.size) return { ...notes, routes, ...(team && { package: team }) };
  const refs = new Map(owners.flatMap((name, i) => {
    const { op, input } = operations[i];
    return name === null ? [] : [[op === 'add_flight' ? `$${i}.groupId` : input.groupId, name]];
  }));
  const last = state.meta.generator?.summary?.routes ?? [];
  const noted = routes.map((route) => {
    const whats = lost.get(refs.get(route.groupId)), before = last.find((r) => r.groupId === route.groupId);
    if (!whats) return route;
    const start = whats.has('start') ? before?.start
      : whats.has('startHour') ? { ...route.start, startS: before?.start?.startS } : route.start;
    const own = whats.has('route') ? before && { points: before.points } : whats.has('hours') && { points: unlocked(route.points) };
    return own === undefined ? undefined : { ...route, ...own, start };
  }).filter(Boolean);
  const isWithout = ({ name }, what) => Boolean(lost.get(name)?.has(what));
  const flights = team?.flights.filter((flight) => !isWithout(flight, 'flight') && !isWithout(flight, 'route')).map((flight) => {
    const { atS, ...others } = flight;
    return {
      // no hour at its points: DCS counts them from its start, without the engines
      ...(isWithout(flight, 'hours') && { lateS: flight.takeOffS - flight.startS }),
      // without its target, it is over nothing
      ...others, ...(atS !== undefined && !isWithout(flight, 'target') && { atS }),
    };
  });
  return { ...notes, routes: noted, ...(flights?.length && { package: { ...team, flights } }) };
}

/**
 * The first operation that the core refuses, and why. The side of an airfield that nobody uses is not tried: a front has dozens of them,
 * the core cannot refuse one that the mission has, and they would take half of the time.
 */
function failureOf(operations, context) {
  const used = new Set(operations.flatMap(({ op, input }) => (op === 'set_airbase' ? [] : airbasesIn(input))));
  const tried = operations.map((operation, index) => ({ ...operation, index }))
    .filter(({ op, input }) => op !== 'set_airbase' || used.has(input.airbaseId));
  const places = new Map(tried.map(({ index }, place) => [index, place]));
  try {
    const batch = tried.map(({ op, input }) => ({ op, input: renamed(input, places) }));
    runOperation(context, 'apply_batch', { label: 'draw', operations: batch, dryRun: true });
    return { index: null };
  } catch (error) {
    if (!(error instanceof Refusal) || !Number.isInteger(error.params?.index)) throw error;
    return { index: tried[error.params.index].index, code: error.params.code };
  }
}

/** The airfields that an operation names, for a start or for a landing. */
const airbasesIn = ({ route = [], points = [], ...start }) => [start, ...route, ...points].map(({ airbaseId }) => airbaseId)
  .filter((id) => id !== undefined);

/** Without one of them, and without those that lean on what it would have returned. */
function withoutOne(operations, gone) {
  const isKept = operations.map((_, i) => i !== gone);
  operations.forEach(({ input }, i) => { if (earlierIn(input).some((k) => !isKept[k])) isKept[i] = false; });
  const places = new Map(operations.map((_, i) => i).filter((i) => isKept[i]).map((i, place) => [i, place]));
  return operations.filter((_, i) => isKept[i]).map(({ input, ...rest }) => ({ ...rest, input: renamed(input, places) }));
}

function earlierIn(value) {
  if (typeof value === 'string') return RE_EARLIER.test(value) ? [Number(RE_EARLIER.exec(value)[1])] : [];
  return value && typeof value === 'object' ? Object.values(value).flatMap(earlierIn) : [];
}

function renamed(value, places) {
  if (typeof value === 'string') {
    const [, index, rest] = RE_EARLIER.exec(value) ?? [];
    if (index === undefined) return value;
    return places.has(Number(index)) ? `$${places.get(Number(index))}${rest}` : undefined;
  }
  if (Array.isArray(value)) return value.map((one) => renamed(one, places)).filter((one) => one !== undefined);
  if (!value || typeof value !== 'object') return value;
  const fields = Object.entries(value).map(([name, one]) => [name, renamed(one, places)]);
  return Object.fromEntries(fields.filter(([, one]) => one !== undefined));
}

const distinct = (refused) => refused.filter((one, i) => refused.findIndex((other) => JSON.stringify(other) === JSON.stringify(one)) === i);
