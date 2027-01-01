/** Putting ground groups and statics in the mission. */
import { fromJS, setIn } from '../lua.js';
import { insertGroup, freeName, nextIds, usedNames, checkName } from '../edit.js';
import { hasStock, newStock, staticGroup, vehicleGroup } from '../build.js';
import { isAircraftStatic, requireStatic, requireVehicle } from '../fitness.js';
import { pointsOf, putRoute, waypoint } from '../route.js';
import { headingTo, normalDeg, offset } from '../geo.js';
import { deckRoom, requireOnDeck, shipOn } from '../deck-room.js';
import { LAYOUT_NAMES, MAX_VEHICLES, MIN_SPACING_M, USUAL_SPACING_M, placesOf } from '../layout.js';
import { LOOK } from '../looks.js';
import { ON_ROAD } from '../kinds.js';
import { withRoot } from '../state.js';
import { defaultLivery } from '../liveries.js';
import { hasDeck, requireApart, requireShip, shipInfo } from '../hulls.js';
import { BEACONS, TUNED, USUAL_SHIP_KMH, USUAL_SHIP_SPACING_M, freeBeacons, shipGroup, usualBeacons } from '../ships.js';
import { isLoad } from '../transport.js';
import { groupById, groups, tasksAt } from '../views.js';
import { Refusal } from '../refusal.js';
import { GROUP_KEYS } from './groups.js';
import { AI_SKILLS, DEGREES, ID, META, NAME, ORDERS, POINT, REFUSALS, SIDE, WAYPOINT, YES_NO, defineOp, fields } from './define.js';

const UNIT_SPEC = fields({
  type: NAME,
  'count?': { type: 'integer', minimum: 1, maximum: MAX_VEHICLES },
  'name?': NAME,
  'skill?': { enum: AI_SKILLS },
  'pos?': POINT,
  'headingDeg?': DEGREES,
});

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

/** The units of a new ground group. Those that say where they are stand there; the others are laid out from `pos`. */
function standing(ctx, specs, names, { country, pos, headingDeg, layout, spacingM, road }) {
  const places = placesOf(layout, specs.length, pos, headingDeg, spacingM);
  return specs.map((spec, i) => {
    const { type, skill, livery } = spec,
      { x, y } = spec.pos ?? places[i];
    requireVehicle(ctx, { type, country, skill }, { x, y }, { road, index: i });
    return { name: names[i], type, skill, livery, x, y, headingDeg: spec.headingDeg ?? headingDeg };
  });
}

/** Refuses headings that a group with a route would not keep: DCS turns every unit along the first leg when it opens the mission. */
function requireNoHeading({ headingDeg, units, route = [] }) {
  if (route.length && [headingDeg, ...units.map((unit) => unit.headingDeg)].some((heading) => heading !== undefined))
    throw new Refusal('HEADING_FROM_ROUTE', { start: 'route' });
}

/** Adds one ground group. */
export function addVehicles(ctx, state, input) {
  const {
    side,
    country,
    pos,
    units,
    name,
    layout = 'column',
    spacingM = USUAL_SPACING_M,
    route = [],
    orders,
    lateActivation,
    meta,
  } = input;
  requireNoHeading(input);
  const specs = units.flatMap((spec) => Array(spec.count ?? 1).fill(spec));
  if (specs.length > MAX_VEHICLES) throw new Refusal('GROUP_FULL', { maximum: MAX_VEHICLES });
  const wanted = specs.map((spec) => (spec.count > 1 ? undefined : spec.name));
  const ids = nextIds(state, specs.length),
    names = newNames(state, name, specs[0].type, wanted),
    action = route[0]?.formation;
  // a column that is going somewhere is laid out behind its first unit, not across the road
  const headingDeg = route.length ? headingTo(pos, route[0].pos) : (input.headingDeg ?? 0);
  const placed = standing(ctx, specs, names.units, { country, pos, headingDeg, layout, spacingM, road: action === ON_ROAD });
  const built = placed.map((unit, i) => ({ id: ids.unit + i, ...unit }));
  const group = vehicleGroup({ id: ids.group, name: names.name, units: built, action, orders, lateActivation });
  const table = routed(ctx, { category: 'vehicle', side }, fromJS(group), route),
    laid = specs.some((spec) => spec.pos) ? {} : { formation: layout, spacingM };
  const next = insertGroup(ctx, state, { side, country, category: 'vehicle' }, table, {
    source: 'placed',
    role: 'placed',
    ...laid,
    ...meta,
  });
  return { state: next, groupId: ids.group, unitIds: built.map((unit) => unit.id) };
}

