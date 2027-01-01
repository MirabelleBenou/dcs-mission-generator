/** The cases of the operations that carry troops and weigh crates: they go into the lists of triggers/cases.js. */
import { CARRIED, withAircraft } from '../triggers/helpers.js';

const at = (x, y) => ({ x, y });
const DROP = at(30000, 20000),
  LAKE = at(-12000, 52500),
  NOWHERE = at(0, 900000);
const [FIRST, SECOND, LIFT, CRATE] = [15, 16, 17, 18];
const carry = (more) => ({ groupIds: [FIRST, SECOND], flightId: LIFT, to: DROP, ...more });
const byNew = (flight) => ({ groupIds: [FIRST], flight, to: DROP });
const huey = { type: 'UH-1H', count: 1, player: true };
const sentence = (values) => ({ recipe: 'troopsCarried', values: { flightId: LIFT, troops: [FIRST], to: DROP, ...values } }),
  delivery = (values) => ({ recipe: 'loadDelivered', values: { loadId: CRATE, to: DROP, text: 'Here.', ...values } });
const orbit = { groupId: LIFT, index: 0, task: 'orbit', params: { pattern: 'circle', altM: 500 } };
const written = [...CARRIED, ['add_trigger', sentence()]],
  loaded = [...CARRIED, ['add_trigger', delivery()]];
/** The men whose end a sentence waits for, and the flight that has orders to take them. */
const lost = { recipe: 'groupDestroyed', values: { target: { kind: 'group', id: FIRST }, text: 'Lost.' } };
const watched = [...CARRIED, ['add_trigger', lost]],
  ordered = [...CARRIED, ['carry_troops', carry()]];
const gazelles = (state) => withAircraft(state, LIFT, 'SA342L');
const change = (values) => ({ sentenceId: 1, values });

export const TRANSPORT_WORKS = {
  carry_troops: carry(),
  leave_troops: { groupIds: [FIRST] },
  set_load: { groupId: CRATE, massKg: 900 },
};
export const TRANSPORT_BEFORE = {
  carry_troops: CARRIED,
  leave_troops: [...CARRIED, ['carry_troops', carry()]],
  set_load: CARRIED,
};
export const TRANSPORT_REFUSED = [
  ['carry_troops', 'NOT_FOUND', carry({ flightId: 999 }), CARRIED],
  ['carry_troops', 'BAD_GROUND', carry({ to: LAKE }), CARRIED],
  ['carry_troops', 'OUTSIDE_THEATRE', carry({ to: NOWHERE }), CARRIED],
  ['carry_troops', 'NOT_ON_FOOT', carry({ groupIds: [3] }), CARRIED],
  ['carry_troops', 'WRONG_TARGET', carry({ flightId: 14 }), CARRIED],
  ['carry_troops', 'NOT_FOR_CATEGORY', carry({ flightId: 13 }), CARRIED],
  ['carry_troops', 'MISSING_FIELD', carry({ flight: huey }), CARRIED],
  ['carry_troops', 'NO_CABIN', byNew({ ...huey, type: 'SA342Mistral', player: false }), CARRIED],
  ['carry_troops', 'CARRIED_COUNTS_AS_DEAD', byNew(huey), watched],
  ['add_task', 'NO_CABIN', { groupId: LIFT, index: 0, task: 'pickUp', params: { groupIds: [FIRST] } }, CARRIED, gazelles],
  ['set_flight_type', 'NO_CABIN', { groupId: LIFT, type: 'SA342L' }, ordered],
  ['set_unit', 'NO_CABIN', { unitId: 158, type: 'SA342L' }, ordered],
  ['duplicate_objects', 'NO_CABIN', { refs: [{ kind: 'group', id: LIFT }], to: at(25000, 15000) }, ordered, gazelles],
  ['carry_troops', 'NEVER_REACHED', carry(), [...CARRIED, ['add_task', orbit]]],
  ['carry_troops', 'UNKNOWN_TYPE', byNew({ ...huey, type: 'Biplane' }), CARRIED],
  ['carry_troops', 'TYPE_NOT_IN_COUNTRY', byNew({ ...huey, country: 'France', type: 'Mi-26' }), CARRIED],
  ['carry_troops', 'NOT_FLYABLE', byNew({ ...huey, type: 'CH-53E' }), CARRIED],
  ['leave_troops', 'NOT_FOUND', { groupIds: [999] }],
  ['set_load', 'NOT_FOUND', { groupId: 999, massKg: 500 }],
  ['set_load', 'NOT_A_LOAD', { groupId: 6, massKg: 500 }],
  ['set_load', 'BAD_VALUE', { groupId: CRATE, massKg: 50 }, CARRIED],
  ['add_static', 'NOT_A_LOAD', { side: 'blue', country: 'CJTF Blue', type: 'FARP Tent', pos: DROP, massKg: 500 }],

  ['add_trigger', 'NOT_ON_FOOT', sentence({ troops: [7] }), CARRIED],
  ['add_trigger', 'NOT_A_LOAD', delivery({ loadId: 9 }), CARRIED],
  ['add_trigger', 'LOAD_ALREADY_THERE', delivery({ to: at(20000, 10390) }), CARRIED],
  ['add_trigger', 'CARRIED_COUNTS_AS_DEAD', sentence(), watched],
  ['add_trigger', 'BAD_GROUND', sentence({ to: LAKE }), CARRIED],
  ['add_trigger', 'OUTSIDE_THEATRE', sentence({ to: NOWHERE }), CARRIED],
  ['set_trigger', 'NOT_ON_FOOT', change({ troops: [7] }), written],
  ['set_trigger', 'NOT_A_LOAD', change({ loadId: 9 }), loaded],
  ['set_trigger', 'LOAD_ALREADY_THERE', change({ to: at(20000, 10390) }), loaded],
  ['set_trigger', 'CARRIED_COUNTS_AS_DEAD', { sentenceId: 2, values: { troops: [FIRST, SECOND] } }, [
    ...watched, ['add_trigger', sentence({ troops: [SECOND] })]]],
  ['set_trigger', 'BAD_GROUND', change({ to: LAKE }), written],
  ['set_trigger', 'OUTSIDE_THEATRE', change({ to: NOWHERE }), written],
];
