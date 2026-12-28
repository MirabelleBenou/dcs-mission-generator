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
 * @returns {{ operations: { op: string, input: object }[], refused: object[], moved: (value: *) => * }} operations that the core takes, all
 *   of them; moved: any value, a list or an object, where what was called `$12` has its new number; what leads nowhere any more is
 *   undefined
 */
export function caught(operations, owners, context) {
  const refused = [];
  let left = operations.map((operation, at) => ({ ...operation, at }));
  for (;;) {
    const { index, code } = failureOf(left, context);
    if (index === null) break;
    const { at, ...failed } = left[index], name = owners[at];
    const say = (what) => refused.push(name === null ? { role: failed.input.meta?.role ?? 'order', code: 'NO_PLACE' }
      : { role: 'flight', code: 'FLIGHT_WITHOUT', params: { name, what, why: code } });
    if (hasHours(failed)) {
      left = left.with(index, { ...clean(withoutHours(failed)), at });
      say('hours');
      continue;
    }
    say(WITHOUT[failed.op] ?? 'task');
    left = withoutOne(left, index);
  }
  const places = new Map(left.map(({ at }, i) => [at, i]));
  return { refused: distinct(refused), operations: left.map(({ op, input }) => ({ op, input })), moved: (value) => renamed(value, places) };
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
const airbasesIn = ({ airbaseId, route = [], points = [] }) => [airbaseId, ...route.map((p) => p.airbaseId), ...points.map((p) => p.airbaseId)]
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
