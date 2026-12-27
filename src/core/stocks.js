/**
 * What an airfield or a pad has for those who come: in the file `warehouses`, the airfields under `airports`, everything else under the id
 * of its unit. The editor empties a list that says nothing, and fills it again when it is asked; so do we.
 */
import { assign, fromJS, get, isTable, keys, list, relist } from './lua.js';
import { Refusal } from './refusal.js';

const FULL = 100; // what the DCS editor puts where nothing is said
const FLAGS = { aircraft: 'unlimitedAircrafts', weapons: 'unlimitedMunitions', fuel: 'unlimitedFuel' };
/** What a stock has of each fuel, in tons. */
const FUELS = { jet: 'jet_fuel', gasoline: 'gasoline', methanol: 'methanol_mixture', diesel: 'diesel' };
export const FUEL_NAMES = Object.keys(FUELS);
export const MAX_AMOUNT = 1000000; // that of the DCS editor
const KINDS = ['helicopters', 'planes'];
const isEmpty = (table) => !isTable(table) || keys(table).length === 0;
const isLimited = (stock, kind) => get(stock, FLAGS[kind]) === false;

/**
 * What a stock says, or null without one: `{ dynamicSpawn, hotStart, unlimited, amounts }`. `unlimited`: aircraft, weapons and fuel.
 * `amounts` says how many there are of what is counted, null for what is not: `aircraft` by type, null for one
 * without a limit, and without those of which there is none;
 * `weapons`, how many kinds there are, and the least and the most of one; `fuelT`, in tons.
 */
export function stockView(stock) {
  if (!isTable(stock)) return null;
  return Object.freeze({
    dynamicSpawn: get(stock, 'dynamicSpawn') === true,
    hotStart: get(stock, 'allowHotStart') === true,
    unlimited: Object.keys(FLAGS).every((kind) => !isLimited(stock, kind)),
    amounts: Object.freeze({
      aircraft: isLimited(stock, 'aircraft') ? aircraftOf(stock) : null,
      weapons: isLimited(stock, 'weapons') ? weaponsOf(stock) : null,
      fuelT: isLimited(stock, 'fuel') ? mapValues(FUELS, (field) => get(stock, field, 'InitFuel') ?? FULL) : null,
    }),
  });
}

const tableOr = (value) => (isTable(value) ? value : fromJS({}));
const mapValues = (object, change) => Object.fromEntries(Object.entries(object).map(([key, value]) => [key, change(value, key)]));

function aircraftOf(stock) {
  const counted = KINDS.flatMap((kind) => {
    const types = get(stock, 'aircrafts', kind);
    const amount = (type) => (get(types, type, 'unlimited') === true ? null : (get(types, type, 'initialAmount') ?? FULL));
    return isTable(types) ? keys(types).map((type) => [type, amount(type)]) : [];
  });
  return Object.fromEntries(counted.filter(([, amount]) => amount !== 0));
}

function weaponsOf(stock) {
  const amounts = list(get(stock, 'weapons')).map((weapon) => get(weapon, 'initialAmount') ?? FULL),
    there = amounts.filter((amount) => amount > 0);
  return { kinds: there.length, least: there.length ? Math.min(...there) : 0, most: Math.max(0, ...there) };
}

/** Every type that DCS brings, as the editor lists them for those who choose their aircraft during the game. */
function everyAircraft(tables) {
  const { helicopters, planes } = tables.dynamicSpawn;
  const listed = (types) =>
    Object.fromEntries(Object.entries(types).map(([type, wsType]) => [type, { initialAmount: FULL, wsType, unlimited: false }]));
  return { helicopters: listed(helicopters), planes: listed(planes) };
}

/**
 * The stock with other settings; what is not given stays. A dynamic spawn needs the list of the aircraft: one that has none gets them all.
 * Refused: STOCK_UNKNOWN, for limits on a stock that has no list to count.
 */
export function withStockSettings(tables, stock, { dynamicSpawn, hotStart, unlimited }) {
  const spawns = dynamicSpawn ?? get(stock, 'dynamicSpawn') === true,
    has = get(stock, 'aircrafts');
  if (unlimited === false && (isEmpty(has) || isEmpty(get(stock, 'weapons')))) throw new Refusal('STOCK_UNKNOWN');
  const noLimit = unlimited === undefined ? {} : Object.fromEntries(Object.values(FLAGS).map((flag) => [flag, unlimited]));
  const next = assign(stock, {
    ...(dynamicSpawn !== undefined && { dynamicSpawn }),
    ...(hotStart !== undefined && { allowHotStart: hotStart }),
    ...noLimit,
  });
  if (spawns) return isEmpty(has) ? assign(next, { aircrafts: everyAircraft(tables) }) : next;
  // without a limit nor a spawn, the editor keeps no list
  const bare = dynamicSpawn === false && get(next, FLAGS.aircraft) !== false && !isEmpty(has);
  return bare ? assign(next, { aircrafts: {} }) : next;
}

/**
 * The stock with these amounts: what is counted has a limit from then on, what is not said stays. The editor fills with a hundred of each
 * whatever a list leaves out: so the aircraft are all written, those that nobody named at `otherAircraft`, or as they were.
 * Refused: UNKNOWN_TYPE for an aircraft that no stock can hold, STOCK_UNKNOWN for weapons where no list says which they are.
 * @param {{ aircraft?: Record<string, number>, otherAircraft?: number, weapons?: number, fuelT?: Record<string, number> }} amounts
 *   `weapons`: how many of each
 */
export function withAmounts(tables, stock, { aircraft, otherAircraft, weapons, fuelT }) {
  let next = stock;
  if (aircraft || otherAircraft !== undefined) next = withAircraft(tables, next, aircraft ?? {}, otherAircraft);
  if (weapons !== undefined) {
    const all = get(next, 'weapons');
    if (isEmpty(all)) throw new Refusal('STOCK_UNKNOWN');
    const counted = list(all).map((weapon) => assign(weapon, { initialAmount: weapons }));
    next = assign(next, { weapons: relist(all, counted), [FLAGS.weapons]: false });
  }
  if (!fuelT) return next;
  const fuels = Object.entries(fuelT).map(([fuel, tons]) => [FUELS[fuel], assign(tableOr(get(next, FUELS[fuel])), { InitFuel: tons })]);
  return assign(next, { ...Object.fromEntries(fuels), [FLAGS.fuel]: false });
}

function withAircraft(tables, stock, aircraft, others) {
  const all = everyAircraft(tables),
    has = tableOr(get(stock, 'aircrafts'));
  const known = (kind) =>
    assign(
      tableOr(get(has, kind)),
      mapValues(all[kind], (entry, type) => get(has, kind, type) ?? entry),
    );
  const listed = Object.fromEntries(KINDS.map((kind) => [kind, known(kind)]));
  const stranger = Object.keys(aircraft).find((type) => !KINDS.some((kind) => isTable(get(listed[kind], type))));
  if (stranger) throw new Refusal('UNKNOWN_TYPE', { type: stranger });
  const counted = (types) => {
    const asked = keys(types).flatMap((type) => {
      const amount = Object.hasOwn(aircraft, type) ? aircraft[type] : others;
      return amount === undefined ? [] : [[type, assign(get(types, type), { initialAmount: amount, unlimited: false })]];
    });
    return assign(types, Object.fromEntries(asked));
  };
  return assign(stock, { aircrafts: assign(has, mapValues(listed, counted)), [FLAGS.aircraft]: false });
}
