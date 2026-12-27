/** Turning things, and laying out the units of a group. */
import { assign, get, list, relist, setIn } from '../lua.js';
import { centre, degrees, distance, headingTo, normalDeg, turn } from '../geo.js';
import { findGroup, findUnit, findZone, mapUnits, putZone, saveGroup } from '../edit.js';
import { headingFields, isParked, pointsOf } from '../route.js';
import { LAYOUT_NAMES, MIN_SPACING_M, USUAL_SPACING_M, placesOf } from '../layout.js';
import { groupById } from '../views.js';
import { withGroupMeta, withMeta } from '../state.js';
import { Refusal } from '../refusal.js';
import { DEGREES, ID, POINT, REFUSALS, defineOp, fields, refs } from './define.js';
import { MOVABLE, anchorOf, requireStands, unitIn } from './place.js';
import { resolveRefs } from './refs.js';

const OWN_HEADING = ['groundCold', 'groundHot'];
const placeOf = (table) => ({ x: get(table, 'x'), y: get(table, 'y') });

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

function turnGroup(ctx, state, ref, pivot, byDeg) {
  const placement = findGroup(state, ref.id),
    { table, category } = placement;
  requireOwnHeading(state, ref.id, ref);
  if (isParked(table)) throw new Refusal('PARKED', ref);
  const turned = (t) => assign(t, turn(placeOf(t), pivot, byDeg)),
    heading = (t) => degrees(get(t, 'heading') ?? 0) + byDeg;
  const units = get(table, 'units'),
    point = pointsOf(table)[0];
  let next = setIn(
    table,
    ['units'],
    relist(
      units,
      list(units).map((unit) => assign(turned(unit), headingFields(category, heading(unit)))),
    ),
  );
  next = setIn(assign(next, placeOf(get(next, 'units', 1))), ['route', 'points', 1], turned(point));
  if (category === 'static') next = setIn(next, ['heading'], get(next, 'units', 1, 'heading'));
  requireStands(ctx, next, category);
  return saveGroup(state, placement, next);
}

function turnUnit(ctx, state, ref, pivot, byDeg) {
  const placement = findUnit(state, ref.id),
    { table, category } = placement,
    groupId = get(table, 'groupId');
  if (category === 'static') return turnGroup(ctx, state, { kind: 'group', id: groupId }, pivot, byDeg);
  requireOwnHeading(state, groupId, ref);
  if (isParked(table)) throw new Refusal('PARKED', ref);
  const heading = degrees(get(unitIn(table, ref.id), 'heading') ?? 0) + byDeg;
  return saveGroup(
    state,
    placement,
    mapUnits(table, (unit) => (get(unit, 'unitId') === ref.id ? headingFields(category, heading) : null)),
  );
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
  summary: 'Turns things: each on its own first unit, or all together around their middle.',
  input: fields({
    refs: refs(MOVABLE),
    'headingDeg?': DEGREES,
    'byDeg?': DEGREES,
    'faceTo?': POINT,
    'pivot?': { enum: ['each', 'together'] },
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
  returns: { rotated: 'the refs that turned' },
  run(ctx, { refs: wanted, headingDeg, byDeg, faceTo, pivot = 'each' }) {
    if ([headingDeg, byDeg, faceTo].filter((given) => given !== undefined).length !== 1) {
      throw new Refusal('NEED_ONE_TARGET', { allowed: ['headingDeg', 'byDeg', 'faceTo'] });
    }
    const found = resolveRefs(ctx.state, wanted),
      anchors = found.map((ref) => anchorOf(ctx.state, ref)),
      middle = centre(anchors);
    const angleOf = (ref, from) => byDeg ?? (headingDeg ?? headingTo(from, faceTo)) - headingOf(ctx.state, ref);
    const turns = {
      group: turnGroup,
      unit: turnUnit,
      zone: (_, ...rest) => turnZone(...rest),
      target: (_, ...rest) => turnTarget(...rest),
    };
    const state = found.reduce((s, ref, i) => {
      const together = pivot === 'together';
      return turns[ref.kind](ctx, s, ref, together ? middle : anchors[i], together ? angleOf(found[0], middle) : angleOf(ref, anchors[i]));
    }, ctx.state);
    return { state, changed: found, rotated: found };
  },
});

export const arrangeUnits = defineOp({
  name: 'arrange_units',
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
      spacing = spacingM ?? view.meta?.spacingM ?? USUAL_SPACING_M,
      heading = headingDeg ?? view.headingDeg;
    const places = placesOf(layout, view.units.length, view.units[0], heading, spacing);
    if (places.some((a, i) => i > 0 && distance(a, places[0]) < MIN_SPACING_M)) throw new Refusal('TOO_TIGHT', { minimum: MIN_SPACING_M });
    const next = mapUnits(table, (unit, i) => ({ ...places[i], ...(headingDeg !== undefined && headingFields(category, headingDeg)) }));
    requireStands(ctx, next, category);
    const state = withGroupMeta(saveGroup(ctx.state, placement, next), groupId, { formation: layout, spacingM: spacing });
    return { state, changed: [ref], unitIds: view.units.map((unit) => unit.id) };
  },
});
