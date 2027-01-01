/** The cases of the operations that set what a flight does, carries and starts from: they go into the lists of cases.js. */
import { ON_FOOT } from './helpers.js';

const at = (x, y) => ({ x, y });
const NOWHERE = at(0, 900000),
  LAKE = at(-12000, 52500),
  FREE = at(1000, 2000);
const hind = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 2, player: true, start: 'parkingCold', airbaseId: 14 };
const onPad = { side: 'red', country: 'USSR', type: 'Mi-24P', count: 1, player: true, start: 'parkingCold', padId: 81 };
const viper = { side: 'blue', country: 'USA', type: 'F-16C_50', count: 1, player: true, start: 'parkingHot', airbaseId: 16 };
const onDeck = { side: 'blue', country: 'USA', type: 'FA-18C_hornet', count: 1, player: true, start: 'parkingHot', padId: 101 };
const hornet = [['add_flight', { ...onDeck, route: [{ pos: FREE }] }]];
const farp = { side: 'red', country: 'USSR', pos: FREE, kind: 'singlePad' };
const orbit = { groupId: 13, index: 1, task: 'orbit', params: { pattern: 'circle' } };
const attack = { groupId: 13, index: 1, task: 'attackGroup', params: { targetId: 4 } };
const ORDER = { groupId: 13, index: 1 };
const TOLD = { groupId: 13, index: 0, taskIndex: 0 };
const bomb = { ...ORDER, task: 'bombPoint', params: { pos: FREE } };
const landing = { groupId: 14, index: 0, task: 'land', params: { pos: FREE }, position: 0 };
const bomber = [['set_task', { groupId: 13, task: 'Ground Attack' }]];
const channel = (n, mhz) => ({ unitIds: [111], radio: 1, channels: [{ channel: n, mhz }] });

export const EQUIPMENT_WORKS = {
  set_group_type: { groupId: 4, type: 'T-55' },
  add_task: {
    groupId: 13,
    index: 0,
    task: 'attackGroup',
    params: { targetId: 4, weapon: 'guidedBombs', fromDeg: 90, altM: 5000 },
    position: 0,
  },
  change_task: { groupId: 13, index: 0, taskIndex: 0, toIndex: 1, params: { altM: 5000 }, until: { durationS: 600 }, name: 'High' },
  remove_task: { groupId: 12, index: 1, taskIndex: 0 },
  move_task: { groupId: 13, index: 0, taskIndex: 0, toTaskIndex: 1 },
  set_ai_option: { groupId: 13, option: 'reactionToThreat', value: 'abort', index: 1 },
  set_radio: { unitIds: [111, 112], radio: 2, channels: [{ channel: 1, mhz: 131.5, modulation: 'AM', name: 'Flight' }] },
  set_aircraft_options: { unitIds: [111], options: { HelmetMountedDevice: 2, LAU3ROF: 1 } },
  set_start: { groupId: 11, start: 'parkingHot', stands: ['12', '15'] },
  set_landing_stands: { groupId: 11, stands: ['12', '15'] },
  add_farp: { ...farp, kind: 'farp', callsign: 'Berlin', frequencyMhz: 131, name: 'Forward' },
  // the pad of the small mission has no trucks yet
  set_pad_trucks: { groupId: 8, trucks: { fuel: 'ATZ-10', command: 'UAZ-469' } },
};

