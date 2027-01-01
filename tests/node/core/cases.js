/**
 * For every operation, an input that works, and for every refusal it declares, an input that brings it. The tests go through these lists,
 * so an
 * operation or a refusal that is added without a case fails.
 */
import { WEATHER_REFUSED } from './weather-cases.js';
import { TRIGGER_BEFORE, TRIGGER_REFUSED, TRIGGER_WORKS } from '../triggers/cases.js';
import { EQUIPMENT_REFUSED, EQUIPMENT_WORKS } from './equipment-cases.js';
import { RED_DOT as DOT } from './dots.js';

const at = (x, y) => ({ x, y });
const group = (id) => ({ kind: 'group', id });
const unit = (id) => ({ kind: 'unit', id });
const zone = (id) => ({ kind: 'zone', id });
const NOWHERE = at(0, 900000),
  LAKE = at(-12000, 52500),
  WOOD = at(-25500, 62000),
  FREE = at(1000, 2000);

const tanks = { side: 'red', country: 'USSR', pos: FREE, units: [{ type: 'T-55', count: 3 }] };
const hind = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', airbaseId: 14 };
const viper = { side: 'blue', country: 'USA', type: 'F-16C_50', count: 1, player: true, start: 'parkingHot', airbaseId: 16 };
const { airbaseId, ...anywhere } = hind;
const inTheAir = { ...anywhere, start: 'air', pos: at(0, 0) };
const SEA = at(-340000, 0);
const fleet = { side: 'blue', country: 'USA', pos: SEA, units: [{ type: 'Stennis' }, { type: 'PERRY' }] };
/** The fleet as it is put before a case: its group is then 15, its carrier 142. */
const AFLOAT = ['add_ships', fleet];
const tanker = { side: 'blue', country: 'USA', type: 'KC-135', from: at(0, 100000), to: at(0, 160000) };
const depot = { side: 'red', country: 'USSR', type: 'Warehouse', pos: FREE };
const site = {
  templateId: 'east-sa6',
  level: 'normal',
  side: 'red',
  country: 'USSR',
  threatPoints: 6,
  groups: [
    {
      category: 'vehicle',
      units: [
        { type: 'Kub 1S91 str', pos: at(0, 0) },
        { type: 'Kub 2P25 ln', pos: at(90, 0), headingDeg: 10 },
      ],
      orders: { alarm: 2 },
    },
    {
      category: 'static',
      units: [
        { type: 'FARP Tent', pos: at(-50, 0) },
        { type: 'Container brown', pos: at(-50, 30) },
      ],
    },
  ],
};
const withPiece = (piece) => ({ ...site, groups: [{ category: 'vehicle', units: [{ type: 'T-55', pos: FREE, ...piece }] }] });
const onRoute = (point) => ({ ...site, groups: [{ category: 'vehicle', units: [{ type: 'T-55', pos: FREE }], route: [point] }] });
const waypoint = { pos: at(-10000, 65000) };
const guards = { category: 'vehicle', side: 'red', country: 'USSR', name: 'Guards', units: [{ type: 'T-55', pos: FREE }] };
const withGroup = (given) => ({ groups: [{ ...guards, ...given }] });
/** An ensemble with something of each kind: a pad and its truck, a column, a building, a ship, two zones and a layer. */
const camp = {
  groups: [
    { ...guards, name: 'Camp', category: 'static', site: 0, units: [{ type: 'FARP', pos: FREE }], radio: { callsignId: 3, mhz: 131.5 } },
    { ...guards, name: 'Camp', site: 0, units: [{ type: 'ATZ-10', pos: at(1000, 2080), headingDeg: 270, skill: 'High' }], hidden: true },
    {
      ...guards,
      site: 1,
      units: [{ type: 'T-55', pos: at(2000, 2000), livery: 'winter' }, { type: 'T-55', pos: at(1960, 2000) }],
      route: [{ pos: at(5000, 2000), formation: 'Vee' }],
      orders: { alarm: 2 },
      lateActivation: true,
      template: { id: 'east-tanks', level: 'normal', points: 4 },
    },
    { ...guards, name: 'Stores', category: 'static', country: 'Syria', units: [{ type: 'Warehouse', pos: at(1300, 2300), dead: true }] },
    { ...guards, name: 'In the lake', units: [{ type: 'T-55', pos: LAKE }], evenIfBadGround: true },
    { ...guards, name: 'Patrol', category: 'ship', side: 'blue', country: 'USA', units: [{ type: 'PERRY', pos: SEA }], speedKmh: 20 },
  ],
  zones: [
    { name: 'Camp', pos: FREE, radiusM: 300, color: '#ff000040', properties: { what: 'camp' } },
    { name: 'Gate', corners: [at(0, 0), at(100, 0), at(100, 100), at(0, 100)], hidden: true },
  ],
  drawings: [{ id: 'Camp', name: 'Camp', to: 'red', items: [{ type: 'point', name: 'Well', lat: 35, lon: 37 }] }],
};
const MK_82 = '{BCE4E030-38E9-423E-98ED-24BE3DA87C32}',
  S_8 = '{6A4B9E69-64FE-439a-9163-3A87FB6A4D81}';
const bridge = { kind: 'bridge', pos: at(500, 500), headingDeg: 30, lengthM: 90, widthM: 10 };

