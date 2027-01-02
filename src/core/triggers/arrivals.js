/**
 * The men who get off: DCS cannot put down the men that it took away, so each group that is carried has another one, the same, that waits
 * and appears at the drop-off. They belong to the sentence: they come and go with it, and have the men of the group that they stand for.
 */
import { assign, fromJS, get, list, relist, setIn } from '../lua.js';
import { vehicleGroup, vehicleUnit } from '../build.js';
import { findGroup, freeName, insertGroup, nextIds, saveGroup, takeOutGroup, usedNames } from '../edit.js';
import { distance, headingTo, offset } from '../geo.js';
import { forSearch, groundProblem, requireGround } from '../ground.js';
import { onTheGround } from '../landing.js';
import { placeOf } from '../kinds.js';
import { isNearRail } from '../rails.js';
import { pointsOf, putRoute } from '../route.js';
import { groupById } from '../views.js';

const RE_ARRIVAL = /^(.+)-ARR(?:-\d+)?$/s;

/**
 * The name of the group that this one stands for, or null: it is one of those that appear where men get off. Its name alone tells, so that
 * a list of a thousand groups need not look for the sentences.
 * @param {import('../views.js').GroupView} group
 */
export const standsFor = ({ name, lateActivation, meta }) =>
  (meta?.source === 'placed' && lateActivation && RE_ARRIVAL.exec(name)?.[1]) || null;

/** No closer to the middle of the drop-off than this: an aircraft sits there. */
const CLEAR_M = 60,
  FURTHER_M = [0, 15, 30, 50, 75, 100],
  STEP_DEG = 15,
  AROUND_M = 300;
const ABREAST = 4,
  MAN_M = 5,
  APART_M = 12;
const NAME = '-ARR';

/** The places of some men in rows of four, the first one at `first`, the others behind it and beside it, away from the aircraft. */
const rowsFrom = (first, headingDeg, count) =>
  Array.from({ length: count }, (_, i) => offset(first, headingDeg, Math.floor(i / ABREAST) * MAN_M, (i % ABREAST) * MAN_M));

/**
 * Where a group can stand around the drop-off: as close as can be to the heading that it should have. Refused, with the reason of the place
 * that it should have had: BAD_GROUND, OUTSIDE_THEATRE.
 * @param {{ x: number, y: number }[]} taken  where others stand
 */
function roomFor(ctx, to, { headingDeg, count }, taken) {
  const { terrain } = forSearch(ctx);
  const turns = Array.from({ length: 360 / STEP_DEG }, (_, i) => Math.ceil(i / 2) * STEP_DEG * (i % 2 ? 1 : -1));
  const isOnRails = (place) => Boolean(terrain) && isNearRail(terrain, place);
  const isFree = (place) =>
    !groundProblem(terrain, 'vehicle', place) && !isOnRails(place) && taken.every((other) => distance(other, place) >= APART_M);
  for (const further of FURTHER_M)
    for (const turned of turns) {
      const heading = headingDeg + turned,
        places = rowsFrom(offset(to, heading, CLEAR_M + further), heading, count);
      if (places.every(isFree)) return { places, headingDeg: (heading + 360) % 360 };
    }
  const wanted = offset(to, headingDeg, CLEAR_M);
  requireGround(terrain, 'vehicle', wanted, {}, { field: 'values.to' });
  return { places: rowsFrom(wanted, headingDeg, count), headingDeg };
}

const typesOf = ({ units }) => String(units.map(({ type }) => type));
const sameMen = (group, source) => group.country === source.country && group.side === source.side && typesOf(group) === typesOf(source);

/** Does each group that appears have the men, the country and the patience that it should? @returns {boolean} */
export const arrivalsInStep = (state, { values: { troops }, made: { groupIds } }) =>
  groupIds.length === troops.length &&
  troops.every((id, j) => {
    const [source, group] = [groupById(state, id), groupById(state, groupIds[j])];
    return group && group.lateActivation && sameMen(group, source);
  });

/** The table of a group with these units, which starts where the first one is; the way that somebody gave it stays. */
function standing(ctx, table, category, units) {
  const first = placeOf(units[0]),
    [start, ...way] = pointsOf(table),
    next = setIn(assign(table, { lateActivation: true }), ['units'], relist(get(table, 'units'), units));
  return putRoute(ctx, { table: next, category }, [assign(start, first), ...way]).table;
}