export const EQUIPMENT_REFUSED = [
  ['set_group_type', 'NOT_FOUND', { groupId: 999, type: 'T-55' }],
  ['set_group_type', 'UNKNOWN_TYPE', { groupId: 4, type: 'T-1000' }],
  ['set_group_type', 'TYPE_NOT_IN_COUNTRY', { groupId: 4, type: 'Hawk ln' }],
  ['set_group_type', 'NOT_FOR_CATEGORY', { groupId: 11, type: 'F-15C' }],
  ['set_group_type', 'NONE_OF_TYPE', { groupId: 4, type: 'T-55', from: 'Hawk ln' }],
  ['add_flight', 'PLAYER_TAKEN', { ...viper, seat: 'Player' }, [['add_flight', { ...hind, seat: 'Player' }]]],
  ['add_flight', 'WRONG_PAD', { ...onPad, padId: 61 }],
  ['add_flight', 'NO_ROOM_ON_PAD', onPad],
  ['set_unit', 'PLAYER_TAKEN', { unitId: 112, skill: 'Player' }, [['set_unit', { unitId: 111, skill: 'Player' }]]],
  ['add_unit', 'PLAYER_TAKEN', { groupId: 11, skill: 'Player' }, [['set_unit', { unitId: 111, skill: 'Player' }]]],

  ['add_task', 'NOT_FOUND', { ...orbit, groupId: 999 }],
  ['add_task', 'NOT_FOR_CATEGORY', { ...orbit, groupId: 3 }],
  ['add_task', 'BAD_VALUE', { ...orbit, index: 2 }],
  ['add_task', 'OUTSIDE_THEATRE', { groupId: 13, index: 1, task: 'bombPoint', params: { pos: NOWHERE } }, bomber],
  ['add_task', 'BAD_GROUND', { groupId: 14, index: 0, task: 'land', params: { pos: LAKE } }],
  ['add_task', 'TASK_NOT_FOR_ROLE', { groupId: 13, index: 1, task: 'bombRunway', params: { airbaseId: 14 } }],
  ['add_task', 'MISSING_TARGET', { groupId: 13, index: 1, task: 'attackGroup' }],
  ['add_task', 'WRONG_TARGET', { groupId: 13, index: 1, task: 'attackGroup', params: { targetId: 7 } }],
  ['add_task', 'NEVER_REACHED', orbit, [['add_task', orbit]]],
  ['add_task', 'FEW_POINTS', { ...orbit, params: { pattern: 'raceTrack' } }],
  ['add_task', 'NEED_HEIGHT', orbit, [['set_waypoint', { groupId: 13, index: 1, altRef: 'AGL', altM: 500 }]]],
  ['add_task', 'NO_BEACON', { groupId: 13, index: 0, task: 'tacan', params: { channel: 5, band: 'X' } }],
  ['add_task', 'BAD_FREQUENCY', { groupId: 13, index: 0, task: 'setFrequency', params: { mhz: 5, modulation: 'AM' } }],
  ['add_task', 'NOT_FOR_COUNTRY', { groupId: 15, index: 0, task: 'fac' }, [['add_flight', { ...hind, role: 'afac' }]]],
  ['add_task', 'UNKNOWN_TYPE', { groupId: 5, index: 0, task: 'waitForTransport', params: { carrier: 'T-55' } }, ON_FOOT],
  ['add_task', 'NOT_ON_FOOT', { groupId: 5, index: 0, task: 'waitForTransport' }],

  ['change_task', 'NOT_FOUND', { ...TOLD, params: { targetId: 999 } }],
  ['change_task', 'NOT_FOR_CATEGORY', { groupId: 6, index: 0, taskIndex: 0 }],
  ['change_task', 'BAD_VALUE', { ...TOLD, taskIndex: 2 }],
  ['change_task', 'BAD_VALUE', { ...TOLD, toIndex: 2 }],
  ['change_task', 'BAD_VALUE', { groupId: 12, index: 0, taskIndex: 1, params: {} }],
  ['change_task', 'BAD_VALUE', { ...TOLD, params: { altM: 'high' } }],
  ['change_task', 'UNKNOWN_FIELD', { ...TOLD, params: { colour: null } }],
  ['change_task', 'OUTSIDE_THEATRE', { ...ORDER, taskIndex: 0, params: { pos: NOWHERE } }, [...bomber, ['add_task', bomb]]],
  ['change_task', 'BAD_GROUND', { groupId: 14, index: 0, taskIndex: 0, params: { pos: LAKE } }, [['add_task', landing]]],
  ['change_task', 'MISSING_TARGET', { ...TOLD, params: { targetId: null } }],
  ['change_task', 'WRONG_TARGET', { ...TOLD, params: { targetId: 7 } }],
  ['change_task', 'NEVER_REACHED', { ...TOLD, toIndex: 1 }, [['add_task', orbit]]],
  ['change_task', 'FEW_POINTS', { groupId: 12, index: 1, taskIndex: 0, params: { pattern: 'raceTrack' } }],
  [
    'change_task',
    'NEED_HEIGHT',
    { groupId: 12, index: 1, taskIndex: 0, params: { altM: null } },
    [['set_waypoint', { groupId: 12, index: 1, altRef: 'AGL', altM: 500 }]],
  ],
  [
    'change_task',
    'NO_BEACON',
    { groupId: 12, index: 0, taskIndex: 9, params: { channel: 6 } },
    [
      ['add_task', { groupId: 12, index: 0, task: 'tacan', params: { channel: 5, band: 'X' } }],
      ['set_unit', { unitId: 121, type: 'S-3B' }],
    ],
  ],
  [
    'change_task',
    'BAD_FREQUENCY',
    { ...TOLD, params: { mhz: 5 } },
    [['add_task', { groupId: 13, index: 0, task: 'setFrequency', params: { mhz: 251, modulation: 'AM' }, position: 0 }]],
  ],
  [
    'change_task',
    'NOT_FOR_COUNTRY',
    { groupId: 15, index: 0, taskIndex: 0, params: { laserCode: 1511 } },
    [
      ['add_flight', { ...hind, country: 'CJTF Red', role: 'afac' }],
      ['change_side', { groupId: 15, country: 'USSR' }],
    ],
  ],
  [
    'change_task',
    'UNKNOWN_TYPE',
    { groupId: 5, index: 0, taskIndex: 0, params: { carrier: 'T-55' } },
    [...ON_FOOT, ['add_task', { groupId: 5, index: 0, task: 'waitForTransport' }]],
  ],

  ['remove_task', 'NOT_FOUND', { groupId: 999, index: 0 }],
  ['remove_task', 'NOT_FOR_CATEGORY', { groupId: 6, index: 0 }],
  ['remove_task', 'BAD_VALUE', { groupId: 12, index: 1, taskIndex: 1 }],
  ['move_task', 'NOT_FOUND', { groupId: 999, index: 0, taskIndex: 0, toTaskIndex: 0 }],
  ['move_task', 'NOT_FOR_CATEGORY', { groupId: 6, index: 0, taskIndex: 0, toTaskIndex: 0 }],
  ['move_task', 'BAD_VALUE', { groupId: 12, index: 1, taskIndex: 0, toTaskIndex: 1 }],
  [
    'move_task',
    'NEVER_REACHED',
    { ...ORDER, taskIndex: 1, toTaskIndex: 0 },
    [
      ['add_task', attack],
      ['add_task', orbit],
    ],
  ],
  ['set_ai_option', 'NOT_FOUND', { groupId: 999, option: 'roe', value: 'hold' }],
  ['set_ai_option', 'NOT_FOR_CATEGORY', { groupId: 6, option: 'roe', value: 'hold' }],
  ['set_ai_option', 'BAD_VALUE', { groupId: 4, option: 'roe', value: 'designatedOnly' }],
  ['set_ai_option', 'OPTION_NOT_FOR_CATEGORY', { groupId: 4, option: 'radar', value: 'never' }],

  ['set_start', 'NOT_FOUND', { groupId: 999, start: 'air' }],
  ['set_start', 'NOT_FOR_CATEGORY', { groupId: 3, start: 'air' }],
  ['set_start', 'BAD_GROUND', { groupId: 11, start: 'groundCold', pos: LAKE }],
  ['set_start', 'OUTSIDE_THEATRE', { groupId: 13, start: 'air', pos: NOWHERE }],
  [
    'set_start',
    'UNREACHABLE_TIME',
    { groupId: 13, start: 'air', pos: at(-290000, 0) },
    [['set_waypoint', { groupId: 13, index: 1, etaS: 300 }]],
  ],
  ['set_start', 'WRONG_STAND', { groupId: 11, start: 'parkingCold', stands: ['13', '14'] }],
  ['set_start', 'NEED_AIRBASE', { groupId: 13, start: 'runway' }],
  ['set_start', 'NO_TERRAIN_DATA', { groupId: 13, start: 'parkingCold', airbaseId: 16 }],
  [
    'set_start',
    'NO_STAND',
    { groupId: 15, start: 'parkingHot', airbaseId: 14 },
    [['add_flight', { ...hind, count: 3, start: 'groundCold', pos: FREE }]],
  ],
  ['set_start', 'STAND_TAKEN', { groupId: 13, start: 'parkingCold', airbaseId: 16, stands: ['10'] }],
  ['set_start', 'AIRBASE_NOT_FRIENDLY', { groupId: 13, start: 'parkingCold', airbaseId: 14 }],
  ['set_start', 'FEW_POINTS', { groupId: 14, start: 'air' }],
  ['set_start', 'HEADING_FROM_ROUTE', { groupId: 11, start: 'runway', headingDeg: 5 }],
  ['set_unit', 'WRONG_PAD', { unitId: 101, type: 'PERRY' }, hornet],
  ['set_flight_type', 'WRONG_PAD', { groupId: 15, type: 'F-15C' }, hornet],
  ['set_start', 'WRONG_PAD', { groupId: 11, start: 'parkingCold', padId: 81 }],
  ['set_start', 'NO_ROOM_ON_PAD', { groupId: 15, start: 'parkingCold', padId: 81 }, [['add_flight', hind]]],

  ['set_landing_stands', 'NOT_FOUND', { groupId: 999, stands: ['12'] }],
  ['set_landing_stands', 'NOT_FOR_CATEGORY', { groupId: 3, stands: ['12'] }],
  ['set_landing_stands', 'WRONG_STAND', { groupId: 11, stands: ['12', '14'] }],
  ['set_landing_stands', 'NEED_AIRBASE', { groupId: 13, stands: ['12'] }],
  ['set_landing_stands', 'NO_TERRAIN_DATA', { groupId: 11, stands: ['12', '15'] }],
  ['set_landing_stands', 'BAD_VALUE', { groupId: 11, stands: ['12'] }],
  ['set_landing_stands', 'STAND_TAKEN', { groupId: 13, stands: ['12'] },
    [['set_landing_stands', { groupId: 11, stands: ['12', '15'] }],
      ['set_route', { groupId: 13, points: [{ pos: at(0, 0), type: 'land', airbaseId: 16 }] }]]],

  ['set_radio', 'NOT_FOUND', { ...channel(1, 300), unitIds: [999] }],
  ['set_radio', 'NOT_FOR_CATEGORY', { ...channel(1, 300), unitIds: [31] }],
  ['set_radio', 'NO_PLAYER_ABOARD', { ...channel(1, 300), unitIds: [131] }],
  ['set_radio', 'NO_SUCH_RADIO', { ...channel(1, 300), radio: 3 }],
  ['set_radio', 'BAD_VALUE', channel(21, 300)],
  ['set_radio', 'BAD_FREQUENCY', channel(1, 131)],
  ['set_aircraft_options', 'NOT_FOUND', { unitIds: [999], options: {} }],
  ['set_aircraft_options', 'NOT_FOR_CATEGORY', { unitIds: [31], options: {} }],
  ['set_aircraft_options', 'UNKNOWN_OPTION', { unitIds: [111], options: { ExhaustScreen: true } }],
  ['set_aircraft_options', 'BAD_VALUE', { unitIds: [111], options: { HelmetMountedDevice: true } }],
  ['list_equipment', 'UNKNOWN_TYPE', { type: 'T-1000', what: 'liveries' }],

  ['set_pad_trucks', 'NOT_FOUND', { groupId: 999, trucks: {} }],
  ['set_pad_trucks', 'NOT_A_PAD', { groupId: 6, trucks: { fuel: 'ATZ-10' } }],
  ['set_pad_trucks', 'BAD_VALUE', { groupId: 8, trucks: { fuel: 'Ural-375' } }],
  ['set_pad_trucks', 'TYPE_NOT_IN_COUNTRY', { groupId: 8, trucks: { fuel: 'M978 HEMTT Tanker' } }],
  ['set_pad_trucks', 'BAD_GROUND', { groupId: 15, trucks: { fuel: 'ATZ-10' } },
    [['add_static', { side: 'red', country: 'USSR', type: 'Invisible FARP', pos: at(-25500, 63000) }]]],

  ['add_farp', 'UNKNOWN_COUNTRY', { ...farp, country: 'Atlantis' }],
  ['add_farp', 'COUNTRY_ON_OTHER_SIDE', { ...farp, side: 'blue' }],
  ['add_farp', 'BAD_GROUND', { ...farp, pos: LAKE }],
  ['add_farp', 'OUTSIDE_THEATRE', { ...farp, pos: NOWHERE }],
  ['add_farp', 'NAME_TAKEN', { ...farp, name: 'Convoy' }],
  ['add_farp', 'ENEMY_TOO_CLOSE', { ...farp, pos: at(30000, -21500) }],

  ['set_airbase', 'AIRBASE_OR_PAD', { side: 'red' }],
  ['set_airbase', 'NOT_FOR_CATEGORY', { padId: 81, side: 'red' }],
  ['set_airbase', 'STOCK_UNKNOWN', { airbaseId: 16, unlimited: false }],
  ['set_airbase', 'STOCK_UNKNOWN', { airbaseId: 16, amounts: { weapons: 20 } }],
  ['set_airbase', 'UNKNOWN_TYPE', { airbaseId: 16, amounts: { aircraft: { 'T-55': 2 } } }],
];
