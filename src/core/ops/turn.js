/** Turning things, and laying out the units of a group. */
import { assign, get, list, relist, setIn } from '../lua.js';
import { centre, degrees, distance, headingTo, normalDeg, turn } from '../geo.js';
import { findGroup, findUnit, findZone, mapUnits, putZone, saveGroup } from '../edit.js';
import { backOnRoads, headingFields, isParked, isTied, pointsOf, putRoute, requireSwing } from '../route.js';
import { LAYOUT_NAMES, MIN_SPACING_M, USUAL_SPACING_M, placesOf } from '../layout.js';
import { USUAL_SHIP_SPACING_M } from '../ships.js';
import { groupById } from '../views.js';
import { withGroupMeta, withMeta } from '../state.js';
import { placeOf } from '../kinds.js';
import { Refusal } from '../refusal.js';
import { DEGREES, FOLLOWED, ID, METRES, POINT, REFUSALS, defineOp, fields, refs } from './define.js';
import { ALL_OR_NOTHING, LOOP, MOVABLE, ROOM, anchorOf, eachOf, goesRound, requireStands, unitIn, withRoom } from './place.js';
import { resolveRefs } from './refs.js';

const OWN_HEADING = ['groundCold', 'groundHot'];

/** The heading a thing has now: that of its first unit, for a group. */
function headingOf(state, { kind, id }) {
  if (kind === 'group') return groupById(state, id).headingDeg;
  if (kind === 'unit') return degrees(get(unitIn(findUnit(state, id).table, id), 'heading') ?? 0);
  if (kind === 'zone') return degrees(get(findZone(state, id), 'heading') ?? 0);
  return state.meta.targets.find((target) => target.id === id).headingDeg ?? 0;
}

/** DCS takes the heading of a group from its first leg, unless it starts on the ground at the headings that were set. */
function requireOwnHeading(state, groupId, ref) {
  const { route, category } = groupById(state, groupId);
  if (category !== 'static' && route.length > 1 && !OWN_HEADING.includes(route[0].type)) throw new Refusal('HEADING_FROM_ROUTE', ref);
}

/** What turned still stands where it is. A ship that did not fit before does not stop its group from turning. */
function requireTurned(ctx, before, after, category) {
  if (category === 'ship') requireSwing(ctx, before, after);
  else requireStands(ctx, after, category);
}

function turnGroup(ctx, state, ref, pivot, byDeg, { route = null, shift = { x: 0, y: 0 } } = {}) {
  const placement = findGroup(state, ref.id),
    { table, category } = placement;
  if (!route) requireOwnHeading(state, ref.id, ref);
  if (isParked(table)) throw new Refusal('PARKED', ref);
  const place = (t) => {
      const { x, y } = turn(placeOf(t), pivot, byDeg);
      return { x: x + shift.x, y: y + shift.y };
    },
    turned = (t) => assign(t, place(t)),
    heading = (t) => degrees(get(t, 'heading') ?? 0) + byDeg;
  const points = pointsOf(table);
  let next = mapUnits(table, (unit) => ({ ...place(unit), ...headingFields(category, heading(unit)) }));
  next = assign(next, placeOf(get(next, 'units', 1)));
  if (points.length > 1) {
    const isLoop = route === 'loop' && goesRound(state, placement),
      stays = (point, i) => isTied(point) || (i > 0 && route === 'loop' && !isLoop),
      way = points.map((point, i) => (stays(point, i) ? point : turned(point)));
    const { table: led } = putRoute(ctx, { table: next, category }, isLoop ? backOnRoads(ctx.terrain, way) : way);
    requireTurned(ctx, table, led, category);
    return saveGroup(state, placement, led);
  }
  next = setIn(next, ['route', 'points', 1], turned(points[0]));
  if (category === 'static') next = setIn(next, ['heading'], get(next, 'units', 1, 'heading'));
  requireTurned(ctx, table, next, category);
  return saveGroup(state, placement, next);
}

function turnUnit(ctx, state, ref, pivot, byDeg) {
  const placement = findUnit(state, ref.id),
    { table, category } = placement,
    groupId = get(table, 'groupId');
  if (category === 'static') return turnGroup(ctx, state, { kind: 'group', id: groupId }, pivot, byDeg);
  requireOwnHeading(state, groupId, ref);
  if (isParked(table)) throw new Refusal('PARKED', ref);
  const heading = degrees(get(unitIn(table, ref.id), 'heading') ?? 0) + byDeg,
    next = mapUnits(table, (unit) => (get(unit, 'unitId') === ref.id ? headingFields(category, heading) : null));
  if (category === 'ship') requireSwing(ctx, table, next);
  return saveGroup(state, placement, next);
}

/** A round zone looks the same from everywhere: only its place can change. */
function turnZone(state, { id }, pivot, byDeg) {
  const zone = findZone(state, id),
    corners = get(zone, 'verticies'),
    turned = (t) => assign(t, turn(placeOf(t), pivot, byDeg));
  if (!corners) return putZone(state, zone, turned(zone));
  return putZone(state, zone, setIn(turned(zone), ['verticies'], relist(corners, list(corners).map(turned))));
}

function turnTarget(state, { id }, pivot, byDeg) {
  const target = state.meta.targets.find((t) => t.id === id),
    headingDeg = normalDeg((target.headingDeg ?? 0) + byDeg);
  const next = withMeta(state, {
    targets: state.meta.targets.map((t) => (t === target ? { ...t, ...turn(t, pivot, byDeg), headingDeg } : t)),
  });
  return target.zoneId ? turnZone(next, { id: target.zoneId }, pivot, byDeg) : next;
}

