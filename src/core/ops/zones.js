/** Trigger zones, the targets that are already on the map of DCS, and the objective. */
import { assign, fromJS, get } from '../lua.js';
import { checkName, findGroup, findZone, freeName, mission, nextIds, putZone, usedNames } from '../edit.js';
import { setText } from '../dictionary.js';
import { requireInside } from '../ground.js';
import { centre, distance, offset } from '../geo.js';
import { TARGET_KINDS } from '../meta.js';
import { withMeta } from '../state.js';
import { zoneTables } from '../walk.js';
import { zones } from '../views.js';
import { Refusal } from '../refusal.js';
import { DEGREES, ID, METRES, NAME, POINT, REFUSALS, YES_NO, defineOp, fields } from './define.js';
import { FOLLOWED } from './place.js';
import { followObjective } from '../follow.js';

const CIRCLE = 0,
  QUAD = 2;
const USUAL_RADIUS_M = 500;
const WHITE = [1, 1, 1, 0.15];
const COLOUR = { type: 'string', pattern: '^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$' };
const CORNERS = { type: 'array', items: POINT };
const PROPERTIES = { type: 'object', additionalProperties: { type: 'string' } };
const QUAD_ONLY = { code: 'NOT_FOUR_CORNERS', when: 'DCS draws zones of four corners, no more and no less' };

/** « #rrggbb » or « #rrggbbaa » as the four shares that DCS writes. */
function shares(colour) {
  const [r, g, b, a = 38] = colour
    .slice(1)
    .match(/../g)
    .map((hex) => parseInt(hex, 16));
  return [r, g, b, a].map((value) => Math.round((value / 255) * 1e4) / 1e4);
}

function requireFour(corners) {
  if (corners?.length !== 4) throw new Refusal('NOT_FOUR_CORNERS', { corners: corners?.length ?? 0 });
}

/** The shape of a zone in the Lua table. */
function shapeOf({ pos, radiusM, corners }) {
  if (!corners) return { type: CIRCLE, ...pos, ...(radiusM !== undefined && { radius: radiusM }) };
  const middle = centre(corners);
  return { type: QUAD, ...middle, radius: radiusM ?? Math.max(...corners.map((c) => distance(middle, c))), verticies: corners };
}

const propertyList = (properties) => Object.entries(properties).map(([key, value]) => ({ key, value }));

/** The state with one more zone, and its id. */
function withZone(state, { name, color, hidden = false, properties = {}, ...shape }) {
  const zoneId = nextIds(state).zone;
  const table = {
    zoneId,
    name,
    heading: 0,
    hidden,
    color: color ? shares(color) : WHITE,
    properties: propertyList(properties),
    radius: USUAL_RADIUS_M,
    ...shapeOf(shape),
  };
  return { state: putZone(state, null, fromJS(table)), zoneId };
}

export const addZone = defineOp({
  name: 'add_zone',
  summary: 'Adds a trigger zone, round or with four corners.',
  input: fields({
    name: NAME,
    shape: { enum: ['circle', 'quad'] },
    'pos?': POINT,
    'radiusM?': { type: 'number', minimum: 1 },
    'corners?': CORNERS,
    'color?': COLOUR,
    'hidden?': YES_NO,
    'properties?': PROPERTIES,
  }),
  refuses: [REFUSALS.nameTaken, REFUSALS.outside, QUAD_ONLY, { code: 'NEED_POSITION', when: 'a round zone without `pos`' }],
  returns: { zoneId: 'id of the zone' },
  run(ctx, { shape, corners, pos, ...rest }) {
    checkName('zone', rest.name, usedNames(ctx.state));
    if (shape === 'quad') requireFour(corners);
    else if (!pos) throw new Refusal('NEED_POSITION', { shape });
    for (const point of shape === 'quad' ? corners : [pos]) requireInside(ctx.terrain, point);
    const { state, zoneId } = withZone(ctx.state, { ...rest, ...(shape === 'quad' ? { corners } : { pos }) });
    return { state, changed: [{ kind: 'zone', id: zoneId }], zoneId };
  },
});

export const setZone = defineOp({
  name: 'set_zone',
  summary: 'Changes a trigger zone; what is not given stays.',
  input: fields({
    zoneId: ID,
    'name?': NAME,
    'radiusM?': { type: 'number', minimum: 1 },
    'corners?': CORNERS,
    'color?': COLOUR,
    'hidden?': YES_NO,
    'properties?': PROPERTIES,
  }),
  refuses: [REFUSALS.notFound, REFUSALS.nameTaken, REFUSALS.outside, QUAD_ONLY, { code: 'KEPT_AS_IS', when: 'a zone that follows a unit' }],
  returns: { zone: 'the zone now, as in `zones(state)`' },
  run(ctx, { zoneId, name, radiusM, corners, color, hidden, properties }) {
    const zone = findZone(ctx.state, zoneId),
      old = zones(ctx.state).find((z) => z.id === zoneId);
    if (corners) requireFour(corners);
    corners?.forEach((corner) => requireInside(ctx.terrain, corner));
    const changes = {
      ...(corners ? shapeOf({ corners, radiusM }) : radiusM !== undefined && { radius: radiusM }),
      ...(color && { color: shares(color) }),
      ...(hidden !== undefined && { hidden }),
      ...(properties && { properties: propertyList(properties) }),
    };
    let state = putZone(ctx.state, zone, assign(zone, changes));
    if (name !== undefined && name !== old.name) {
      checkName('zone', name, usedNames(state));
      const place = zoneTables(mission(state)).findIndex((z) => get(z, 'zoneId') === zoneId) + 1;
      state = setText(state, ['triggers', 'zones', place, 'name'], name);
    }
    return { state, changed: [{ kind: 'zone', id: zoneId }], zone: zones(state).find((z) => z.id === zoneId) };
  },
});