/** An input that works for each operation that changes the mission. Those that read are tried in read.test.js. */
export const WORKS = {
  new_mission: { theatre: 'Syria', date: '1984-02-29', startS: 3600, sides: 'modern' },
  add_group: {
    ...tanks,
    name: 'Tanks',
    route: [{ pos: at(5000, 2000), formation: 'Vee' }],
    orders: { roe: 4, invisible: true },
    lateActivation: true,
  },
  add_flight: {
    ...hind,
    route: [
      { pos: at(0, 60000), altM: 50 },
      { pos: at(0, 0), type: 'land', airbaseId: 14 },
    ],
  },
  add_static: { ...depot, headingDeg: 45, name: 'Depot 2', dead: true },
  place_template: site,
  place_ensemble: camp,
  add_ships: { ...fleet, route: [{ pos: at(-340000, 60000) }], speedKmh: 45, name: 'Fleet', layout: 'wedge', spacingM: 2000 },
  duplicate_objects: { refs: [group(13), group(4), zone(2), group(6)], to: at(50000, 1000), count: 2 },
  move_objects: { refs: [group(3), unit(42), zone(1), group(6)], byBearingDeg: 90, byDistanceM: 250 },
  rotate_objects: { refs: [group(4), group(6), zone(2)], byDeg: 30, pivot: 'together' },
  arrange_units: { groupId: 4, layout: 'line', spacingM: 60 },
  delete_objects: { refs: [group(5), unit(33), zone(2)], evenIfReferenced: true },
  change_side: { groupId: 13, country: 'France' },
  change_sides: {
    changes: [
      { groupId: 13, country: 'France' },
      { groupId: 4, country: 'USA' },
    ],
  },
  set_group: {
    groupId: 3,
    name: 'Column',
    hiddenOnMap: true,
    lateActivation: true,
    spawnChancePct: 50,
    orders: { roe: 3, immortal: true },
  },
  lock_groups: { groupIds: [3, 4], locked: true },
  copy_settings: { fromGroupId: 3, toGroupIds: [4, 5], sections: ['orders', 'skill'] },
  set_ship: { unitId: 101, frequencyMhz: 310, tacan: { channel: 74, band: 'X' }, icls: { channel: 1 }, acls: {}, link4: null },
  set_rescue: { unitId: 101, on: true },
  turn_into_wind: { groupId: 15 },
  add_support: { ...tanker, tacan: { channel: 52, band: 'Y' } },
  set_support: { groupId: 12, headingDeg: 45, altM: 7000, speedKmh: 760, tacan: null, dataLink: false },
  add_escort: { groupId: 12, count: 2 },
  set_refuelling: { groupId: 11, tankerId: 12 },
  add_unit: { groupId: 3, skill: 'High' },
  set_flight_type: { groupId: 11, type: 'F-15C' },
  set_unit: { unitId: 111, callsign: 'Uzi21', onboard: '42', livery: 'other', name: 'Lead' },
  set_payload: { groupId: 11, loadout: 'sead-1994', flare: 30 },
  set_task: { groupId: 11, task: 'SEAD' },
  set_route: { groupId: 5, points: [{ pos: at(-22000, 70000) }, { pos: at(-22000, 75000), etaS: 1200 }], followRoads: false },
  add_waypoint: { groupId: 3, point: waypoint, afterIndex: 1 },
  set_team_hour: { groupId: 15 },
  move_waypoint: { groupId: 3, index: 2, to: at(-10000, 62000) },
  set_waypoint: { groupId: 3, index: 1, speedKmh: 20, name: 'Halt' },
  delete_waypoint: { groupId: 3, index: 1 },
  set_road_mode: { groupId: 3, follow: false, offRoadFormation: 'Vee' },
  add_zone: { name: 'New', shape: 'circle', pos: FREE, radiusM: 300, color: '#ff000080', properties: { ROLE: 'x' } },
  set_zone: { zoneId: 2, name: 'Old bridge', corners: [at(0, 0), at(0, 10), at(10, 10), at(10, 0)], hidden: true },
  add_target: { ...bridge, name: 'The bridge' },
  set_target: { targetId: 1, pos: at(600, 600), kind: 'building' },
  restore_group: { groupId: 3 },
  set_objective: { groupId: 4 },
  set_airbase: { airbaseId: 44, side: 'red' },
  set_country_side: { country: 'Finland', side: 'blue' },
  set_generator: { order: { genre: 'strike', seed: 'A' }, refused: [{ role: 'convoy', code: 'NO_ROAD' }], summary: { budget: 12 } },
  set_drawings: { layers: [{ id: 'l1', name: 'Drawn', visible: true, items: [{ id: 'i1', type: 'circle', radiusNm: 5 }] }] },
  show_drawings: { layerId: 'l1', to: 'all' },
  write_drawings: { drawings: [{ kind: 'circle', to: 'blue', name: 'Ring', colour: '#ff0000', pos: FREE, radiusM: 5000 }] },
  set_briefing_line: { key: 'fr.known.situation.when', text: 'La veille.', from: 'Le jour.' },
  set_briefing_maps: { blue: DOT },
  set_date_time: { date: '1990-12-31', startS: 0 },
  set_weather: {
    mode: 'preset',
    preset: 'RainyPreset1',
    cloudBaseM: 900,
    winds: [{ altM: 0, fromDeg: 270, speedKmh: 18 }],
    fog: { visibilityM: 2000, thicknessM: 100 },
  },
  set_briefing: { title: 'Two bridges', situation: 'Line one\nLine « two »', redTask: '', neutralTask: 'x' },
  apply_batch: {
    label: 'Both',
    operations: [
      { op: 'add_group', input: tanks },
      { op: 'delete_objects', input: { refs: [group('$0.groupId')] } },
      { op: 'add_static', input: depot },
    ],
  },
  ...EQUIPMENT_WORKS,
  ...TRIGGER_WORKS,
};

/** What must be done first on a mission for some of the inputs. */
/** Two flights that are told to work together, the first one ten minutes late. */
const teamOfTwo = {
  order: { side: 'red' },
  refused: [],
  summary: {
    package: {
      atS: 3600,
      flights: [{ name: 'Late', role: 'strike', atS: 4200, wantedS: 3600 }, { name: 'Cover', role: 'cap' }].map((flight) => (
        { crew: 'players', startS: 0, takeOffS: 900, onStationS: 4200, untilS: 4200, key: 1, ...flight })),
    },
  },
};
const over = [{ pos: at(0, 0), etaS: 4200, speedKmh: 200 }, { pos: at(9000, 0) }];

export const BEFORE = {
  set_team_hour: [
    ['add_flight', { ...inTheAir, name: 'Late', route: over }],
    ['add_flight', { ...inTheAir, name: 'Cover', route: over }],
    ['set_generator', teamOfTwo],
  ],
  set_target: [['add_target', bridge]],
  turn_into_wind: [AFLOAT],
  show_drawings: [['set_drawings', { layers: [{ id: 'l1', name: 'Drawn', items: [] }] }]],
  restore_group: [['set_waypoint', { groupId: 3, index: 1, name: 'Halt' }]],
  ...TRIGGER_BEFORE,
};