export const rotateObjects = defineOp({
  name: 'rotate_objects',
  touches: true,
  summary:
    'Turns things: each on its own first unit, or all together around their middle. With `route: turn`, the route of a group turns with ' +
    `it; ${LOOP}. The flights follow the objective.`,
  input: fields({
    refs: refs(MOVABLE),
    'headingDeg?': DEGREES,
    'byDeg?': DEGREES,
    'faceTo?': POINT,
    'pivot?': { enum: ['each', 'together'] },
    'route?': { enum: ['turn', 'loop'] },
    'nearbyM?': METRES,
    ...ALL_OR_NOTHING,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.parked,
    { code: 'NEED_ONE_TARGET', when: 'give one of `headingDeg`, `byDeg` and `faceTo`' },
    { code: 'HEADING_FROM_ROUTE', when: 'DCS takes the heading from the first leg: turn the route instead' },
    { code: 'KEPT_AS_IS', when: 'a zone that follows a unit' },
  ],
  returns: { rotated: 'the refs that turned', followed: FOLLOWED, ...ROOM },
  run(ctx, { refs: wanted, headingDeg, byDeg, faceTo, pivot = 'each', route, nearbyM = 0, allOrNothing }) {
    if ([headingDeg, byDeg, faceTo].filter((given) => given !== undefined).length !== 1) {
      throw new Refusal('NEED_ONE_TARGET', { allowed: ['headingDeg', 'byDeg', 'faceTo'] });
    }
    const found = resolveRefs(ctx.state, wanted),
      anchors = found.map((ref) => anchorOf(ctx.state, ref)),
      middle = centre(anchors);
    const angleOf = (ref, from) => byDeg ?? (headingDeg ?? headingTo(from, faceTo)) - headingOf(ctx.state, ref);
    const aside = [];
    const turns = {
      group: (state, ref, ...turn) => {
        const still = { x: 0, y: 0 };
        const { put, asideM } = withRoom(ctx, still, nearbyM, (shift, how) => turnGroup(how, state, ref, ...turn, { route, shift }));
        return { state: put, asideM };
      },
      unit: (state, ...how) => ({ state: turnUnit(ctx, state, ...how) }),
      zone: (state, ...how) => ({ state: turnZone(state, ...how) }),
      target: (state, ...how) => ({ state: turnTarget(state, ...how) }),
    };
    const together = pivot === 'together',
      anchorsOf = new Map(found.map((ref, i) => [ref, anchors[i]]));
    const { state, done, left } = eachOf(ctx.state, found, { allOrNothing }, (now, ref) => {
      const from = together ? middle : anchorsOf.get(ref);
      return turns[ref.kind](now, ref, from, together ? angleOf(found[0], middle) : angleOf(ref, from));
    });
    for (const { ref, step } of done) if (step.asideM) aside.push({ groupId: ref.id, byDistanceM: step.asideM });
    const rotated = done.map(({ ref }) => ref);
    return { state, changed: rotated, rotated, aside, left };
  },
});

export const arrangeUnits = defineOp({
  name: 'arrange_units',
  touches: true,
  summary: 'Lays out the units of a group from its first one.',
  input: fields({ groupId: ID, layout: { enum: LAYOUT_NAMES }, 'spacingM?': { type: 'number', minimum: 0 }, 'headingDeg?': DEGREES }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.badGround,
    REFUSALS.parked,
    REFUSALS.outside,
    { code: 'TOO_TIGHT', when: 'less than 8 m between two units' },
    { code: 'NOT_FOR_CATEGORY', when: 'a static is alone in its group' },
    { code: 'HEADING_FROM_ROUTE', when: 'a heading is given, and DCS takes it from the first leg' },
  ],
  returns: { unitIds: 'ids of the units' },
  run(ctx, { groupId, layout, spacingM, headingDeg }) {
    const placement = findGroup(ctx.state, groupId),
      { table, category } = placement,
      ref = { kind: 'group', id: groupId };
    if (category === 'static') throw new Refusal('NOT_FOR_CATEGORY', { field: 'layout', category });
    if (isParked(table)) throw new Refusal('PARKED', ref);
    if (headingDeg !== undefined) requireOwnHeading(ctx.state, groupId, ref);
    const view = groupById(ctx.state, groupId),
      usual = category === 'ship' ? USUAL_SHIP_SPACING_M : USUAL_SPACING_M,
      spacing = spacingM ?? view.meta?.spacingM ?? usual,
      heading = headingDeg ?? view.headingDeg;
    const places = placesOf(layout, view.units.length, view.units[0], heading, spacing);
    if (places.some((a, i) => i > 0 && distance(a, places[0]) < MIN_SPACING_M)) throw new Refusal('TOO_TIGHT', { minimum: MIN_SPACING_M });
    const next = mapUnits(table, (unit, i) => ({ ...places[i], ...(headingDeg !== undefined && headingFields(category, headingDeg)) }));
    requireStands(ctx, next, category);
    const state = withGroupMeta(saveGroup(ctx.state, placement, next), groupId, { formation: layout, spacingM: spacing });
    return { state, changed: [ref], unitIds: view.units.map((unit) => unit.id) };
  },
});