/** The channels that the ships of the mission have already, and the frequencies of their data links. */
export function channelsTaken(state) {
  const tasks = groups(state).filter(({ category }) => category === 'ship').flatMap(({ id }) => tasksAt(state, id, 0)),
    of = ([job, { by }]) => [job, tasks.filter(({ task }) => task === job).map(({ params }) => params[by])];
  return Object.fromEntries(Object.entries(TUNED).map(of));
}

/** The beacons of new ships, each set as usual for its type, on channels that no other has. */
function beaconsOf(ctx, state, units) {
  const taken = channelsTaken(state),
    tasks = [];
  for (const { id, type } of units) {
    const set = freeBeacons(usualBeacons(ctx.tables, type), taken);
    for (const [kind, { by }] of Object.entries(TUNED)) if (set[kind]) taken[kind].push(set[kind][by]);
    tasks.push(...Object.entries(set).map(([kind, said]) => BEACONS[kind](said, id)));
  }
  return tasks;
}

/** Adds one group of ships, with the stock of each of those that have a deck. */
export function addSeaGroup(ctx, state, input) {
  const { side, country, pos, units, name, route = [], speedKmh = USUAL_SHIP_KMH, layout = 'column', lateActivation, meta } = input,
    { spacingM = USUAL_SHIP_SPACING_M, beacons = true } = input;
  requireNoHeading(input);
  const specs = units.flatMap((spec) => Array(spec.count ?? 1).fill(spec));
  if (specs.length > MAX_VEHICLES) throw new Refusal('GROUP_FULL', { maximum: MAX_VEHICLES });
  const ids = nextIds(state, specs.length),
    { unit: used } = usedNames(state),
    // a carrier goes by its own name: it is a base, and flights are told of it
    ownName = ({ type }) => (shipInfo(ctx.tables, type)?.planes ? freeName(usualName(ctx.tables, type), used) : undefined),
    named = specs.map((spec) => (spec.count > 1 ? undefined : (spec.name ?? ownName(spec)))),
    names = newNames(state, name, usualName(ctx.tables, specs[0].type), named),
    headingDeg = route.length ? headingTo(pos, route[0].pos) : (input.headingDeg ?? 0),
    places = placesOf(layout, specs.length, pos, headingDeg, spacingM);
  const built = specs.map(({ type, skill, livery, pos: own, headingDeg: turned }, i) => {
    const { x, y } = own ?? places[i],
      place = { x, y, headingDeg: turned ?? headingDeg };
    requireShip(ctx, { type, country }, place, { index: i });
    return { id: ids.unit + i, name: names.units[i], type, skill, livery, ...place };
  });
  requireApart(ctx.tables, built);
  const tasks = beacons ? beaconsOf(ctx, state, built) : [],
    group = shipGroup(ctx.tables, { id: ids.group, name: names.name, units: built, speedKmh, tasks, lateActivation }),
    way = route.map((point) => ({ ...(point.etaS === undefined && { speedKmh }), ...point }));
  const table = routed(ctx, { category: 'ship', side }, fromJS(group), way),
    laid = specs.some((spec) => spec.pos) ? {} : { formation: layout, spacingM };
  const added = insertGroup(ctx, state, { side, country, category: 'ship' }, table, { source: 'placed', role: 'placed', ...laid, ...meta }),
    next = built.filter(({ type }) => hasDeck(ctx.tables, type)).reduce((now, { id }) => withStock(now, id, side), added);
  return { state: next, groupId: ids.group, unitIds: built.map((unit) => unit.id) };
}

/** What a group of ships is called when nobody says: as its first ship, in plain letters. */
const usualName = (tables, type) => tables.ships.types[type]?.name.en ?? type;

/** The table of a new group with the waypoints that follow its start. */
export function routed(ctx, group, table, route) {
  if (!route.length) return table;
  const whole = { ...group, table };
  return putRoute(ctx, whole, [...pointsOf(table), ...route.map((point) => waypoint(ctx, whole, point))]).table;
}

