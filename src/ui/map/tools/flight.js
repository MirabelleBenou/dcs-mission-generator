/**
 * The tool that puts a flight, of players or of the AI: on the parking of a base, or in the air with the first point of its route. A flight
 * of the AI whose base has no room for it, or a runway too short, starts in the air over it. A tanker or a radar aircraft of the AI is put
 * in its circuit, as the tool of the air support does it.
 */
import { distance } from '../../../core/geo.js';
import { groupById, groupOfUnit, groups } from '../../../core/views.js';
import { triedOn } from '../../../core/deck-places.js';
import { shortRunwayM } from '../../../core/runways.js';
import { chooseStands, standRef } from '../../../core/stands.js';
import { postOf } from '../../../core/support.js';
import { loadTables } from '../../../core/tables.js';
import { padUnder } from '../../pads.js';
import { t } from '../../i18n.js';
import { message, numberField, segmented, select } from '../../kit.js';
import { warningText } from '../../refusals.js';
import { rowAt } from '../aim.js';
import { typeName } from '../../names.js';
import { listText } from '../../words.js';
import { typeChoices } from '../../panels/order_card.js';
import { noteTypes, usual } from '../../panels/usual.js';
import { countryOf, inARowButton, put, setOption, sideField, tapText } from '../place.js';
import { DRONES, aircraftCategories } from '../../sorts.js';
import { otherEndFields, startField, tapCircuit } from './support.js';

/** The aircraft is asked for once; the next flights are of the same. */
const START = { side: 'blue', who: 'players', type: null, count: 2, from: null };
// a drone does not fly as fast as the usual plane
const OF_A_DRONE = { speedKmh: 250, altM: 5000 };
const BASE_M = 4000, DECK_M = 1500, SHIP_M = 300;
const MOST = 4;
function now({ session }) {
  const { side } = usual();
  return { ...START, ...(side && { side }), ...session.tool.get().options };
}
/** What it serves the others as, or undefined: a flight of players does what they want. */
const kindOf = ({ who, type }) => (who === 'ai' && type ? postOf(loadTables(), type)?.role : undefined);
/** What is about to be put on a base, or null: `{ side, type, category }`. What serves the others goes in its circuit. */
export function flightInHand(app) {
  const { side, type, from } = now(app);
  return type && !from && !kindOf(now(app)) ? { side, type, category: categoryOf(loadTables(), type) } : null;
}
const categoryOf = (tables, type) => (tables.aircraft.types[type].helicopter ? 'helicopter' : 'plane');

/** Would the flight in hand be parked there? A flight of the AI that cannot be is put in the air instead. */
export const parksOn = (app, airfield) => now(app).who !== 'ai' || canPark(app, airfield);

/**
 * Where the flight in hand would stand with its first aircraft on this point, from close (aim.js). Null: the point means what it means
 * from far, as it always does in the view in 3D.
 */
export function rowInHand(app, point) {
  const flight = flightInHand(app);
  if (!flight || app.view3d || !app.store.terrain) return null;
  const row = rowAt(app.store, { ...flight, count: now(app).count }, point);
  return row && parksOn(app, row.field) ? row : null;
}

/** @type {import('../../tools.js').Tool} */
export const flightTool = {
  id: 'flight',
  icon: 'flight',
  wording: ({ from, inARow, type, who, placed }) => [from?.x, from?.y, inARow, Boolean(type), who, placed, kindOf({ who, type })].join(' '),
  options(app) {
    const { side, who, type, count, from } = now(app), all = who === 'ai', serves = kindOf(now(app)), again = serves && otherEndFields(app);
    if (again) return again;
    return [
      sideField(app, side),
      segmented({ label: t('tool.flight.who'), hideLabel: true, name: 'tool-who', value: who,
        onChange: value => fliesIt(app, value),
        options: ['players', 'ai'].map(value => ({ value, label: t(`tool.flight.who.${value}`) })) }),
      select({ label: t('tool.flight.type'), name: 'tool-type', search: true, value: type ?? '',
        categories: aircraftCategories({ all }),
        onChange: value => setOption(app, 'type', value),
        options: [...(type ? [] : [{ value: '', label: t('tool.flight.choose') }]), ...typeChoices(undefined, { all })] }),
      serves ? startField(app) : numberField({ label: t('tool.flight.count'), value: count, min: 1, max: MOST, name: 'tool-count',
        onChange: n => setOption(app, 'count', n) }),
      inARowButton(app),
      tapText(t(serves ? 'tool.support.first' : !type ? 'tool.flight.choose.first' : from ? 'tool.flight.next' : 'tool.flight.first')),
    ];
  },
  tap(app, point, place) {
    const { from, type, side } = now(app);
    if (!type) return message(t('tool.flight.choose.first'));
    const serves = kindOf(now(app));
    if (serves) return tapCircuit(app, point, serves);
    if (from) return putInTheAir(app, from, point);
    // from close, a finger means a stand; on the mark of an airfield, which has a name, it means the airfield
    const row = !place && rowInHand(app, point);
    if (row) return putOnStands(app, row);
    const flight = { side, category: categoryOf(loadTables(), type), units: [{ type }] };
    const pad = padUnder(app.store.state, flight, point, DECK_M);
    if (pad) return putFlight(app, null, () => ({ start: 'parkingCold', padId: pad.id }));
    // on the ship itself: it says that it does not take this aircraft, and nothing is put
    const ship = shipUnder(app.store.state, side, point);
    if (ship) return message(t('tool.flight.noDeck', { ship: ship.name, type: typeName(loadTables(), flight.category, type) }));
    const base = nearestBase(app.store.terrain, point);
    if (base && now(app).who === 'ai' && !canPark(app, base)) {
      setOption(app, 'from', { x: base.x, y: base.y });
      return message(t('tool.flight.inAir', { type: typeName(loadTables(), flight.category, type) }));
    }
    if (base) return putOnParking(app, base);
    setOption(app, 'from', point);
    return message(t('tool.flight.next'));
  },
};

