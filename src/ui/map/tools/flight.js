/** The tool that puts a flight of players: on the parking of a base, or in the air with the first point of its route. */
import { distance } from '../../../core/geo.js';
import { groups } from '../../../core/views.js';
import { padUnder } from '../../pads.js';
import { loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { message, numberField, select } from '../../kit.js';
import { typeName } from '../../names.js';
import { typeChoices } from '../../panels/order_card.js';
import { noteTypes, usual } from '../../panels/usual.js';
import { countryOf, inARowButton, put, setOption, sideField, tapText } from '../place.js';
import { aircraftCategories } from '../../sorts.js';

/** The aircraft is asked for once; the next flights are of the same. */
const START = { side: 'blue', type: null, count: 2, from: null };
const BASE_M = 4000, DECK_M = 1500, SHIP_M = 300;
const MOST = 4;
function now({ session }) {
  const { side } = usual();
  return { ...START, ...(side && { side }), ...session.tool.get().options };
}
const categoryOf = (tables, type) => (tables.aircraft.types[type].helicopter ? 'helicopter' : 'plane');

/** @type {import('../../tools.js').Tool} */
export const flightTool = {
  id: 'flight',
  icon: 'flight',
  wording: ({ from, inARow, type }) => `${from?.x} ${from?.y} ${inARow} ${Boolean(type)}`,
  options(app) {
    const { side, type, count, from } = now(app);
    return [
      sideField(app, side),
      select({ label: t('tool.flight.type'), name: 'tool-type', search: true, value: type ?? '',
        categories: aircraftCategories(),
        onChange: value => setOption(app, 'type', value),
        options: [...(type ? [] : [{ value: '', label: t('tool.flight.choose') }]), ...typeChoices()] }),
      numberField({ label: t('tool.flight.count'), value: count, min: 1, max: MOST, name: 'tool-count',
        onChange: n => setOption(app, 'count', n) }),
      inARowButton(app),
      tapText(t(!type ? 'tool.flight.choose.first' : from ? 'tool.flight.next' : 'tool.flight.first')),
    ];
  },
  tap(app, point) {
    const { from, type, side } = now(app);
    if (!type) return message(t('tool.flight.choose.first'));
    if (from) return putInTheAir(app, from, point);
    const flight = { side, category: categoryOf(loadTables(), type), units: [{ type }] };
    const pad = padUnder(app.store.state, flight, point, DECK_M);
    if (pad) return putFlight(app, null, () => ({ start: 'parkingCold', padId: pad.id }));
    // on the ship itself: it says that it does not take this aircraft, and nothing is put
    const ship = shipUnder(app.store.state, side, point);
    if (ship) return message(t('tool.flight.noDeck', { ship: ship.name, type: typeName(loadTables(), flight.category, type) }));
    const base = nearestBase(app.store.terrain, point);
    if (base) return putOnParking(app, base);
    setOption(app, 'from', point);
    return message(t('tool.flight.next'));
  },
};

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
const putInTheAir = (app, pos, next) => putFlight(app, pos, ({ x, y }) => ({ start: 'air', pos: { x, y }, route: [{ pos: next }] }));

function putFlight(app, pos, startAt) {
  const { side, type, count } = now(app), tables = loadTables(), category = categoryOf(tables, type);
  const country = countryOf(app, tables, { side, category, types: [type] });
  if (!country) return;
  setOption(app, 'from', null);
  const done = put(app, pos, { op: 'add_flight', category, label: 'op.addFlight',
    inputsAt: spot => [{ side, country, type, count, player: true, ...startAt(spot) }],
    refOf: ({ groupId }) => ({ kind: 'group', id: groupId }) });
  if (!done) return;
  noteTypes([type]);
  message(t('tool.flight.route'), { kind: 'done' });
}
