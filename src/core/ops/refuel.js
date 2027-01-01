/** The point where a plane takes fuel from a tanker on its way: put with its task, and taken away. */
import { distance } from '../geo.js';
import { fitOf } from '../refuelling.js';
import { REFUEL_POINTS, meetingAt, refuelIndex, refuelStop, startToMeet, tankerOf } from '../refuel-point.js';
import { Refusal } from '../refusal.js';
import { climbingKmh } from '../session.js';
import { circuitOf, supportKind, supportOf } from '../support.js';
import { groupById, groups, tasksAt } from '../views.js';
import { asUntouched, findGroup } from '../edit.js';
import { ID, REFUSALS, defineOp, fields } from './define.js';
import { addTask, removeTask } from './jobs.js';
import { setStart } from './start.js';
import { addWaypoint, deleteWaypoint } from './waypoints.js';

export const setRefuelling = defineOp({
  name: 'set_refuelling',
  touches: true,
  summary:
    'Sends a plane by the circuit of a tanker of its side before it does its part, with the task of taking fuel there: two points, ' +
    'one at each end. Without a tanker, takes them away. The hours follow, as for any other way. A tanker in the air that serves ' +
    'nobody else, and that nobody gave an hour, starts a little later so as to pass there when the flight comes: it is then in `changed`.',
  input: fields({ groupId: ID, tankerId: { ...ID, type: ['integer', 'null'] } }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.noTime,
    { code: 'TANKER_NOT_FOR_IT', when: 'the tanker does not serve this flight; `why`: `side`, `never` when its type takes no fuel in ' +
      'flight, `other` when it takes it another way, or `route` when the flight goes nowhere' },
    { code: 'NOT_A_SUPPORT', when: 'the other flight is no tanker, or goes round nowhere' },
  ],
  returns: { index: 'the place of the point where it takes fuel, or null', route: 'the points now, as in `GroupView.route`' },
  run(ctx, { groupId, tankerId }) {
    const said = { state: ctx.state, warnings: [] };
    const does = (op, input) => {
      const result = op.run({ ...ctx, state: said.state }, input);
      said.state = result.state;
      said.warnings.push(...(result.warnings ?? []));
      return result;
    };
    const flightNow = () => groupById(said.state, findGroup(said.state, groupId).id);
    const before = tankerOf(said.state, flightNow()),
      shifted = before && isShiftedFor(ctx, said.state, flightNow(), before) ? before.id : null;
    takeAway(said, does, flightNow());
    if (shifted !== null) startAt(ctx, said, shifted, 0);
    const index = tankerId === null ? null : putPoints(ctx, does, { flight: flightNow(), tankerId, state: said.state });
    if (index !== null) meetThere(ctx, said, flightNow());
    const startOf = (state, id) => groupById(state, id)?.route[0]?.etaS,
      moved = groups(said.state).map(({ id }) => id).filter((id) => id !== groupId && startOf(said.state, id) !== startOf(ctx.state, id)),
      changed = said.state === ctx.state ? [] : [groupId, ...moved].map((id) => ({ kind: 'group', id }));
    return { state: said.state, changed, warnings: said.warnings, index, route: flightNow().route };
  },
});

const SAME_S = 1;

/** Did this operation choose when the tanker starts, for this flight? */
function isShiftedFor({ terrain }, state, flight, tanker) {
  const meeting = meetingAt({ state, terrain }, flight, tanker);
  return Boolean(meeting) && meeting.startS > 0 && Math.abs(meeting.startS - startToMeet(meeting)) <= SAME_S;
}

/** The tanker starts at another hour. It is not in hand for that: the next draw still does as it likes with one of its own. */
function startAt(ctx, said, tankerId, startS) {
  const { state } = setStart.run({ ...ctx, state: said.state }, { groupId: tankerId, start: 'air', startS });
  said.state = asUntouched(said.state, state);
}

/** One tanker passes the point of one flight at its hour: the first that asks. One that is held, escorted or somebody's keeps its own. */
function meetThere(ctx, said, flight) {
  const { state } = said,
    tanker = tankerOf(state, flight),
    meeting = tanker && meetingAt({ state, terrain: ctx.terrain }, flight, tanker);
  if (!meeting || meeting.startS > 0 || tanker.route[0].type !== 'turningPoint' || tanker.meta?.locked) return;
  const isServed = groups(state).some((group) => group.id !== flight.id && group.side === flight.side && group.category === 'plane'
    && tankerOf(state, group)?.id === tanker.id);
  if (isServed || supportOf({ ...ctx, state }, tanker).escortIds.length) return;
  const startS = startToMeet(meeting);
  if (startS > 0) startAt(ctx, said, tanker.id, startS);
}

/** Our two points go away; of a point that somebody drew, the task alone. */
function takeAway(said, does, flight) {
  const index = refuelIndex(said.state, flight),
    { id: groupId, route } = flight;
  if (index < 0) return;
  if (route[index].name !== REFUEL_POINTS[0]) {
    const taskIndex = tasksAt(said.state, groupId, index).findIndex(({ task, enabled }) => task === 'refuel' && enabled);
    does(removeTask, { groupId, index, taskIndex });
    return;
  }
  if (route[index + 1]?.name === REFUEL_POINTS[1]) does(deleteWaypoint, { groupId, index: index + 1 });
  does(deleteWaypoint, { groupId, index });
}

/** @returns {number} the place of the point where it takes fuel */
function putPoints({ tables }, does, { flight, tankerId, state }) {
  const tanker = groupById(state, findGroup(state, tankerId).id),
    circuit = supportKind(state, tanker) === 'tanker' ? circuitOf(state, tanker) : null,
    [{ type }] = flight.units;
  if (!circuit) throw new Refusal('NOT_A_SUPPORT', { groupId: tankerId, type: tanker.units[0]?.type ?? null });
  const { can, why } = fitOf(tables, tanker.units[0].type, type),
    wrong = tanker.side !== flight.side ? 'side' : can === false || flight.category !== 'plane' ? (why ?? 'never')
      : flight.route.length < 2 ? 'route' : null;
  if (wrong) throw new Refusal('TANKER_NOT_FOR_IT', { type, tanker: tanker.units[0].type, why: wrong });
  const { afterIndex, ends } = refuelStop(state, flight, circuit),
    [start, ...ahead] = flight.route,
    ownKmh = Math.max(...ahead.map(({ speedKmh }) => speedKmh)),
    // straight from its airfield, it climbs on the way
    isClimbing = afterIndex === 0 && start.type !== 'turningPoint',
    toKmh = (isClimbing && climbingKmh(ownKmh, { altM: circuit.altM, legM: distance(start, ends[0]) })) || ownKmh;
  ends.forEach((pos, i) => does(addWaypoint, { groupId: flight.id, afterIndex: afterIndex + i, point: { pos, name: REFUEL_POINTS[i],
    altM: circuit.altM, altRef: 'MSL', speedKmh: i ? circuit.speedKmh : toKmh } }));
  const index = afterIndex + 1;
  does(addTask, { groupId: flight.id, index, task: 'refuel', params: {} });
  return index;
}