/** What is said of a helicopter that starts from a ship where nobody saw DCS put its type. */
function untried({ store: { state } }, groupId) {
  const tables = loadTables(), flight = groupById(state, groupId), ship = groupOfUnit(state, flight.route[0].padUnitId);
  if (flight.category !== 'helicopter' || ship?.category !== 'ship') return '';
  const [shipType, { type }] = [ship.units.find(({ id }) => id === flight.route[0].padUnitId).type, flight.units[0]];
  if (triedOn(tables, shipType, type)) return '';
  return t('tool.flight.untried', { type: typeName(tables, 'helicopter', type), ship: typeName(tables, 'ship', shipType) });
}

/** Players or the AI: a type that the players cannot fly does not stay in their hands. */
function fliesIt(app, who) {
  const { type } = now(app), keeps = who === 'ai' || !type || Boolean(loadTables().aircraft.types[type].task);
  app.session.tool.set('flight', { who, from: null, ...(!keeps && { type: null }) });
}

/** Has the base stands for this flight, and a runway that is long enough? */
function canPark(app, airfield) {
  const { type, count } = now(app), tables = loadTables(), category = categoryOf(tables, type), { state, terrain } = app.store;
  if (shortRunwayM(airfield, { type, category }, tables)) return false;
  try {
    chooseStands({ state, tables, terrain }, airfield.id, category, type, count);
    return true;
  } catch (error) {
    if (error.code !== 'NO_STAND') throw error;
    return false;
  }
}

/** The ship of this side on which the point is, whatever it takes. */
function shipUnder(state, side, point) {
  return groups(state).filter(group => group.category === 'ship' && group.side === side).flatMap(group => group.units)
    .find(unit => distance(unit, point) <= SHIP_M) ?? null;
}

function nearestBase(terrain, point) {
  const near = (terrain?.airfields ?? []).map(field => ({ field, far: distance(field, point) })).sort((a, b) => a.far - b.far)[0];
  return near?.far < BASE_M ? near.field : null;
}

const putOnParking = (app, { id }) => putFlight(app, null, () => ({ start: 'parkingCold', airbaseId: id }));
function putOnStands(app, { field, stands, asked, isTaken }) {
  const names = stands.map(stand => standRef(field, stand));
  const said = done => [isTaken && t('tool.flight.standTaken', { stand: asked.name }),
    t(done.stands.length > 1 ? 'tool.flight.onStands' : 'tool.flight.onStand',
      { stands: listText(done.stands), stand: done.stands[0] })];
  return putFlight(app, null, () => ({ start: 'parkingCold', airbaseId: field.id, stands: names }), said);
}
function putInTheAir(app, pos, next) {
  const point = { pos: next, ...(DRONES.includes(now(app).type) && OF_A_DRONE) };
  return putFlight(app, pos, ({ x, y }) => ({ start: 'air', pos: { x, y }, route: [point] }));
}

/** `placed`: what is said once it is there, from what the operation answered. */
function putFlight(app, pos, startAt, placed = () => [t('tool.flight.route')]) {
  const { side, who, type, count } = now(app), tables = loadTables(), category = categoryOf(tables, type), player = who === 'players';
  const country = countryOf(app, tables, { side, category, types: [type] });
  if (!country) return;
  setOption(app, 'from', null);
  const done = put(app, pos, { op: 'add_flight', category, label: 'op.addFlight',
    inputsAt: spot => [{ side, country, type, count, player, ...startAt(spot) }],
    refOf: ({ groupId }) => ({ kind: 'group', id: groupId }) });
  if (!done) return;
  // those are what the players fly: the order offers them first
  if (player) noteTypes([type]);
  const said = [...placed(done), ...done.warnings.slice(0, 1).map(one => `⚠ ${warningText(one)}`),
    untried(app, done.groupId)].filter(Boolean);
  message(said.join(' '), { kind: 'done' });
}
