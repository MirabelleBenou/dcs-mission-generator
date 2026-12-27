/** New groups, units, zones and stocks, as DCS writes them. Plain JavaScript that `fromJS` turns into tables. */
import { fromJS, get, isTable, list, relist, setIn } from './lua.js';
import { headingFields, newPoint } from './route.js';
import { indexOf } from './walk.js';
import { radians } from './geo.js';
import { countryInfo, typeInfo } from './tables.js';
import { Refusal } from './refusal.js';

const DAY_START = { start_time: 0, tasks: {}, hidden: false };
const ORDER_NUMBERS = { roe: 0, dispersalS: 8, alarm: 9 };

/** The tasks that give a group its orders, at its first point. */
export function orderTasks(orders = {}) {
  return Object.keys(ORDER_NUMBERS)
    .filter((name) => orders[name] !== undefined)
    .map((name, i) => ({
      number: i + 1,
      auto: false,
      enabled: true,
      id: 'WrappedAction',
      params: { action: { id: 'Option', params: { name: ORDER_NUMBERS[name], value: orders[name] } } },
    }));
}

/** The table of a group with other orders; those that are not given stay. An order that is there already keeps its task and its place. */
export function withOrders(table, orders) {
  const path = ['route', 'points', 1, 'task', 'params', 'tasks'],
    tasks = get(table, ...path);
  const numberOf = (task) => (get(task, 'params', 'action', 'id') === 'Option' ? get(task, 'params', 'action', 'params', 'name') : undefined);
  const old = isTable(tasks) ? list(tasks) : [],
    fresh = orderTasks(orders).filter((task) => !old.some((t) => numberOf(t) === task.params.action.params.name));
  const kept = old.map((task) => {
    const name = Object.keys(ORDER_NUMBERS).find((n) => ORDER_NUMBERS[n] === numberOf(task));
    return orders[name] === undefined ? task : setIn(task, ['params', 'action', 'params', 'value'], orders[name]);
  });
  const next = [...kept, ...fresh.map((task, i) => fromJS({ ...task, number: old.length + i + 1 }))];
  return setIn(table, path, relist(isTable(tasks) ? tasks : fromJS({}), next));
}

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

/** An aircraft on the ground or in the air; `place` holds its stand, its height and its speed. */
export function aircraftUnit(tables, { id, name, type, category, x, y, headingDeg, skill, onboard, callsign, livery, place }) {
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
    payload: { pylons: {}, fuel: info.fuelKg, flare: info.flare, chaff: info.chaff, gun: 100 },
  };
}

/** A flight; `start` is the table of its first point. */
export function flightGroup(tables, { id, name, category, type, units, start, lateActivation = false }) {
  const { task = 'Nothing', frequencyMhz = 251 } = typeInfo(tables, category, type);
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
  const chosen = wanted === undefined ? flights.find((f) => !used.flights.has(f.name)) : flights.find((f) => f.name === wanted);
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

function usedCallsigns(state) {
  const flights = new Set();
  let highest = 100;
  for (const { table, category } of indexOf(state.docs.mission.root).all) {
    if (category !== 'plane' && category !== 'helicopter') continue;
    for (const unit of list(get(table, 'units'))) {
      const callsign = get(unit, 'callsign'),
        name = get(callsign, 'name');
      if (typeof callsign === 'number') highest = Math.max(highest, callsign);
      else if (typeof name === 'string') flights.add(name.slice(0, -1));
    }
  }
  return { flights, highest };
}