/** One group that appears, new or changed. @returns {{ state: object, id: number, places: { x: number, y: number }[] }} */
function putOne(ctx, state, source, old, { to, from, stays }, taken, fan) {
  const count = source.units.length,
    now = old && groupById(state, old.id);
  const by = old && !stays ? { x: to.x - old.to.x, y: to.y - old.to.y } : { x: 0, y: 0 };
  const kept = now && sameMen(now, source) ? now.units.map(({ x, y }) => ({ x: x + by.x, y: y + by.y })) : null;
  if (kept?.every((place) => (!by.x && !by.y) || !groundProblem(forSearch(ctx).terrain, 'vehicle', place))) {
    const placement = findGroup(state, now.id),
      units = list(get(placement.table, 'units')).map((unit, i) => assign(unit, kept[i])),
      isSame = now.lateActivation && !by.x && !by.y;
    const saved = isSame ? state : saveGroup(state, placement, standing(ctx, placement.table, 'vehicle', units));
    return { state: saved, id: now.id, places: kept };
  }
  const headingDeg = now && !by.x && !by.y ? headingTo(to, now) : headingTo(from, to) + fan,
    room = roomFor(ctx, to, { headingDeg, count }, taken),
    ids = nextIds(state, count),
    used = usedNames(state),
    name = now?.name ?? freeName(`${source.name}${NAME}`, used.group);
  const units = source.units.map(({ type, skill }, i) => {
    const own = now?.units[i],
      unitName = own?.name ?? freeName(`${name}-${i + 1}`, used.unit);
    used.unit.add(unitName);
    return { id: own?.id ?? ids.unit + i, name: unitName, type, skill, ...room.places[i], headingDeg: room.headingDeg };
  });
  const where = { side: source.side, country: source.country, category: 'vehicle' };
  const notes = { source: 'placed', role: 'placed' };
  if (!now) {
    const group = vehicleGroup({ id: ids.group, name, units, lateActivation: true });
    return { state: insertGroup(ctx, state, where, fromJS(group), notes), id: ids.group, places: room.places };
  }
  const placement = findGroup(state, now.id),
    table = standing(ctx, placement.table, 'vehicle', units.map((unit) => fromJS(vehicleUnit(unit))));
  const isThere = now.side === source.side && now.country === source.country;
  const saved = isThere
    ? saveGroup(state, placement, table)
    : insertGroup(ctx, takeOutGroup(state, placement), where, table, state.meta.groups[now.id] ?? notes);
  return { state: saved, id: now.id, places: room.places };
}

/**
 * The state with the groups that appear at the drop-off, one for each that is carried, and their ids. Those that are there stay where the
 * user put them, and go along when the drop-off goes elsewhere.
 * @param {import('./sentences.js').Sentence | null} old  the sentence as it was
 * @param {{ x: number, y: number }} from  the middle of the pick-up: the men get off ahead of the aircraft that comes from there
 * @param {number[]} moved  those that the operation has already moved by itself
 */
export function putArrivals(ctx, state, { troops, to, from: chosen }, old, from, moved = []) {
  // where the men wait is on land; a place that somebody chose for an aircraft may not be
  if (chosen) requireGround(ctx.terrain, 'static', chosen, { aircraft: true }, { field: 'values.from' });
  requireGround(ctx.terrain, 'static', to, { aircraft: true }, { field: 'values.to' });
  const wasOf = new Map((old?.values.troops ?? []).map((id, j) => [id, old.made.groupIds[j]])),
    taken = onTheGround(state, old?.made.groupIds).filter((unit) => distance(unit, to) < AROUND_M),
    groupIds = [];
  let next = state;
  troops.forEach((id, j) => {
    const was = groupById(next, wasOf.get(id)) && { id: wasOf.get(id), to: old.values.to },
      fan = ((j % 2 ? 1 : -1) * Math.ceil(j / 2) * 60 + 360) % 360;
    const put = putOne(ctx, next, groupById(next, id), was, { to, from, stays: moved.includes(wasOf.get(id)) }, taken, fan);
    next = put.state;
    taken.push(...put.places);
    groupIds.push(put.id);
  });
  const left = [...wasOf.values()].filter((id) => !groupIds.includes(id));
  return { state: withoutArrivals(next, left), groupIds };
}

/** The state without these groups. */
export const withoutArrivals = (state, ids) =>
  ids.filter((id) => groupById(state, id)).reduce((now, id) => takeOutGroup(now, findGroup(now, id)), state);
