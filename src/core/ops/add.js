/** Putting ground groups and statics in the mission. */
import { fromJS, setIn } from '../lua.js';
import { insertGroup, freeName, nextIds, usedNames, checkName } from '../edit.js';
import { hasStock, newStock, staticGroup, staticLook, vehicleGroup } from '../build.js';
import { pointsOf, putRoute, waypoint } from '../route.js';
import { requireGround } from '../ground.js';
import { LAYOUT_NAMES, MIN_SPACING_M, USUAL_SPACING_M, placesOf } from '../layout.js';
import { countryHas, typeInfo } from '../tables.js';
import { withRoot } from '../state.js';
import { Refusal } from '../refusal.js';
import { AI_SKILLS, DEGREES, META, NAME, ORDERS, POINT, REFUSALS, SIDE, WAYPOINT, YES_NO, defineOp, fields } from './define.js';

const MAX_VEHICLES = 99;
const UNIT_SPEC = fields({
  type: NAME,
  'count?': { type: 'integer', minimum: 1, maximum: MAX_VEHICLES },
  'name?': NAME,
  'skill?': { enum: AI_SKILLS },
  'pos?': POINT,
  'headingDeg?': DEGREES,
});

/** Refuses a type that DCS does not have, or that the country does not. */
export function requireType(tables, category, type, country) {
  if (!typeInfo(tables, category, type)) throw new Refusal('UNKNOWN_TYPE', { category, type });
  if (!countryHas(tables, country, category, type)) throw new Refusal('TYPE_NOT_IN_COUNTRY', { country, type });
}

/** Names for a group and its units, all free. A name that was asked for is refused when it is taken; one that we make up is changed. */
export function newNames(state, wanted, made, unitNames) {
  const used = usedNames(state),
    name = wanted ?? freeName(made, used.group);
  if (wanted !== undefined) checkName('group', wanted, used);
  const units = unitNames.map((unitName, i) => {
    if (unitName !== undefined) checkName('unit', unitName, used);
    const free = unitName ?? freeName(`${name}-${i + 1}`, used.unit);
    used.unit.add(free);
    return free;
  });
  return { name, units };
}

/** Adds one ground group. Units that say where they are stand there; the others are laid out from `pos`. */
export function addVehicles(ctx, state, input) {
  const {
    side,
    country,
    pos,
    units,
    name,
    headingDeg = 0,
    layout = 'column',
    spacingM = USUAL_SPACING_M,
    route = [],
    orders,
    meta,
  } = input;
  const specs = units.flatMap((spec) => Array(spec.count ?? 1).fill(spec));
  if (specs.length > MAX_VEHICLES) throw new Refusal('GROUP_FULL', { maximum: MAX_VEHICLES });
  const ids = nextIds(state),
    names = newNames(
      state,
      name,
      specs[0].type,
      specs.map((spec) => (spec.count > 1 ? undefined : spec.name)),
    );
  const places = placesOf(layout, specs.length, pos, headingDeg, spacingM),
    road = route[0]?.formation === 'On Road';
  const built = specs.map((spec, i) => {
    requireType(ctx.tables, 'vehicle', spec.type, country);
    const at = spec.pos ?? places[i];
    requireGround(ctx.terrain, 'vehicle', at, { road }, { index: i, type: spec.type });
    return {
      id: ids.unit + i,
      name: names.units[i],
      type: spec.type,
      skill: spec.skill,
      x: at.x,
      y: at.y,
      headingDeg: spec.headingDeg ?? headingDeg,
    };
  });
  const action = route[0]?.formation,
    group = vehicleGroup({ id: ids.group, name: names.name, units: built, action, orders, lateActivation: input.lateActivation });
  const table = routed(ctx, 'vehicle', fromJS(group), route),
    laid = specs.some((spec) => spec.pos) ? {} : { formation: layout, spacingM };
  const next = insertGroup(ctx, state, { side, country, category: 'vehicle' }, table, {
    source: 'placed',
    role: 'placed',
    ...laid,
    ...meta,
  });
  return { state: next, groupId: ids.group, unitIds: built.map((unit) => unit.id) };
}

/** The table of a new group with the waypoints that follow its start. */
export function routed(ctx, category, table, route) {
  if (!route.length) return table;
  return putRoute(ctx, { table, category }, [...pointsOf(table), ...route.map((point) => waypoint(ctx, category, point))]).table;
}

/** Adds one static, with its stock when it is a depot or a helicopter pad. */
export function addOneStatic(ctx, state, { side, country, type, pos, headingDeg = 0, name, livery, dead, meta }) {
  const look = staticLook(ctx.tables, type),
    aircraft = look.category === 'Planes' || look.category === 'Helicopters';
  requireGround(ctx.terrain, 'static', pos, { aircraft }, { type });
  const ids = nextIds(state),
    used = usedNames(state);
  if (name !== undefined) checkName('group', name, used);
  const groupName = name ?? freeName(type.replace(/^\./, ''), used.group),
    unitName = freeName(groupName, used.unit);
  const group = staticGroup({ id: ids.group, unitId: ids.unit, name: groupName, unitName, type, look, ...pos, headingDeg, livery, dead });
  const next = insertGroup(ctx, state, { side, country, category: 'static' }, fromJS(group), { source: 'placed', role: 'placed', ...meta });
  return { state: hasStock(look.category) ? withStock(next, ids.unit, side) : next, groupId: ids.group, unitIds: [ids.unit] };
}

/** The state with a stock for a unit: DCS wants one for each depot and each pad. */
export function withStock(state, unitId, side) {
  const { warehouses } = state.docs;
  return warehouses ? withRoot(state, 'warehouses', setIn(warehouses.root, ['warehouses', unitId], newStock(side))) : state;
}

export const addGroup = defineOp({
  name: 'add_group',
  summary: 'Puts a ground group on the map.',
  input: fields({
    side: SIDE,
    country: NAME,
    pos: POINT,
    units: { type: 'array', minItems: 1, items: UNIT_SPEC },
    'name?': NAME,
    'headingDeg?': DEGREES,
    'layout?': { enum: LAYOUT_NAMES },
    'spacingM?': { type: 'number', minimum: MIN_SPACING_M },
    'route?': { type: 'array', items: WAYPOINT },
    'orders?': ORDERS,
    'lateActivation?': YES_NO,
    'meta?': META,
  }),
  refuses: [
    REFUSALS.unknownType,
    REFUSALS.unknownCountry,
    REFUSALS.notInCountry,
    REFUSALS.otherSide,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.nameTaken,
    REFUSALS.noTime,
    REFUSALS.speedAndTime,
    REFUSALS.notForCategory,
    { code: 'GROUP_FULL', when: 'more than 99 units' },
  ],
  returns: { groupId: 'id of the group', unitIds: 'ids of its units' },
  run(ctx, input) {
    const { state, ...ids } = addVehicles(ctx, ctx.state, input);
    return { state, ...ids, changed: [{ kind: 'group', id: ids.groupId }] };
  },
});
