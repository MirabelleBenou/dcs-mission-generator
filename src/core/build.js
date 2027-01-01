/** New groups, units, zones and stocks, as DCS writes them. Plain JavaScript that `fromJS` turns into tables. */
import { get } from './lua.js';
import { headingFields, newPoint } from './route.js';
import { pointWithOrders } from './orders.js';
import { radians } from './geo.js';
import { isAircraft, isPlayer } from './kinds.js';
import { typeInfo } from './tables.js';
import { newPayload } from './loadouts.js';
import { usualChannels } from './radios.js';
import { groundActions } from './tasks.js';
import { Refusal } from './refusal.js';

const DAY_START = { start_time: 0, tasks: {}, hidden: false };

/** A unit of a ground group. */
export function vehicleUnit({ id, name, type, x, y, headingDeg, skill = 'Average', livery }) {
  const look = { ...headingFields('vehicle', headingDeg), ...(livery && { livery_id: livery }) };
  return { unitId: id, name, type, skill, x, y, ...look, playerCanDrive: false, coldAtStart: false };
}

/** A ground group that stands at its first unit. */
export function vehicleGroup({ id, name, units, action = 'Off Road', orders, lateActivation = false }) {
  const { x, y } = units[0],
    tasks = groundActions(units.map(({ type }) => type)),
    start = newPoint({ x, y, action, ETA_locked: true, task: { id: 'ComboTask', params: { tasks } } });
  return {
    ...DAY_START,
    groupId: id,
    name,
    x,
    y,
    task: 'Ground Nothing',
    taskSelected: true,
    visible: false,
    uncontrollable: false,
    lateActivation,
    route: { spans: {}, points: [pointWithOrders(start, orders, 'vehicle', id)] },
    units: units.map(vehicleUnit),
  };
}

/** How the DCS editor writes a truck or a man put as a static: without a shape, for it knows them by their type. Read in real missions. */
const LOOK_OF_VEHICLES = Object.freeze({
  truck: Object.freeze({ category: 'Unarmed', rate: 5 }),
  infantry: Object.freeze({ category: 'Infantry', rate: 1 }),
});

/**
 * What DCS must know of a static to draw it, or UNKNOWN_SHAPE: without its shape the mission does not load.
 * @param {import('./looks.js').Look} [look]  what the mission that it comes from says of it, for a type that our tables do not know
 */
export function staticLook(tables, type, look) {
  const known = typeInfo(tables, 'static', type);
  if (known) {
    const { category, shape, rate, massKg } = known,
      load = massKg !== undefined && { mass: look?.mass ?? massKg, canCargo: look?.canCargo ?? true };
    return { category, ...(shape && { shape_name: shape }), rate, ...load, ...padFields(category) };
  }
  if (typeInfo(tables, 'plane', type)) return { category: 'Planes', rate: 100 };
  if (typeInfo(tables, 'helicopter', type)) return { category: 'Helicopters', rate: 100 };
  const drives = LOOK_OF_VEHICLES[typeInfo(tables, 'vehicle', type)?.family];
  if (drives && !look) return drives;
  if (look) return { ...look, ...padFields(look.category) };
  throw new Refusal('UNKNOWN_SHAPE', { type });
}

function padFields(category) {
  return category === 'Heliports' ? { heliport_callsign_id: 1, heliport_modulation: 0, heliport_frequency: '127.5', tasks: {} } : {};
}

/**
 * A static: a group of one. Scripts know it by the name of its unit. `deck`: it stands on a ship and goes with it, as the DCS editor ties
 * it: `{ shipId, aheadM, rightM, turnDeg }`, from the point and the heading of the ship.
 */
export function staticGroup({ id, unitId, name, unitName, type, look, x, y, headingDeg, livery, dead = false, deck }) {
  const heading = radians(headingDeg),
    point = { alt: 0, type: '', action: '', name: '', speed: 0, formation_template: '', x, y, ...(deck && { linkUnit: deck.shipId }) };
  const offsets = deck && { x: deck.aheadM, y: deck.rightM, angle: radians(deck.turnDeg) };
  return {
    groupId: id,
    name,
    x,
    y,
    heading,
    dead,
    hidden: false,
    ...(deck && { linkOffset: true }),
    route: { points: [point] },
    units: [{ unitId, name: unitName, type, ...look, x, y, heading, ...(livery && { livery_id: livery }), ...(offsets && { offsets }) }],
  };
}

/** Does this kind of static have a stock of its own, in the `warehouses` file, under the id of its unit? */
export function hasStock(category) {
  return category === 'Warehouses' || category === 'Heliports';
}

/** A stock as DCS makes it. The side of an airfield is in capitals, that of anything else is not. */
export function newStock(coalition) {
  const full = { InitFuel: 100 };
  return {
    coalition,
    size: 100,
    speed: 16.666666,
    periodicity: 30,
    OperatingLevel_Air: 10,
    OperatingLevel_Eqp: 10,
    OperatingLevel_Fuel: 10,
    unlimitedAircrafts: true,
    unlimitedMunitions: true,
    unlimitedFuel: true,
    allowHotStart: false,
    dynamicSpawn: false,
    dynamicCargo: true, // as the DCS editor: what is in stock can be taken out as crates
    aircrafts: {},
    weapons: {},
    suppliers: {},
    jet_fuel: full,
    gasoline: full,
    diesel: full,
    methanol_mixture: full,
  };
}

const usualMhz = (tables, category, type) => typeInfo(tables, category, type)?.frequencyMhz ?? 251;

/**
 * The radios of an aircraft of its type, set as usual. The DCS editor writes them for a player alone, and takes them from the others.
 * @param {number} [flightMhz]  that of its flight; that of a new one without it
 */
export function usualRadio(tables, category, type, skill, flightMhz = usualMhz(tables, category, type)) {
  const channels = isPlayer(skill) && isAircraft(category) ? Object.entries(usualChannels(tables, type, flightMhz)) : [];
  if (!channels.length) return undefined;
  return Object.fromEntries(channels.map(([radio, list0]) => [radio, { channels: list0, modulations: {}, channelsNames: {} }]));
}

/**
 * An aircraft on the ground or in the air; `place` holds its stand, its height and its speed, `flightMhz` is the frequency of a flight that
 * is there already. Without a loadout it has no weapon.
 */
export function aircraftUnit(
  tables,
  { id, name, type, category, x, y, headingDeg, skill, onboard, callsign, livery, place, loadout, flightMhz },
) {
  const info = typeInfo(tables, category, type),
    Radio = usualRadio(tables, category, type, skill, flightMhz);
  return {
    unitId: id,
    name,
    type,
    skill,
    x,
    y,
    ...headingFields(category, headingDeg),
    ...place,
    onboard_num: onboard,
    callsign,
    ...(livery && { livery_id: livery }),
    hardpoint_racks: true,
    ...(category === 'helicopter' && { ropeLength: 15 }),
    ...(Radio && { Radio }),
    ...(info.properties && { AddPropAircraft: info.properties }),
    payload: newPayload(tables, category, type, loadout),
  };
}

/** A flight; `start` is the table of its first point, which holds the actions of its task. */
export function flightGroup(tables, { id, name, category, type, task, units, start, lateActivation = false }) {
  return {
    ...DAY_START,
    start_time: get(start, 'ETA'),
    groupId: id,
    name,
    x: get(start, 'x'),
    y: get(start, 'y'),
    task,
    taskSelected: true,
    communication: true,
    radioSet: false,
    frequency: usualMhz(tables, category, type),
    modulation: 0,
    uncontrolled: false,
    uncontrollable: false,
    lateActivation,
    route: { points: [start] },
    units,
  };
}
