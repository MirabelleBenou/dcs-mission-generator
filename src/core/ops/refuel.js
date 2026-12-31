/** The point where a plane takes fuel from a tanker on its way: put with its task, and taken away. */
import { distance } from '../geo.js';
import { fitOf } from '../refuelling.js';
import { REFUEL_POINTS, refuelIndex, refuelStop } from '../refuel-point.js';
import { Refusal } from '../refusal.js';
import { climbingKmh } from '../session.js';
import { circuitOf, supportKind } from '../support.js';
import { groupById, tasksAt } from '../views.js';
import { findGroup } from '../edit.js';
import { ID, REFUSALS, defineOp, fields } from './define.js';
import { addTask, removeTask } from './jobs.js';
import { addWaypoint, deleteWaypoint } from './waypoints.js';

export const setRefuelling = defineOp({
  name: 'set_refuelling',
  touches: true,
  summary:
    'Sends a plane by the circuit of a tanker of its side before it does its part, with the task of taking fuel there: two points, ' +
    'one at each end. Without a tanker, takes them away. The hours follow, as for any other way.',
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
    takeAway(said, does, flightNow());
    const index = tankerId === null ? null : putPoints(ctx, does, { flight: flightNow(), tankerId, state: said.state });
    return { state: said.state, changed: said.state === ctx.state ? [] : [{ kind: 'group', id: groupId }], warnings: said.warnings, index,
      route: flightNow().route };
  },
});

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