// ---------------------------------------------------------------- targets that are on the map already

const TARGET_FIELDS = { 'headingDeg?': DEGREES, 'lengthM?': METRES, 'widthM?': METRES, 'airfieldId?': ID };
const MARGIN_M = 5; // around a bridge or a building: our positions are good to a few metres
const FREE_RADIUS_M = 50;

/** The zone that tells a trigger that a target of the map is destroyed. Nothing in DCS can tell it of a runway, so a runway has none. */
function zoneAround({ kind, x, y, headingDeg, lengthM, widthM }) {
  if (kind === 'runway') return null;
  if (!lengthM || !widthM) return { pos: { x, y }, radiusM: Math.max(lengthM ?? 0, widthM ?? 0) / 2 + MARGIN_M || FREE_RADIUS_M };
  const ahead = lengthM / 2 + MARGIN_M,
    right = widthM / 2 + MARGIN_M;
  return {
    corners: [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ].map(([a, r]) => offset({ x, y }, headingDeg ?? 0, a * ahead, r * right)),
  };
}

function putTarget(state, target) {
  const { targets } = state.meta,
    known = targets.some((t) => t.id === target.id);
  return withMeta(state, { targets: known ? targets.map((t) => (t.id === target.id ? target : t)) : [...targets, target] });
}

export const addTarget = defineOp({
  name: 'add_target',
  summary: 'Marks as a target something that is already on the map of DCS: nothing is built, a zone is put around it.',
  input: fields({
    kind: { enum: TARGET_KINDS },
    pos: POINT,
    'name?': NAME,
    ...TARGET_FIELDS,
    'source?': { enum: ['generated', 'placed'] },
  }),
  refuses: [REFUSALS.outside, REFUSALS.nameTaken],
  returns: { targetId: 'id of the target', zoneId: 'id of the zone around it, or null for a runway' },
  run(ctx, { kind, pos, name, source = 'placed', headingDeg = null, lengthM = null, widthM = null, airfieldId = null }) {
    requireInside(ctx.terrain, pos);
    const used = usedNames(ctx.state);
    if (name !== undefined) checkName('zone', name, used);
    const id = Math.max(0, ...ctx.state.meta.targets.map((t) => t.id)) + 1,
      place = { kind, ...pos, headingDeg, lengthM, widthM },
      around = zoneAround(place);
    const zoned = around
      ? withZone(ctx.state, { name: name ?? freeName(`Target ${id}`, used.zone), ...around })
      : { state: ctx.state, zoneId: null };
    const state = putTarget(zoned.state, { id, ...place, airfieldId, zoneId: zoned.zoneId, source });
    return { state, changed: [{ kind: 'target', id }], targetId: id, zoneId: zoned.zoneId };
  },
});

export const setTarget = defineOp({
  name: 'set_target',
  summary: 'Changes a target of the map, and the zone around it. The flights that were going to it follow it.',
  input: fields({ targetId: ID, 'kind?': { enum: TARGET_KINDS }, 'pos?': POINT, ...TARGET_FIELDS }),
  refuses: [REFUSALS.notFound, REFUSALS.outside],
  returns: { zoneId: 'id of the zone around it, or null for a runway', followed: FOLLOWED },
  run(ctx, { targetId, pos, ...changes }) {
    const old = ctx.state.meta.targets.find((t) => t.id === targetId);
    if (!old) throw new Refusal('NOT_FOUND', { kind: 'target', id: targetId });
    if (pos) requireInside(ctx.terrain, pos);
    const target = { ...old, ...pos, ...changes },
      around = zoneAround(target);
    let { state } = ctx,
      { zoneId } = old;
    if (zoneId && around) {
      const zone = findZone(state, zoneId),
        shape = shapeOf(around);
      state = putZone(state, zone, assign(zone, { ...shape, verticies: shape.verticies }));
    } else if (zoneId) {
      state = putZone(state, findZone(state, zoneId), null);
      zoneId = null;
    } else if (around) ({ state, zoneId } = withZone(state, { name: freeName(`Target ${targetId}`, usedNames(state).zone), ...around }));
    const put = putTarget(state, { ...target, zoneId }),
      isObjective = ctx.state.meta.objective?.target === targetId,
      { state: next, followed } = isObjective ? followObjective(ctx, ctx.state, put) : { state: put, followed: [] };
    const flights = followed.map(({ groupId }) => ({ kind: 'group', id: groupId }));
    return { state: next, changed: [{ kind: 'target', id: targetId }, ...flights], zoneId, followed };
  },
});

export const setObjective = defineOp({
  name: 'set_objective',
  summary: 'Says what the mission is about: a group, a target of the map, or nothing yet.',
  input: fields({ 'groupId?': ID, 'targetId?': ID }),
  refuses: [REFUSALS.notFound, { code: 'NEED_ONE_TARGET', when: 'a group and a target at once; give none to have no objective' }],
  returns: { objective: 'the objective now, as in `state.meta`' },
  run({ state }, { groupId, targetId }) {
    if (groupId !== undefined && targetId !== undefined) throw new Refusal('NEED_ONE_TARGET', { allowed: ['groupId', 'targetId'] });
    if (groupId !== undefined) findGroup(state, groupId);
    if (targetId !== undefined && !state.meta.targets.some((t) => t.id === targetId))
      throw new Refusal('NOT_FOUND', { kind: 'target', id: targetId });
    const objective = groupId !== undefined ? { group: groupId } : targetId !== undefined ? { target: targetId } : null;
    const same = JSON.stringify(objective) === JSON.stringify(state.meta.objective);
    return { state: same ? state : withMeta(state, { objective }), changed: [{ kind: 'mission', id: 'objective' }], objective };
  },
});
