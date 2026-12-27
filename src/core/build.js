/** New groups, units, zones and stocks, as DCS writes them. Plain JavaScript that `fromJS` turns into tables. */
import { get, list } from './lua.js';
import { headingFields, newPoint } from './route.js';
import { orderTasks } from './orders.js';
import { indexOf, memo } from './walk.js';
import { radians } from './geo.js';
import { countryInfo, typeInfo } from './tables.js';
import { newPayload } from './loadouts.js';
import { Refusal } from './refusal.js';

const isAircraft = (category) => category === 'plane' || category === 'helicopter';
const DAY_START = { start_time: 0, tasks: {}, hidden: false };

/** A unit of a ground group. */
export function vehicleUnit({ id, name, type, x, y, headingDeg, skill = 'Average' }) {
  return { unitId: id, name, type, skill, x, y, ...headingFields('vehicle', headingDeg), playerCanDrive: false, coldAtStart: false };
}

/** A ground group that stands at its first unit. */
export function vehicleGroup({ id, name, units, action = 'Off Road', orders, lateActivation = false }) {
  const { x, y } = units[0],
    start = newPoint({ x, y, action, ETA_locked: true, task: { id: 'ComboTask', params: { tasks: orderTasks(orders) } } });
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
    route: { spans: {}, points: [start] },
    units: units.map(vehicleUnit),
  };
}

/** What DCS must know of a static to draw it, or UNKNOWN_SHAPE: without its shape the mission does not load. */
export function staticLook(tables, type) {
  const known = typeInfo(tables, 'static', type);
  if (known)
    return { category: known.category, ...(known.shape && { shape_name: known.shape }), rate: known.rate, ...padFields(known.category) };
  if (typeInfo(tables, 'plane', type)) return { category: 'Planes', rate: 100 };
  if (typeInfo(tables, 'helicopter', type)) return { category: 'Helicopters', rate: 100 };
  throw new Refusal('UNKNOWN_SHAPE', { type });
}

function padFields(category) {
  return category === 'Heliports' ? { heliport_callsign_id: 1, heliport_modulation: 0, heliport_frequency: '127.5', tasks: {} } : {};
}

/** A static: a group of one. Scripts know it by the name of its unit. */
export function staticGroup({ id, unitId, name, unitName, type, look, x, y, headingDeg, livery, dead = false }) {
  const heading = radians(headingDeg),
    point = { alt: 0, type: '', action: '', name: '', speed: 0, formation_template: '', x, y };
  return {
    groupId: id,
    name,
    x,
    y,
    heading,
    dead,
    hidden: false,
    route: { points: [point] },
    units: [{ unitId, name: unitName, type, ...look, x, y, heading, ...(livery && { livery_id: livery }) }],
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
    dynamicCargo: false,
    aircrafts: {},
    weapons: {},
    suppliers: {},
    jet_fuel: full,
    gasoline: full,
    diesel: full,
    methanol_mixture: full,
  };
}

/** An aircraft on the ground or in the air; `place` holds its stand, its height and its speed. Without a loadout it has no weapon. */
export function aircraftUnit(tables, { id, name, type, category, x, y, headingDeg, skill, onboard, callsign, livery, place, loadout }) {
  const info = typeInfo(tables, category, type),
    channels = Object.entries(info.radios ?? {});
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
    ...(channels.length && {
      Radio: Object.fromEntries(channels.map(([radio, list0]) => [radio, { channels: list0, modulations: {}, channelsNames: {} }])),
    }),
    ...(info.properties && { AddPropAircraft: info.properties }),
    payload: newPayload(tables, category, type, loadout),
  };
}

/** A flight; `start` is the table of its first point, which holds the actions of its task. */
export function flightGroup(tables, { id, name, category, type, task, units, start, lateActivation = false }) {
  const { frequencyMhz = 251 } = typeInfo(tables, category, type);
  return {
    ...DAY_START,
    groupId: id,
    name,
    x: get(start, 'x'),
    y: get(start, 'y'),
    task,
    taskSelected: true,
    communication: true,
    radioSet: false,
    frequency: frequencyMhz,
    modulation: 0,
    uncontrolled: false,
    uncontrollable: false,
    lateActivation,
    route: { points: [start] },
    units,
  };
}

/**
 * The callsigns of the units of a new flight, in the form its country uses: a number each, or the name of a flight, its number and the
 * place in it.
 * Refused: NO_FREE_CALLSIGN, BAD_CALLSIGN.
 * @param {string} [wanted]  « Enfield1 », or « 101 » for the first unit
 */
export function callsigns(tables, state, { country, type, category, count }, wanted) {
  const names = callsignNames(tables, country, category, type),
    used = usedCallsigns(state);
  if (!names) return numbers(wanted ?? used.highest + 1, count, wanted);
  const flights = names.flatMap((name, i) =>
    Array.from({ length: 9 }, (_, n) => ({ rank: i + 1, flight: n + 1, name: `${name}${n + 1}` })),
  );
  const chosen = wanted === undefined ? flights.find((f) => !used.has(f.name)) : flights.find((f) => f.name === wanted);
  if (!chosen)
    throw wanted === undefined ? new Refusal('NO_FREE_CALLSIGN', { country }) : new Refusal('BAD_CALLSIGN', { callsign: wanted, names });
  return Array.from({ length: count }, (_, i) => ({ 1: chosen.rank, 2: chosen.flight, 3: i + 1, name: `${chosen.name}${i + 1}` }));
}

/** The names that the flights of a country can take, or null where a callsign is a number. */
export function callsignNames(tables, country, category, type) {
  const place = countryInfo(tables, country)?.callsigns;
  return place === null || place === undefined
    ? null
    : tables.countries.callsigns[place][typeInfo(tables, category, type)?.callsigns ?? 'air'];
}

function numbers(first, count, wanted) {
  if (!Number.isInteger(Number(first)) || Number(first) < 1) throw new Refusal('BAD_CALLSIGN', { callsign: wanted, names: null });
  return Array.from({ length: count }, (_, i) => Number(first) + i);
}

/** The callsigns that a piece of the mission uses: the names of its flights, or the highest number. */
const callsignsIn = memo(({ category, all }) => {
  const flights = new Set();
  let highest = 0;
  for (const { table } of isAircraft(category) ? all : []) {
    for (const unit of list(get(table, 'units'))) {
      const callsign = get(unit, 'callsign'),
        name = get(callsign, 'name');
      if (typeof callsign === 'number') highest = Math.max(highest, callsign);
      else if (typeof name === 'string') flights.add(name.slice(0, -1));
    }
  }
  return { flights, highest };
});

function usedCallsigns(state) {
  const used = indexOf(state.docs.mission.root).pieces.map(callsignsIn);
  return {
    has: (name) => used.some(({ flights }) => flights.has(name)),
    highest: used.reduce((top, { highest }) => Math.max(top, highest), 100),
  };
}
