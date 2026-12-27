/**
 * What an airfield or a pad has for those who come: in the file `warehouses`, the airfields under `airports`, everything else under the id
 * of its unit. The editor empties a list that says nothing, and fills it again when it is asked; so do we.
 */
import { assign, get, isTable, keys } from './lua.js';
import { Refusal } from './refusal.js';

const FULL = 100;
const FLAGS = { aircraft: 'unlimitedAircrafts', weapons: 'unlimitedMunitions', fuel: 'unlimitedFuel' };
const isEmpty = (table) => !isTable(table) || keys(table).length === 0;

/** What a stock says: `{ dynamicSpawn, hotStart, unlimited }`, or null without one. `unlimited`: aircraft, weapons and fuel. */
export function stockView(stock) {
  if (!isTable(stock)) return null;
  return Object.freeze({
    dynamicSpawn: get(stock, 'dynamicSpawn') === true,
    hotStart: get(stock, 'allowHotStart') === true,
    unlimited: Object.values(FLAGS).every((flag) => get(stock, flag) !== false),
  });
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