/** On no map of the game: neither F10, nor the screens of an aircraft, nor the planner. */
const HIDDEN = Object.fromEntries(['hiddenOnMap', 'hiddenOnMfd', 'hiddenOnPlanner'].map((name) => [GROUP_KEYS[name].key, true]));

/** Adds one static, with its stock when it is a depot or a helicopter pad. */
export function addOneStatic(ctx, state, input) {
  const { side, country, type, onShip, name, livery, dead, hidden, look: given, massKg, meta } = input,
    { pos, headingDeg = 0, deck } = onShip ? placeOnShip(ctx, state, input) : input;
  const drawn = requireStatic(ctx, { type, look: given }, deck ? null : pos),
    look = massKg === undefined ? drawn : { ...drawn, mass: massOf(ctx.tables, { type, look: drawn }, massKg) },
    ids = nextIds(state),
    used = usedNames(state);
  if (name !== undefined) checkName('group', name, used);
  const groupName = name ?? freeName(type.replace(/^\./, ''), used.group),
    unitName = freeName(groupName, used.unit);
  const colours = livery ?? (isAircraftStatic(look.category) ? defaultLivery(ctx.tables, type, { country, side }) : undefined);
  const group = staticGroup({
    id: ids.group,
    unitId: ids.unit,
    name: groupName,
    unitName,
    type,
    look,
    ...pos,
    headingDeg,
    livery: colours,
    dead,
    deck,
  });
  if (hidden) Object.assign(group, HIDDEN);
  const next = insertGroup(ctx, state, { side, country, category: 'static' }, fromJS(group), { source: 'placed', role: 'placed', ...meta });
  return { state: hasStock(look.category) ? withStock(next, ids.unit, side) : next, groupId: ids.group, unitIds: [ids.unit] };
}

/** The place of the map, and its heading, of a static that is put on a deck. Refused: NEED_ONE_TARGET, NO_DECK_THERE. */
function placeOnShip({ tables }, state, { onShip, pos, headingDeg }) {
  const { shipId, aheadM, rightM, turnDeg = 0 } = onShip;
  if (pos || headingDeg !== undefined) throw new Refusal('NEED_ONE_TARGET', { allowed: ['pos + headingDeg', 'onShip'] });
  const ship = requireOnDeck(state, tables, { shipId, x: aheadM, y: rightM });
  return {
    pos: offset(ship, ship.headingDeg, aheadM, rightM),
    headingDeg: normalDeg(ship.headingDeg + turnDeg),
    deck: { shipId, aheadM, rightM, turnDeg },
  };
}

/** What would be in the way of the flights of the deck that it was put on: nobody is refused, for DCS says nothing of it either. */
function saidOfDeck({ tables }, state, { type, onShip, name }) {
  if (!onShip) return [];
  const { shipId, aheadM, rightM, turnDeg = 0 } = onShip, ship = shipOn(state, shipId);
  const met = deckRoom(state, ship, tables).problemsOf({ type, x: aheadM, y: rightM, headingDeg: turnDeg }, [])
    .find(({ code }) => code === 'flight');
  const names = met?.groupIds.map((id) => groupById(state, id).name).join(', ');
  return met ? [{ code: 'DECK_IN_THE_WAY', params: { name, ship: ship.name, spot: met.spot, ...(names ? { names } : { why: 'mayCome' }) },
    refs: met.groupIds.map((id) => ({ kind: 'group', id })) }] : [];
}

/**
 * The mass that somebody gives a crate. Refused: NOT_A_LOAD, and BAD_VALUE for what no crate weighs. Beyond what the DCS editor proposes
 * for its type (`crateRange`), DCS was seen to keep the mass that the file has.
 */
export function massOf(tables, unit, massKg) {
  const [minKg, maxKg] = tables.transports.crateKg;
  if (!isLoad(unit)) throw new Refusal('NOT_A_LOAD', { type: unit.type });
  if (massKg < minKg || massKg > maxKg) throw new Refusal('BAD_VALUE', { field: 'massKg', minimum: minKg, maximum: maxKg });
  return massKg;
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
    REFUSALS.headingFromRoute,
    { code: 'GROUP_FULL', when: 'more than 99 units' },
  ],
  returns: { groupId: 'id of the group', unitIds: 'ids of its units' },
  run(ctx, input) {
    const { state, ...ids } = addVehicles(ctx, ctx.state, input);
    return { state, ...ids, changed: [{ kind: 'group', id: ids.groupId }] };
  },
});

