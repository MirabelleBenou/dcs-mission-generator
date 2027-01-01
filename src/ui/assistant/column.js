/**
 * A column that goes from one place to another. The generator draws the road of its columns by itself, and knows no way to be told both
 * ends: here the column is put on the road that somebody named, and the generator builds the mission around it, as around any group that is
 * on its way. No DOM.
 */
import { freeName, usedNames } from '../../core/edit.js';
import { distance, pathLength } from '../../core/geo.js';
import { heldOnRoad } from '../../core/limits.js';
import { Refusal } from '../../core/refusal.js';
import { clock, groupById, groups } from '../../core/views.js';
import { columnOf, unitsOnPath } from '../../engine/column.js';
import { templateInput, workOut, findTemplate } from '../../engine/templates.js';
import { countryFor } from '../countries.js';
import { localName } from '../names.js';
import { attempt, withBatch } from './draft.js';
import { pointOf } from './places.js';

/** What drives, for each sort of column, in the equipment of each side; the sorts that are not here are not columns. */
const DRIVEN = { convoy: { red: 'east-convoy', blue: 'nato-convoy' }, mechanised: { red: 'east-motorised', blue: 'nato-mechanised' },
  armour: { red: 'east-tanks', blue: 'nato-tanks' } };
const LAYOUT = 'B';
/** On the road for that long, when the way allows it: the time for the flights to come. A column never goes slower, nor faster. */
const DRIVES_S = 75 * 60, PACE_KMH = { least: 20, most: 50 };
const SHORTEST_M = 5000, DETOUR = 4;
/** It sets off from there, or from the first place further on where its vehicles find room. */
const LOOKS_M = { every: 200, within: 6000 };
const FREE_M = 20;
const AIM = { notes: { isAim: true } };

/** Does the order say both ends of the way? @param {{ from?: object, to?: object }} objective */
export const isColumn = ({ from, to } = {}) => from !== undefined || to !== undefined;

/**
 * The draft with the column on its road, and what the mission is about. Refused: NO_ROAD_BETWEEN, TOO_CLOSE, NO_ROOM_ON_ROAD.
 * @param {import('./draft.js').Draft} draft
 * @param {{ from: object, to: object, kind?: string, side: 'blue' | 'red', level: string }} asked  `side`: that of the column
 * @param {import('./order.js').Env} env
 * @returns {{ draft: import('./draft.js').Draft, groupId: number }}
 */
export function withColumn(draft, { from, to, kind = 'convoy', side, level }, env) {
  if (!from || !to) throw new Refusal('MISSING_FIELD', { field: from ? 'objective.to' : 'objective.from' });
  const { state } = draft, where = { state, ...env }, { terrain, tables } = env, [start, end] = [pointOf(where, from), pointOf(where, to)];
  const path = terrain.roads.path(start, end, { longestM: Math.max(20000, distance(start, end) * DETOUR) });
  if (!path) throw new Refusal('NO_ROAD_BETWEEN', { from: from.place, to: to.place });
  const year = Number(clock(state).date.slice(0, 4)), template = findTemplate(DRIVEN[kind][side], tables);
  const country = countryFor(state, tables, { side, category: 'vehicle', types: [] });
  const column = workOut(template, { level, layout: LAYOUT, year, side, country }, tables), { lengthM } = columnOf(column);
  const wayM = pathLength(path.points) - lengthM;
  if (wayM < SHORTEST_M) throw new Refusal('TOO_CLOSE', { from: from.place, to: to.place });
  const others = groups(state).flatMap(({ units }) => units);
  const ground = { isClear: (unit) => others.every((other) => distance(unit, other) >= FREE_M) };
  const speedKmh = Math.round(Math.min(PACE_KMH.most, Math.max(PACE_KMH.least, wayM / DRIVES_S * 3.6 / heldOnRoad(terrain.theatre))));
  const route = [{ pos: { x: Math.round(path.points.at(-1).x), y: Math.round(path.points.at(-1).y) }, speedKmh, formation: 'On Road' }];
  const name = freeName(localName(template.name), usedNames(state).group);
  for (let headM = lengthM; headM <= lengthM + LOOKS_M.within; headM += LOOKS_M.every) {
    const units = unitsOnPath({ terrain, ground }, column, path.points, headM);
    const put = units && withBatch(draft, env, [{ op: 'place_template', input: templateInput({ ...column, units }, { side, name, route }) },
      { op: 'set_objective', input: { groupId: '$0.groupIds.0' } }], AIM);
    if (put?.ok) return { draft: put.draft, groupId: put.results[0].groupIds[0] };
  }
  throw new Refusal('NO_ROOM_ON_ROAD');
}

const isOurs = ({ meta }) => meta?.source === 'placed' && !meta.touched
  && Object.values(DRIVEN).some((bySide) => Object.values(bySide).includes(meta.template));

/** The column of an earlier order, as long as nobody touched it: another objective takes its place. */
export function withoutColumn(draft, groupId, env) {
  const group = groupId && groupById(draft.state, groupId);
  if (!group || !isOurs(group)) return draft;
  const done = attempt(() => withBatch(draft, env, [{ op: 'set_objective', input: {} },
    { op: 'delete_objects', input: { refs: [{ kind: 'group', id: groupId }], evenIfReferenced: true } }], AIM));
  return done.ok ? done.draft : draft;
}
