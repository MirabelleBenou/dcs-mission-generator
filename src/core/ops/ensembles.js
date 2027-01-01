/** Putting an ensemble on the map in one go: its groups, its pads, its zones and its drawings (src/core/ensembles.js). */
import { setIn } from '../lua.js';
import { findGroup, freeName, usedNames } from '../edit.js';
import { TOLD_THERE, withTold } from '../ensemble-told.js';
import { GROUP_SETTINGS } from '../ensembles.js';
import { takesAnything } from '../ground.js';
import { LOOK } from '../looks.js';
import { DRAWINGS, VIEWERS_OF_LAYER } from '../meta.js';
import { withOrders } from '../orders.js';
import { withMeta, withRoot } from '../state.js';
import { Refusal } from '../refusal.js';
import { addOneStatic, addSeaGroup, addVehicles } from './add.js';
import { AI_SKILLS, DEGREES, ID, NAME, ORDERS, POINT, REFUSALS, SIDE, WAYPOINT, YES_NO, defineOp, fields } from './define.js';
import { GROUP_KEYS } from './groups.js';
import { addZone } from './zones.js';

const UNIT = fields({
  type: NAME,
  pos: POINT,
  'headingDeg?': DEGREES,
  'skill?': { enum: AI_SKILLS },
  'livery?': NAME,
  'dead?': YES_NO,
  'look?': LOOK,
});
const GROUP = fields({
  category: { enum: ['vehicle', 'static', 'ship'] },
  side: SIDE,
  country: NAME,
  name: NAME,
  units: { type: 'array', minItems: 1, items: UNIT },
  'site?': { type: 'integer' },
  'route?': { type: 'array', items: WAYPOINT },
  'speedKmh?': { type: 'number', minimum: 0, maximum: 80 },
  'orders?': ORDERS,
  'lateActivation?': YES_NO,
  'settings?': GROUP_SETTINGS,
  'radio?': fields({ callsignId: ID, mhz: { type: 'number', minimum: 1, maximum: 1000 } }),
  'template?': fields({ id: NAME, level: { enum: ['easy', 'normal', 'hard'] }, points: { type: 'number', minimum: 0 } }),
  'told?': TOLD_THERE,
  'evenIfBadGround?': YES_NO,
});
const { shape, ...OF_ZONE } = addZone.input.properties;
const ZONE = { ...addZone.input, properties: OF_ZONE, required: ['name'] };
const LAYERS = {
  ...DRAWINGS,
  items: { ...DRAWINGS.items, properties: { ...DRAWINGS.items.properties, to: { enum: [...VIEWERS_OF_LAYER, null] } } },
};

/** What each kind of group does not take. */
const NOT_TAKEN = { static: ['route', 'orders', 'speedKmh', 'lateActivation', 'told'], ship: ['radio'], vehicle: ['speedKmh', 'radio'] };

function requireFields(group) {
  const { category, units } = group,
    field = NOT_TAKEN[category].find((name) => group[name] !== undefined) ?? (category !== 'static' && units.some((u) => u.look) && 'look');
  if (field) throw new Refusal('NOT_FOR_CATEGORY', { field, category });
  if (category === 'static' && units.length > 1) throw new Refusal('BAD_VALUE', { field: 'units', maxItems: 1 });
}

/** One group of it. `mains`: the first group of each site, by the number of the site and its template. */
function putGroup(asked, state, group, mains) {
  requireFields(group);
  const { category, side, country, units, site, route, speedKmh, orders, lateActivation } = group,
    { settings = {}, radio, template, told, evenIfBadGround } = group;
  const ctx = evenIfBadGround ? { ...asked, terrain: takesAnything(asked.terrain, category) } : asked,
    key = `${site} ${template?.id}`,
    main = site === undefined ? undefined : mains.get(key),
    name = freeName(group.name, usedNames(state).group),
    meta = {
      ...(template && { template: template.id, level: template.level, threatPoints: template.points }),
      ...(main !== undefined && { set: main }),
    };
  const where = { side, country, name, pos: units[0].pos, meta },
    led = { units, ...(route && { route }), lateActivation };
  const made =
    category === 'static'
      ? addOneStatic(ctx, state, { ...where, ...units[0] })
      : category === 'ship'
        ? addSeaGroup(ctx, state, { ...where, ...led, ...(speedKmh !== undefined && { speedKmh }) })
        : addVehicles(ctx, state, { ...where, ...led, orders });
  if (main === undefined) mains.set(key, made.groupId);
  const said = [
    ...Object.entries(settings).map(([setting, value]) => [[GROUP_KEYS[setting].key], value]),
    ...(radio ? [[['units', 1, 'heliport_callsign_id'], radio.callsignId], [['units', 1, 'heliport_frequency'], String(radio.mhz)]] : []),
  ];
  const own = category === 'ship' ? orders : undefined;              // `add_ships` takes none: a ship is told on its route
  const set = said.length || own ? withFields(made.state, made.groupId, said, own) : made.state;
  return { ...made, state: told ? withTold(ctx, set, made.groupId, told) : set };
}