export const addShips = defineOp({
  name: 'add_ships',
  summary: 'Puts a group of ships on the sea. A carrier has its usual beacons, on channels that no other ship has, and its stock.',
  input: fields({
    side: SIDE,
    country: NAME,
    pos: POINT,
    units: { type: 'array', minItems: 1, items: UNIT_SPEC },
    'name?': NAME,
    'headingDeg?': DEGREES,
    'speedKmh?': { type: 'number', minimum: 0, maximum: 80 },
    'layout?': { enum: LAYOUT_NAMES },
    'spacingM?': { type: 'number', minimum: MIN_SPACING_M },
    'route?': { type: 'array', items: WAYPOINT },
    'beacons?': YES_NO,
    'lateActivation?': YES_NO,
    'meta?': META,
  }),
  refuses: [
    REFUSALS.unknownType,
    REFUSALS.unknownCountry,
    REFUSALS.notInCountry,
    REFUSALS.otherSide,
    { code: 'BAD_GROUND', when: 'a hull would be on land, or a leg of the route crosses it' },
    REFUSALS.outside,
    REFUSALS.nameTaken,
    REFUSALS.noTime,
    REFUSALS.speedAndTime,
    REFUSALS.notForCategory,
    REFUSALS.headingFromRoute,
    { code: 'TOO_TIGHT', when: 'two hulls could touch as they turn; `minimum` says how far apart they go' },
    { code: 'GROUP_FULL', when: 'more than 99 ships' },
  ],
  returns: { groupId: 'id of the group', unitIds: 'ids of its ships' },
  run(ctx, input) {
    const { state, ...ids } = addSeaGroup(ctx, ctx.state, input);
    return { state, ...ids, changed: [{ kind: 'group', id: ids.groupId }] };
  },
});

const MASS = { type: 'number', minimum: 1 },
  NOT_A_LOAD = { code: 'NOT_A_LOAD', when: 'a mass for a static that is no crate' };

export const addStatic = defineOp({
  name: 'add_static',
  summary:
    'Puts a building, or any static, on the map at `pos`, or on the deck of a ship with `onShip`: so many metres ahead of its point ' +
    'and to starboard, turned from its heading. It is then tied to the ship, which takes it along.',
  input: fields({
    side: SIDE,
    country: NAME,
    type: NAME,
    'pos?': POINT,
    'headingDeg?': DEGREES,
    'onShip?': fields({ shipId: ID, aheadM: { type: 'number' }, rightM: { type: 'number' }, 'turnDeg?': DEGREES }),
    'name?': NAME,
    'livery?': NAME,
    'dead?': YES_NO,
    'hidden?': YES_NO,
    'massKg?': MASS,
    'look?': LOOK,
    'meta?': META,
  }),
  refuses: [
    NOT_A_LOAD,
    { code: 'UNKNOWN_SHAPE', when: 'a static whose shape we do not know, and that does not say its `look`: what `UnitView` gives' },
    { code: 'NEED_ONE_TARGET', when: '`pos` and `onShip` together, or neither' },
    {
      code: 'NO_DECK_THERE',
      when: '`why`: `ship`, that unit is no ship; `plan`, we do not know its deck; `outside`, the place is not on it',
    },
    REFUSALS.unknownCountry,
    REFUSALS.otherSide,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.nameTaken,
  ],
  returns: { groupId: 'id of the group', unitId: 'id of the unit' },
  run(ctx, input) {
    if (!input.pos && !input.onShip) throw new Refusal('NEED_ONE_TARGET', { allowed: ['pos', 'onShip'] });
    const {
      state,
      groupId,
      unitIds: [unitId],
    } = addOneStatic(ctx, ctx.state, input);
    const warnings = saidOfDeck(ctx, state, { ...input, name: groupById(state, groupId).name });
    return { state, groupId, unitId, changed: [{ kind: 'group', id: groupId }], warnings };
  },
});