/** `[operation, code, input, operations to run first]`. The terrain is there, unless the code says that it is not. */
export const REFUSED = [
  ['new_mission', 'UNKNOWN_THEATRE', { theatre: 'Atlantis' }],
  ['new_mission', 'BAD_VALUE', { theatre: 'Syria', date: '1985-02-29' }],

  ['add_group', 'UNKNOWN_TYPE', { ...tanks, units: [{ type: 'T-1000' }] }],
  ['add_group', 'UNKNOWN_COUNTRY', { ...tanks, country: 'Atlantis' }],
  ['add_group', 'TYPE_NOT_IN_COUNTRY', { ...tanks, units: [{ type: 'M-1 Abrams' }] }],
  ['add_group', 'COUNTRY_ON_OTHER_SIDE', { ...tanks, side: 'blue' }],
  ['add_group', 'BAD_GROUND', { ...tanks, pos: LAKE }],
  ['add_group', 'OUTSIDE_THEATRE', { ...tanks, pos: NOWHERE }],
  ['add_group', 'NAME_TAKEN', { ...tanks, name: 'Convoy' }],
  ['add_group', 'UNREACHABLE_TIME', { ...tanks, route: [{ pos: at(90000, 0), etaS: 60 }] }],
  ['add_group', 'SPEED_AND_TIME', { ...tanks, route: [{ pos: at(9000, 0), etaS: 6000, speedKmh: 5 }] }],
  ['add_group', 'NOT_FOR_CATEGORY', { ...tanks, route: [{ pos: at(9000, 0), type: 'land' }] }],
  ['add_group', 'HEADING_FROM_ROUTE', { ...tanks, headingDeg: 5, route: [waypoint] }],
  ['add_group', 'GROUP_FULL', { ...tanks, units: [{ type: 'T-55', count: 99 }, { type: 'T-55' }] }],

  ['add_flight', 'UNKNOWN_TYPE', { ...hind, type: 'T-55' }],
  ['add_flight', 'UNKNOWN_COUNTRY', { ...hind, country: 'Atlantis' }],
  ['add_flight', 'TYPE_NOT_IN_COUNTRY', { ...hind, type: 'F-14B' }],
  ['add_flight', 'COUNTRY_ON_OTHER_SIDE', { ...inTheAir, side: 'blue', route: [waypoint] }],
  ['add_flight', 'NAME_TAKEN', { ...hind, name: 'Viper' }],
  ['add_flight', 'BAD_GROUND', { ...inTheAir, start: 'groundCold', pos: LAKE }],
  ['add_flight', 'OUTSIDE_THEATRE', { ...inTheAir, pos: NOWHERE, route: [waypoint] }],
  ['add_flight', 'UNREACHABLE_TIME', { ...hind, route: [{ pos: at(0, 0), etaS: 10 }] }],
  ['add_flight', 'SPEED_AND_TIME', { ...hind, route: [{ pos: at(0, 0), etaS: 9000, speedKmh: 5 }] }],
  ['add_flight', 'NOT_FOUND', { ...hind, airbaseId: airbaseId + 985 }],
  ['add_flight', 'NOT_FLYABLE', { ...hind, type: 'Mi-26' }],
  ['add_flight', 'NEED_AIRBASE', { ...inTheAir, start: 'runway' }],
  ['add_flight', 'NEED_POSITION', { ...hind, start: 'air' }],
  ['add_flight', 'NO_TERRAIN_DATA', hind],
  ['add_flight', 'NO_STAND', { ...hind, count: 3 }],
  ['add_flight', 'STAND_TAKEN', { ...viper, stands: ['10'] }],
  ['add_flight', 'WRONG_STAND', { ...viper, stands: ['13'] }],
  ['add_flight', 'AIRBASE_NOT_FRIENDLY', { ...viper, airbaseId: 14, type: 'UH-1H' }],
  ['add_flight', 'FEW_POINTS', inTheAir],
  ['add_flight', 'BAD_CALLSIGN', { ...viper, callsign: 'Nobody1' }],
  ['add_flight', 'HEADING_FROM_ROUTE', { ...inTheAir, headingDeg: 5, route: [waypoint] }],

  ['add_static', 'UNKNOWN_SHAPE', { ...depot, type: 'Eiffel tower' }],
  ['add_static', 'UNKNOWN_COUNTRY', { ...depot, country: 'Atlantis' }],
  ['add_static', 'COUNTRY_ON_OTHER_SIDE', { ...depot, side: 'blue' }],
  ['add_static', 'BAD_GROUND', { ...depot, pos: WOOD }],
  ['add_static', 'OUTSIDE_THEATRE', { ...depot, pos: NOWHERE }],
  ['add_static', 'NAME_TAKEN', { ...depot, name: 'Depot' }],

  ['place_template', 'UNKNOWN_TYPE', withPiece({ type: 'T-1000' })],
  ['place_template', 'UNKNOWN_COUNTRY', { ...site, country: 'Atlantis' }],
  ['place_template', 'TYPE_NOT_IN_COUNTRY', withPiece({ type: 'Hawk ln' })],
  ['place_template', 'COUNTRY_ON_OTHER_SIDE', { ...site, side: 'blue' }],
  ['place_template', 'BAD_GROUND', withPiece({ pos: WOOD })],
  ['place_template', 'OUTSIDE_THEATRE', withPiece({ pos: NOWHERE })],
  ['place_template', 'NAME_TAKEN', withPiece({ name: 'Convoy-1' })],
  ['place_template', 'UNREACHABLE_TIME', onRoute({ pos: at(90000, 0), etaS: 60 })],
  ['place_template', 'SPEED_AND_TIME', onRoute({ pos: at(9000, 0), etaS: 6000, speedKmh: 5 })],
  ['place_template', 'HEADING_FROM_ROUTE', { ...site, groups: [{ ...site.groups[0], route: [waypoint] }] }],
  ['place_template', 'NOT_FOR_CATEGORY', { ...site, groups: [{ ...site.groups[1], orders: { roe: 2 } }] }],
  ['place_template', 'NOT_FOR_CATEGORY', withPiece({ look: { category: 'Fortifications' } })],
  ['place_template', 'UNKNOWN_SHAPE', { ...site, groups: [{ category: 'static', units: [{ type: 'T-55', pos: FREE }] }] }],
  ['place_template', 'GROUP_FULL', { ...site, groups: [{ category: 'vehicle', units: Array(100).fill({ type: 'T-55', pos: FREE }) }] }],

  ['place_ensemble', 'UNKNOWN_TYPE', withGroup({ units: [{ type: 'T-1000', pos: FREE }] })],
  ['place_ensemble', 'UNKNOWN_COUNTRY', withGroup({ country: 'Atlantis' })],
  ['place_ensemble', 'TYPE_NOT_IN_COUNTRY', withGroup({ units: [{ type: 'Hawk ln', pos: FREE }] })],
  ['place_ensemble', 'COUNTRY_ON_OTHER_SIDE', withGroup({ side: 'blue' })],
  ['place_ensemble', 'BAD_GROUND', withGroup({ units: [{ type: 'T-55', pos: WOOD }] })],
  ['place_ensemble', 'BAD_GROUND', withGroup({ units: [{ type: 'FARP Tent', pos: LAKE }], category: 'static' })],
  ['place_ensemble', 'OUTSIDE_THEATRE', withGroup({ units: [{ type: 'T-55', pos: NOWHERE }], evenIfBadGround: true })],
  ['place_ensemble', 'OUTSIDE_THEATRE', { groups: [], zones: [{ name: 'Far', pos: NOWHERE, radiusM: 10 }] }],
  ['place_ensemble', 'HEADING_FROM_ROUTE', withGroup({ units: [{ type: 'T-55', pos: FREE, headingDeg: 5 }], route: [waypoint] })],
  ['place_ensemble', 'NOT_FOR_CATEGORY', withGroup({ units: [{ type: 'FARP Tent', pos: FREE }], category: 'static', orders: { roe: 2 } })],
  ['place_ensemble', 'NOT_FOR_CATEGORY', withGroup({ units: [{ type: 'T-55', pos: FREE, look: { category: 'Fortifications' } }] })],
  ['place_ensemble', 'UNKNOWN_SHAPE', withGroup({ units: [{ type: 'Eiffel tower', pos: FREE }], category: 'static' })],
  ['place_ensemble', 'GROUP_FULL', withGroup({ units: Array(100).fill({ type: 'T-55', pos: FREE }) })],
  ['place_ensemble', 'TOO_TIGHT', withGroup({ units: Array(2).fill({ type: 'REZKY', pos: SEA }), category: 'ship' })],
  ['place_ensemble', 'NEED_POSITION', { groups: [], zones: [{ name: 'Nowhere', radiusM: 10 }] }],
  ['place_ensemble', 'NOT_FOUR_CORNERS', { groups: [], zones: [{ name: 'Three', corners: [FREE, FREE, FREE] }] }],

  ['duplicate_objects', 'NOT_FOUND', { refs: [group(999)], to: FREE }],
  ['duplicate_objects', 'BAD_GROUND', { refs: [group(4)], to: LAKE }],
  ['duplicate_objects', 'OUTSIDE_THEATRE', { refs: [group(4)], to: NOWHERE }],
  ['duplicate_objects', 'NO_STAND', { refs: [group(11)], to: FREE, count: 2 }],
  ['duplicate_objects', 'NO_FREE_STAND', { refs: [group(14)], to: FREE }],
  [
    'duplicate_objects',
    'UNREACHABLE_TIME',
    { refs: [group(15)], to: at(-290000, 0) },
    [['add_flight', { ...inTheAir, route: [{ pos: FREE, type: 'land', airbaseId: 14, etaS: 1500 }] }]],
  ],
  ['duplicate_objects', 'KEPT_AS_IS', { refs: [group(9)], to: FREE }],

  ['set_team_hour', 'NOT_FOUND', { groupId: 3 }],
  ['lock_groups', 'NOT_FOUND', { groupIds: [3, 999], locked: true }],
  ['copy_settings', 'NOT_FOUND', { fromGroupId: 3, toGroupIds: [999], sections: ['orders'] }],
  ['copy_settings', 'NOTHING_TO_COPY', { fromGroupId: 3, toGroupIds: [6], sections: ['orders'] }],

  ['move_objects', 'NOT_FOUND', { refs: [unit(999)], to: FREE }],
  ['move_objects', 'BAD_GROUND', { refs: [group(4)], to: LAKE }],
  ['move_objects', 'OUTSIDE_THEATRE', { refs: [group(4)], to: NOWHERE }],
  ['move_objects', 'PARKED', { refs: [group(11)], to: FREE }],
  [
    'move_objects',
    'UNREACHABLE_TIME',
    { refs: [group(3)], to: at(90000, 0), route: 'keep' },
    [['set_waypoint', { groupId: 3, index: 1, etaS: 500 }]],
  ],
  ['move_objects', 'NEED_ONE_TARGET', { refs: [group(4)] }],
  ['move_objects', 'CARRIES_OBJECTS', { refs: [group(8)], byBearingDeg: 0, byDistanceM: 10 }],
  ['move_objects', 'TOO_TIGHT', { refs: [unit(143)], to: at(-340050, 0) }, [AFLOAT]],
  ['move_objects', 'KEPT_AS_IS', { refs: [zone(3)], to: FREE }],

  ['add_ships', 'UNKNOWN_TYPE', { ...fleet, units: [{ type: 'Titanic' }] }],
  ['add_ships', 'UNKNOWN_COUNTRY', { ...fleet, country: 'Atlantis' }],
  ['add_ships', 'TYPE_NOT_IN_COUNTRY', { ...fleet, units: [{ type: 'KUZNECOW' }] }],
  ['add_ships', 'COUNTRY_ON_OTHER_SIDE', { ...fleet, side: 'red' }],
  ['add_ships', 'BAD_GROUND', { ...fleet, pos: FREE }],
  ['add_ships', 'OUTSIDE_THEATRE', { ...fleet, pos: NOWHERE }],
  ['add_ships', 'NAME_TAKEN', { ...fleet, name: 'Convoy' }],
  ['add_ships', 'UNREACHABLE_TIME', { ...fleet, route: [{ pos: at(-340000, 60000), etaS: 5 }] }],
  ['add_ships', 'SPEED_AND_TIME', { ...fleet, route: [{ pos: at(-340000, 60000), etaS: 9000, speedKmh: 30 }] }],
  ['add_ships', 'NOT_FOR_CATEGORY', { ...fleet, route: [{ pos: at(-340000, 60000), altM: 5 }] }],
  ['add_ships', 'HEADING_FROM_ROUTE', { ...fleet, headingDeg: 5, route: [{ pos: at(-340000, 60000) }] }],
  ['add_ships', 'TOO_TIGHT', { ...fleet, spacingM: 50 }],
  ['add_ships', 'GROUP_FULL', { ...fleet, units: [{ type: 'PERRY', count: 60 }, { type: 'PERRY', count: 60 }] }],
  ['set_ship', 'NOT_FOUND', { unitId: 999, acls: null }],
  ['set_ship', 'NOT_A_SHIP', { unitId: 41, acls: null }],
  ['set_rescue', 'NOT_FOUND', { unitId: 999, on: true }],
  ['set_rescue', 'OUTSIDE_THEATRE', { unitId: 142, on: true }, [['add_ships', { ...fleet, pos: at(-340000, 399900) }]]],
  ['set_rescue', 'NOT_A_SHIP', { unitId: 41, on: true }],
  ['set_rescue', 'NO_RESCUE_TYPE', { unitId: 101, on: true, type: 'Ka-27' }],
  ['add_support', 'UNKNOWN_TYPE', { ...tanker, type: 'T-1000' }],
  ['add_support', 'UNKNOWN_COUNTRY', { ...tanker, country: 'Atlantis' }],
  ['add_support', 'TYPE_NOT_IN_COUNTRY', { ...tanker, type: 'IL-78M' }],
  ['add_support', 'COUNTRY_ON_OTHER_SIDE', { ...tanker, side: 'red' }],
  ['add_support', 'NAME_TAKEN', { ...tanker, name: 'Viper' }],
  ['add_support', 'OUTSIDE_THEATRE', { ...tanker, to: NOWHERE }],
  ['add_support', 'NOT_FOUND', { ...tanker, start: 'parkingHot', airbaseId: 999 }],
  ['add_support', 'NOT_A_SUPPORT', { ...tanker, type: 'F-15C' }],
  ['add_support', 'NO_BEACON', { ...tanker, type: 'E-3A', tacan: { channel: 5, band: 'Y' } }],
  ['add_support', 'ENDS_TOO_CLOSE', { ...tanker, to: at(0, 101000) }],
  ['add_support', 'NEED_AIRBASE', { ...tanker, start: 'runway' }],
  ['add_support', 'NO_STAND', { ...tanker, start: 'parkingCold', airbaseId: 16 }],
  ['add_support', 'NO_TERRAIN_DATA', { ...tanker, start: 'parkingCold', airbaseId: 16 }],
  ['add_support', 'AIRBASE_NOT_FRIENDLY', { ...tanker, start: 'parkingCold', airbaseId: 14 }],
  ['add_support', 'BAD_CALLSIGN', { ...tanker, callsign: 'Nobody1' }],
  ['set_support', 'NOT_FOUND', { groupId: 999, altM: 5000 }],
  ['set_support', 'UNKNOWN_TYPE', { groupId: 12, type: 'T-1000' }],
  ['set_support', 'TYPE_NOT_IN_COUNTRY', { groupId: 12, type: 'IL-78M' }],
  ['set_support', 'OUTSIDE_THEATRE', { groupId: 12, from: NOWHERE }],
  ['set_support', 'NOT_A_SUPPORT', { groupId: 11, altM: 5000 }],
  ['set_support', 'NO_BEACON', { groupId: 15, tacan: { channel: 5, band: 'Y' } }, [
    ['add_support', { side: 'red', country: 'USSR', type: 'IL-78M', from: at(0, 100000) }],
  ]],
  ['set_support', 'ENDS_TOO_CLOSE', { groupId: 12, from: at(0, 100000), to: at(0, 101000) }],
  ['set_support', 'NO_CIRCUIT', { groupId: 12, headingDeg: 90 }, [
    ['set_route', { groupId: 12, points: [at(90000, 0), at(70000, 0), at(70000, 30000)].map((pos) => ({ pos })) }],
    ['add_task', { groupId: 12, index: 3, task: 'switchWaypoint', params: { toIndex: 1 } }],
  ]],
  ['add_escort', 'NOT_FOUND', { groupId: 999 }],
  ['add_escort', 'NOT_A_SUPPORT', { groupId: 11 }],
  ['add_escort', 'NO_FIGHTER', { groupId: 12, type: 'Su-27' }],
  ['set_refuelling', 'NOT_FOUND', { groupId: 999, tankerId: 12 }],
  ['set_refuelling', 'NOT_A_SUPPORT', { groupId: 12, tankerId: 11 }],
  ['set_refuelling', 'TANKER_NOT_FOR_IT', { groupId: 11, tankerId: 12 }, [['set_flight_type', { groupId: 11, type: 'F-5E-3' }]]],
  ['set_refuelling', 'UNREACHABLE_TIME', { groupId: 11, tankerId: 12 }, [
    ['set_route', { groupId: 11, points: [{ pos: at(60000, 0), etaS: 200 }] }]]],
  ['turn_into_wind', 'NOT_FOUND', { groupId: 999 }],
  ['turn_into_wind', 'NOT_A_SHIP', { groupId: 4 }],
  ['turn_into_wind', 'BAD_GROUND', { groupId: 10 }],
  ['turn_into_wind', 'NO_WIND_IN_DYNAMIC', { groupId: 15 }, [
    AFLOAT,
    ['set_weather', { mode: 'dynamic', centres: [{ kind: 'low', pos: SEA }] }],
  ]],
  ['place_template', 'TOO_TIGHT', { ...site, groups: [{ category: 'ship', units: Array(2).fill({ type: 'REZKY', pos: SEA }) }] }],

  ['rotate_objects', 'NOT_FOUND', { refs: [group(999)], byDeg: 1 }],
  ['rotate_objects', 'BAD_GROUND', { refs: [group(4)], byDeg: 180 }, [['move_objects', { refs: [group(4)], to: at(-13010, 52500) }]]],
  [
    'rotate_objects',
    'OUTSIDE_THEATRE',
    { refs: [group(4)], byDeg: 180 },
    [
      ['rotate_objects', { refs: [group(4)], byDeg: 180 }],
      ['move_objects', { refs: [group(4)], to: at(0, 399990) }],
    ],
  ],
  ['rotate_objects', 'PARKED', { refs: [unit(141)], byDeg: 5 }],
  ['rotate_objects', 'NEED_ONE_TARGET', { refs: [group(4)], byDeg: 5, headingDeg: 5 }],
  ['rotate_objects', 'HEADING_FROM_ROUTE', { refs: [group(3)], byDeg: 5 }],
  ['rotate_objects', 'KEPT_AS_IS', { refs: [zone(3)], byDeg: 5 }],

  ['arrange_units', 'NOT_FOUND', { groupId: 999, layout: 'line' }],
  [
    'arrange_units',
    'BAD_GROUND',
    { groupId: 4, layout: 'line', spacingM: 600 },
    [['move_objects', { refs: [group(4)], to: at(-12000, 53500) }]],
  ],
  ['arrange_units', 'PARKED', { groupId: 11, layout: 'line' }],
  [
    'arrange_units',
    'OUTSIDE_THEATRE',
    { groupId: 4, layout: 'line', spacingM: 600, headingDeg: 180 },
    [['move_objects', { refs: [group(4)], to: at(0, 399900) }]],
  ],
  ['arrange_units', 'TOO_TIGHT', { groupId: 3, layout: 'line', spacingM: 5 }],
  ['arrange_units', 'NOT_FOR_CATEGORY', { groupId: 6, layout: 'line' }],
  ['arrange_units', 'HEADING_FROM_ROUTE', { groupId: 3, layout: 'line', headingDeg: 5 }],

  ['delete_objects', 'NOT_FOUND', { refs: [zone(999)] }],
  ['delete_objects', 'STILL_REFERENCED', { refs: [group(4)] }],
  ['delete_objects', 'KEPT_AS_IS', { refs: [zone(3)] }],

  ['change_side', 'NOT_FOUND', { groupId: 999, country: 'USA' }],
  ['change_side', 'UNKNOWN_COUNTRY', { groupId: 4, country: 'Atlantis' }],
  ['change_side', 'TYPE_NOT_IN_COUNTRY', { groupId: 7, country: 'USSR' }],
  ['change_side', 'COUNTRY_WITHOUT_SIDE', { groupId: 4, country: 'Abkhazia' }],
  ['change_sides', 'NOT_FOUND', { changes: [{ groupId: 999, country: 'USA' }] }],
  ['change_sides', 'UNKNOWN_COUNTRY', { changes: [{ groupId: 4, country: 'Atlantis' }] }],
  ['change_sides', 'TYPE_NOT_IN_COUNTRY', { changes: [{ groupId: 7, country: 'USSR' }] }],
  ['change_sides', 'COUNTRY_WITHOUT_SIDE', { changes: [{ groupId: 4, country: 'Abkhazia' }] }],

  ['set_group', 'NOT_FOUND', { groupId: 999, hiddenOnMap: true }],
  ['set_group', 'NAME_TAKEN', { groupId: 4, name: 'Convoy' }],
  ['set_group', 'NOT_FOR_CATEGORY', { groupId: 4, frequencyMhz: 251 }],
  ['set_group', 'BAD_FREQUENCY', { groupId: 14, frequencyMhz: 900 }],

  ['add_unit', 'NOT_FOUND', { groupId: 999 }],
  ['add_unit', 'UNKNOWN_TYPE', { groupId: 3, type: 'T-1000' }],
  ['add_unit', 'TYPE_NOT_IN_COUNTRY', { groupId: 3, type: 'Hawk ln' }],
  ['add_unit', 'BAD_GROUND', { groupId: 3, pos: LAKE }],
  ['add_unit', 'OUTSIDE_THEATRE', { groupId: 3, pos: NOWHERE }],
  ['add_unit', 'NAME_TAKEN', { groupId: 3, name: 'Convoy-1' }],
  ['add_unit', 'GROUP_FULL', { groupId: 6 }],
  ['add_unit', 'MIXED_FLIGHT', { groupId: 13, type: 'F-15C' }],
  ['add_unit', 'NO_STAND', { groupId: 14 }],
  ['add_unit', 'NO_TERRAIN_DATA', { groupId: 11 }],
  ['add_unit', 'NOT_FLYABLE', { groupId: 3, skill: 'Client' }],
  ['add_unit', 'TOO_TIGHT', { groupId: 15, pos: at(-340050, 0) }, [AFLOAT]],

  ['set_unit', 'NOT_FOUND', { unitId: 999, name: 'x' }],
  ['set_unit', 'UNKNOWN_TYPE', { unitId: 41, type: 'T-1000' }],
  ['set_unit', 'TYPE_NOT_IN_COUNTRY', { unitId: 41, type: 'Hawk ln' }],
  ['set_unit', 'NAME_TAKEN', { unitId: 41, name: 'Convoy-1' }],
  ['set_unit', 'NOT_FOR_CATEGORY', { unitId: 41, onboard: '12' }],
  ['set_unit', 'UNKNOWN_SHAPE', { unitId: 61, type: 'Eiffel tower' }],
  ['set_unit', 'MIXED_FLIGHT', { unitId: 111, type: 'F-15C' }],
  ['set_unit', 'NOT_FLYABLE', { unitId: 41, skill: 'Client' }],
  ['set_unit', 'WRONG_STAND', { unitId: 142, type: 'Mi-26' }, [['add_flight', { ...hind, count: 1, player: false }]]],
  ['set_unit', 'BAD_CALLSIGN', { unitId: 141, callsign: 'Enfield11' }],
  ['set_unit', 'BAD_GROUND', { unitId: 142, type: 'Seawise_Giant' }, [
    ['add_ships', { ...fleet, pos: at(-300100, 0), headingDeg: 0, units: [{ type: 'HarborTug' }] }],
  ]],

  ['set_flight_type', 'NOT_FOUND', { groupId: 999, type: 'F-15C' }],
  ['set_flight_type', 'UNKNOWN_TYPE', { groupId: 11, type: 'T-1000' }],
  ['set_flight_type', 'TYPE_NOT_IN_COUNTRY', { groupId: 11, type: 'Su-17M4' }],
  ['set_flight_type', 'NOT_FOR_CATEGORY', { groupId: 3, type: 'F-15C' }],
  ['set_flight_type', 'NOT_FLYABLE', { groupId: 11, type: 'B-52H' }],
  ['set_flight_type', 'WRONG_STAND', { groupId: 15, type: 'Mi-26' }, [['add_flight', { ...hind, count: 1, player: false }]]],

  ['set_payload', 'NOT_FOUND', { unitIds: [999], gun: 50 }],
  ['set_payload', 'NOT_FOR_CATEGORY', { groupId: 3, gun: 50 }],
  ['set_payload', 'GROUP_OR_UNITS', { gun: 50 }],
  ['set_payload', 'MIXED_TYPES', { unitIds: [111, 131], gun: 50 }],
  ['set_payload', 'LOADOUT_OR_PYLONS', { groupId: 11, loadout: 'cap-1984', pylons: {} }],
  ['set_payload', 'UNKNOWN_LOADOUT', { groupId: 11, loadout: 'cap-1901' }],
  ['set_payload', 'STATIONS_UNKNOWN', { groupId: 12, pylons: { 1: '{R-60}' } }],
  ['set_payload', 'UNKNOWN_STATION', { groupId: 11, pylons: { 99: '{AIM-9L}' } }],
  ['set_payload', 'WEAPON_REFUSED', { groupId: 11, pylons: { 1: '{R-60}' } }],
  ['set_payload', 'STATION_CONFLICT', { groupId: 13, pylons: { 5: MK_82, 6: MK_82 } }],
  ['set_payload', 'TOO_MANY_DECOYS', { groupId: 11, flare: 500 }],
  ['set_payload', 'TOO_HEAVY', { groupId: 15, pylons: { 2: S_8, 3: S_8, 4: S_8, 5: S_8 }, fuelShare: 1 }, [['add_flight', hind]]],

  ['set_task', 'NOT_FOUND', { groupId: 999, task: 'CAP' }],
  ['set_task', 'NOT_FOR_CATEGORY', { groupId: 3, task: 'CAP' }],
  ['set_task', 'TASK_NOT_FOR_TYPE', { groupId: 12, task: 'CAP' }],

  ...routeRefusals('set_route', (point) => ({ points: [point] })),
  ['set_route', 'SPEED_AND_TIME', { groupId: 3, points: [{ ...waypoint, etaS: 5000, speedKmh: 5 }] }],
  ['set_route', 'NEED_AIRBASE', { groupId: 13, points: [{ ...waypoint, type: 'land' }] }],
  ['set_route', 'WRONG_PAD', { groupId: 13, points: [{ ...waypoint, padId: 81 }] }],
  ['add_waypoint', 'WRONG_PAD', { groupId: 14, point: { ...waypoint, padId: 61 } }],
  ['set_route', 'FEW_POINTS', { groupId: 13, points: [] }],
  ['set_route', 'NOT_A_GROUND_GROUP', { groupId: 13, points: [waypoint], followRoads: true }],

  ...routeRefusals('add_waypoint', (point) => ({ point })),
  ['add_waypoint', 'SPEED_AND_TIME', { groupId: 3, point: { ...waypoint, etaS: 5000, speedKmh: 5 } }],
  ['add_waypoint', 'NEED_AIRBASE', { groupId: 13, point: { ...waypoint, type: 'landRefuelRearm' } }],
  ['add_waypoint', 'BAD_VALUE', { groupId: 3, point: waypoint, afterIndex: 3 }],

  ['move_waypoint', 'NOT_FOUND', { groupId: 999, index: 0, to: FREE }],
  ['move_waypoint', 'BAD_GROUND', { groupId: 3, index: 2, to: WOOD }],
  ['move_waypoint', 'OUTSIDE_THEATRE', { groupId: 3, index: 2, to: NOWHERE }],
  [
    'move_waypoint',
    'UNREACHABLE_TIME',
    { groupId: 3, index: 1, to: at(-10000, 99000) },
    [['set_waypoint', { groupId: 3, index: 1, etaS: 500 }]],
  ],
  ['move_waypoint', 'STATIC_HAS_NO_ROUTE', { groupId: 6, index: 0, to: FREE }],
  ['move_waypoint', 'FIRST_POINT_PARKED', { groupId: 11, index: 0, to: FREE }],
  ['move_waypoint', 'TIED_TO_BASE', { groupId: 11, index: 2, to: FREE }],
  ['move_waypoint', 'BAD_VALUE', { groupId: 3, index: 3, to: FREE }],

  ['set_waypoint', 'NOT_FOUND', { groupId: 13, index: 1, airbaseId: 999 }],
  [
    'set_waypoint',
    'BAD_GROUND',
    { groupId: 3, index: 1, formation: 'Vee' },
    [
      ['set_road_mode', { groupId: 3, follow: true }],
      ['move_objects', { refs: [group(3)], to: at(-12000, 50000) }],
    ],
  ],
  ['set_waypoint', 'UNREACHABLE_TIME', { groupId: 3, index: 1, etaS: 5 }],
  ['set_waypoint', 'NOT_FOR_CATEGORY', { groupId: 3, index: 1, altM: 50 }],
  ['set_waypoint', 'NEED_AIRBASE', { groupId: 13, index: 1, type: 'land' }],
  ['set_waypoint', 'WRONG_PAD', { groupId: 13, index: 1, padId: 81 }],
  ['set_waypoint', 'STATIC_HAS_NO_ROUTE', { groupId: 6, index: 0, name: 'x' }],
  ['set_waypoint', 'SPEED_AND_TIME', { groupId: 3, index: 1, etaS: 5000, speedKmh: 5 }],
  ['set_waypoint', 'FIRST_POINT', { groupId: 3, index: 0, etaS: 50 }],
  ['set_waypoint', 'BAD_VALUE', { groupId: 3, index: 3, name: 'x' }],

  ['delete_waypoint', 'NOT_FOUND', { groupId: 999, index: 1 }],
  [
    'delete_waypoint',
    'BAD_GROUND',
    { groupId: 3, index: 1 },
    [['set_route', { groupId: 3, points: [{ pos: at(-10000, 54000) }, { pos: at(-14000, 54000) }] }]],
  ],
  ['delete_waypoint', 'FEW_POINTS', { groupId: 13, index: 1 }],
  ['delete_waypoint', 'BAD_VALUE', { groupId: 3, index: 3 }],
  [
    'delete_waypoint',
    'UNREACHABLE_TIME',
    { groupId: 3, index: 1 },
    [
      ['set_waypoint', { groupId: 3, index: 1, formation: 'Off Road', speedKmh: 119 }],
      ['set_waypoint', { groupId: 3, index: 2, formation: 'On Road', etaS: 310 }],
    ],
  ],
  ['delete_waypoint', 'STATIC_HAS_NO_ROUTE', { groupId: 6, index: 1 }],
  ['delete_waypoint', 'FIRST_POINT', { groupId: 3, index: 0 }],

  ['set_road_mode', 'NOT_FOUND', { groupId: 999, follow: true }],
  ['set_road_mode', 'BAD_GROUND', { groupId: 3, follow: false }, [['move_objects', { refs: [group(3)], to: at(-12000, 49000) }]]],
  ['set_road_mode', 'NOT_A_GROUND_GROUP', { groupId: 13, follow: true }],
  ['set_road_mode', 'BAD_VALUE', { groupId: 3, follow: true, toIndex: 9 }],
  [
    'set_road_mode',
    'UNREACHABLE_TIME',
    { groupId: 3, follow: true },
    [
      ['set_road_mode', { groupId: 3, follow: false }],
      ['set_waypoint', { groupId: 3, index: 1, etaS: 216 }],
    ],
  ],

  ['add_zone', 'NAME_TAKEN', { name: 'Objective', shape: 'circle', pos: FREE }],
  ['add_zone', 'OUTSIDE_THEATRE', { name: 'x', shape: 'circle', pos: NOWHERE }],
  ['add_zone', 'NOT_FOUR_CORNERS', { name: 'x', shape: 'quad', corners: [FREE, LAKE, WOOD] }],
  ['add_zone', 'NEED_POSITION', { name: 'x', shape: 'circle' }],
  ['set_zone', 'NOT_FOUND', { zoneId: 999, hidden: true }],
  ['set_zone', 'NAME_TAKEN', { zoneId: 2, name: 'Objective' }],
  ['set_zone', 'OUTSIDE_THEATRE', { zoneId: 2, corners: [FREE, FREE, FREE, NOWHERE] }],
  ['set_zone', 'NOT_FOUR_CORNERS', { zoneId: 2, corners: [] }],
  ['set_zone', 'KEPT_AS_IS', { zoneId: 3, hidden: true }],

  ['add_target', 'OUTSIDE_THEATRE', { ...bridge, pos: NOWHERE }],
  ['add_target', 'NAME_TAKEN', { ...bridge, name: 'Objective' }],
  ['set_target', 'NOT_FOUND', { targetId: 9, kind: 'free' }],
  ['set_target', 'OUTSIDE_THEATRE', { targetId: 1, pos: NOWHERE }, [['add_target', bridge]]],
  ['set_objective', 'NOT_FOUND', { targetId: 9 }],
  ['set_objective', 'NEED_ONE_TARGET', { groupId: 4, targetId: 9 }],

  ['set_airbase', 'NOT_FOUND', { airbaseId: 999, side: 'red' }],
  ['set_country_side', 'UNKNOWN_COUNTRY', { country: 'Atlantis', side: 'red' }],
  ['set_country_side', 'COUNTRY_IN_USE', { country: 'USSR', side: 'blue' }],

  ['restore_group', 'NOT_FOUND', { groupId: 999 }],
  ['restore_group', 'NOTHING_TO_RESTORE', { groupId: 3 }],
  [
    'restore_group',
    'NAME_TAKEN',
    { groupId: 3 },
    [
      ['set_group', { groupId: 3, name: 'Column' }],
      ['add_group', { ...tanks, name: 'Convoy' }],
    ],
  ],

  ['set_date_time', 'BAD_VALUE', { date: '1985-13-01' }],
  ['set_weather', 'BASE_OUTSIDE_PRESET', { mode: 'preset', preset: 'RainyPreset1', cloudBaseM: 9000 }],
  ['set_weather', 'FOG_AND_DUST', { fog: { visibilityM: 100, thicknessM: 100 }, dust: { visibilityM: 500 } }],
  ['show_drawings', 'NOT_FOUND', { layerId: 'none', to: 'all' }],
  ['set_briefing_maps', 'BAD_VALUE', { red: DOT.slice(1) }],
  ['write_drawings', 'MISSING_FIELD', { drawings: [{ kind: 'text', to: 'all', name: 'Word', colour: '#ff0000', pos: FREE }] }],
  ['set_weather', 'MISSING_FIELD', { mode: 'preset' }],
  ...WEATHER_REFUSED,

  ['get_object', 'NOT_FOUND', { ref: group(999) }],
  ['get_object', 'AMBIGUOUS_NAME', { ref: { kind: 'zone', name: 'Same' } }],
  ['find_references', 'NOT_FOUND', { ref: unit(999) }],
  ['list_objects', 'RADIUS_WITHOUT_CENTER', { kind: 'group', radiusM: 5 }],
  ['list_types', 'UNKNOWN_COUNTRY', { category: 'vehicle', country: 'Atlantis' }],
  ['list_airbases', 'RADIUS_WITHOUT_CENTER', { radiusM: 5 }],
  ['list_stands', 'NOT_FOUND', { airbaseId: 999, type: 'Mi-24P' }],
  ['list_stands', 'UNKNOWN_TYPE', { airbaseId: 14, type: 'T-55' }],
  ['list_stands', 'NO_TERRAIN_DATA', { airbaseId: 14, type: 'Mi-24P' }],
  ['check_mission', 'NOT_FOUND', { refs: [group(999)] }],

  ['apply_batch', 'OPERATION_FAILED', { label: 'x', operations: [{ op: 'add_unit', input: { groupId: 999 } }] }],
  ['apply_batch', 'NESTED_BATCH', { label: 'x', operations: [{ op: 'apply_batch', input: { label: 'y', operations: [] } }] }],
  ['apply_batch', 'NOT_IN_A_BATCH', { label: 'x', operations: [{ op: 'new_mission', input: { theatre: 'Syria' } }] }],
  ...EQUIPMENT_REFUSED,
  ...TRIGGER_REFUSED,
];

/** The refusals that every operation on a route has in common. */
function routeRefusals(op, withPoint) {
  return [
    [op, 'NOT_FOUND', { groupId: 999, ...withPoint(waypoint) }],
    [op, 'BAD_GROUND', { groupId: 3, ...withPoint({ pos: LAKE, formation: 'Vee' }) }],
    [op, 'OUTSIDE_THEATRE', { groupId: 3, ...withPoint({ pos: NOWHERE, formation: 'Vee' }) }],
    [op, 'UNREACHABLE_TIME', { groupId: 3, ...withPoint({ ...waypoint, etaS: 1 }) }],
    [op, 'NOT_FOR_CATEGORY', { groupId: 3, ...withPoint({ ...waypoint, altM: 100 }) }],
    [op, 'STATIC_HAS_NO_ROUTE', { groupId: 6, ...withPoint(waypoint) }],
  ];
}