/** A group that was just put stays new: nothing is there to be put back as it was. */
function withFields(state, groupId, said, orders = {}) {
  const { path, table, category } = findGroup(state, groupId),
    set = said.reduce((now, [at, value]) => setIn(now, at, value), table),
    next = withOrders({ id: groupId, table: set, category }, orders);
  return withRoot(state, 'mission', setIn(state.docs.mission.root, path, next));
}

/** The drawings with these layers after them, each under an id that no other has. */
function withLayers(state, layers) {
  const taken = new Set(state.meta.drawings.map(({ id }) => id));
  const added = layers.map((layer) => {
    const id = freeName(layer.id, taken);
    taken.add(id);
    return { ...layer, id };
  });
  return added.length ? withMeta(state, { drawings: [...state.meta.drawings, ...added] }) : state;
}

export const placeEnsemble = defineOp({
  name: 'place_ensemble',
  summary:
    'Puts an ensemble on the map, all or none: groups, pads, zones and drawings. It is already worked out: each says where it stands. ' +
    'A name that is taken gets a number. The groups of one `site` stay one site. A group with `evenIfBadGround` goes where it is told, ' +
    'whatever the ground, but for what is off the map: whoever asks it has told the user.',
  input: fields({
    groups: { type: 'array', items: GROUP },
    'zones?': { type: 'array', items: ZONE },
    'drawings?': LAYERS,
  }),
  refuses: [
    REFUSALS.unknownType,
    REFUSALS.unknownCountry,
    REFUSALS.notInCountry,
    REFUSALS.otherSide,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.headingFromRoute,
    { code: 'NOT_FOR_CATEGORY', when: 'a route, orders or a speed for a static, an order that no ship takes, a look for another' },
    { code: 'UNKNOWN_SHAPE', when: 'a static whose shape we do not know, and that does not say its `look`' },
    { code: 'GROUP_FULL', when: 'more than 99 units in a group' },
    { code: 'TOO_TIGHT', when: 'two ships could touch as they turn' },
    { code: 'NEED_POSITION', when: 'a zone without its middle and without its corners' },
    { code: 'NOT_FOUR_CORNERS', when: 'DCS draws zones of four corners, no more and no less' },
  ],
  returns: { groupIds: 'ids of the groups, in their order', unitIds: 'ids of all the units', zoneIds: 'ids of the zones' },
  run(ctx, { groups, zones = [], drawings = [] }) {
    const groupIds = [],
      unitIds = [],
      zoneIds = [],
      mains = new Map();
    let { state } = ctx;
    for (const group of groups) {
      const made = putGroup(ctx, state, group, mains);
      ({ state } = made);
      groupIds.push(made.groupId);
      unitIds.push(...made.unitIds);
    }
    for (const { name, ...zone } of zones) {
      const free = freeName(name, usedNames(state).zone),
        made = addZone.run({ ...ctx, state }, { ...zone, name: free, shape: zone.corners ? 'quad' : 'circle' });
      ({ state } = made);
      zoneIds.push(made.zoneId);
    }
    state = withLayers(state, drawings);
    const changed = [
      ...groupIds.map((id) => ({ kind: 'group', id })),
      ...zoneIds.map((id) => ({ kind: 'zone', id })),
      ...(drawings.length ? [{ kind: 'mission', id: 'drawings' }] : []),
    ];
    return { state, changed, groupIds, unitIds, zoneIds };
  },
});