const PIECE = fields({ type: NAME, pos: POINT, 'headingDeg?': DEGREES, 'skill?': { enum: AI_SKILLS }, 'name?': NAME, 'look?': LOOK });
const PIECES = fields({
  category: { enum: ['vehicle', 'static', 'ship'] },
  units: { type: 'array', minItems: 1, items: PIECE },
  'name?': NAME,
  'country?': NAME,
  'route?': { type: 'array', items: WAYPOINT },
  'orders?': ORDERS,
  'speedKmh?': { type: 'number', minimum: 0, maximum: 80 },
});

/**
 * The statics of a piece of a template. The name of the piece is that of the first, and the others have it with a number.
 * Refused: NOT_FOR_CATEGORY, for what a static does not take.
 */
function staticPieces(units, name, rest) {
  const field = Object.keys(rest).find((key) => rest[key] !== undefined) ?? (units.some((unit) => unit.skill !== undefined) && 'skill');
  if (field) throw new Refusal('NOT_FOR_CATEGORY', { field, category: 'static' });
  return units.map((unit, i) => (name ? { name: i ? `${name}-${i + 1}` : name, ...unit } : unit));
}

/** The vehicles of a piece. Refused: NOT_FOR_CATEGORY, for a look: DCS knows how to draw each of them. */
function vehiclePieces(units) {
  if (units.some((unit) => unit.look)) throw new Refusal('NOT_FOR_CATEGORY', { field: 'look', category: 'vehicle' });
  return units;
}

/** The ships of a piece. Refused: NOT_FOR_CATEGORY, for a look or for orders: a ship is told what to do on its route. */
function shipPieces(units, orders) {
  const field = orders ? 'orders' : units.some((unit) => unit.look) && 'look';
  if (field) throw new Refusal('NOT_FOR_CATEGORY', { field, category: 'ship' });
  return units;
}

export const placeTemplate = defineOp({
  name: 'place_template',
  summary: 'Puts the groups of a template on the map, all or none. The template is already worked out: each unit says where it stands.',
  input: fields({
    templateId: NAME,
    level: { enum: ['easy', 'normal', 'hard'] },
    side: SIDE,
    country: NAME,
    groups: { type: 'array', minItems: 1, items: PIECES },
    'threatPoints?': { type: 'number', minimum: 0 },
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
    REFUSALS.headingFromRoute,
    { code: 'NOT_FOR_CATEGORY', when: 'a route, orders or a skill for statics, a look for vehicles' },
    { code: 'UNKNOWN_SHAPE', when: 'a static whose shape we do not know, and that does not say its `look`: what `UnitView` gives' },
    { code: 'GROUP_FULL', when: 'more than 99 units' },
    { code: 'TOO_TIGHT', when: 'two ships could touch as they turn' },
  ],
  returns: { groupIds: 'ids of the groups, one for each static', unitIds: 'ids of all the units', threatPoints: 'what the template costs' },
  run(ctx, { templateId, level, side, country, groups, threatPoints = 0, meta }) {
    const groupIds = [],
      unitIds = [];
    let { state } = ctx;
    const put = (add, input) => {
      // the first group carries the points of the whole, so that adding up the groups gives the right sum; the others name the first
      const [main] = groupIds,
        notes = { template: templateId, level, threatPoints: main ? 0 : threatPoints, ...(main && { set: main }), ...meta },
        made = add(ctx, state, { side, country, ...input, meta: notes });
      ({ state } = made);
      groupIds.push(made.groupId);
      unitIds.push(...made.unitIds);
    };
    for (const { category, units, country: own = country, name, ...rest } of groups) {
      if (rest.speedKmh !== undefined && category !== 'ship') throw new Refusal('NOT_FOR_CATEGORY', { field: 'speedKmh', category });
      if (category === 'ship') {
        const pieces = shipPieces(units, rest.orders);
        put(addSeaGroup, { country: own, ...(name && { name }), pos: units[0].pos, units: pieces, ...rest });
        continue;
      }
      if (category === 'vehicle')
        put(addVehicles, { country: own, ...(name && { name }), pos: units[0].pos, units: vehiclePieces(units), ...rest });
      else for (const piece of staticPieces(units, name, rest)) put(addOneStatic, { country: own, ...piece });
    }
    return { state, groupIds, unitIds, threatPoints, changed: groupIds.map((id) => ({ kind: 'group', id })) };
  },
});
