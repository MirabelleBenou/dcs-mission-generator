/** The tool that puts a flight of players: on the parking of a base, or in the air with the first point of its route. */
import { distance } from '../../../core/geo.js';
import { loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { message, numberField } from '../../kit.js';
import { keepUsual, usual } from '../../panels/usual.js';
import { listText } from '../../words.js';
import { countryOf, inARowButton, put, setOption, sideField, tapText, typeField } from '../place.js';

/** What was flown last on this device, or nothing: it is asked for. */
const START = { side: null, type: null, count: 2, from: null };
const BASE_M = 4000;
const MOST = 4;
function now({ session }) {
  const { side, flight } = usual();
  return { ...START, ...(side && { side }), ...(flight && { type: flight.type, count: flight.count }), ...session.tool.get().options };
}
/** What keeps a flight from being put, as `tap` says it: « Choisis d’abord ton appareil. » */
function askFirst({ side, type }) {
  const lacks = [!side && 'side', !type && 'type'].filter(Boolean).map(name => t(`order.lack.${name}`));
  return lacks.length ? t('order.choose.first', { list: listText(lacks) }) : '';
}
/** The types that a player can fly are those with a task. */
const flyable = ({ aircraft }) => Object.fromEntries(Object.entries(aircraft.types).filter(([, { task }]) => task));
const categoryOf = (tables, type) => (tables.aircraft.types[type].helicopter ? 'helicopter' : 'plane');

/** @type {import('../../tools.js').Tool} */
export const flightTool = {
  id: 'flight',
  icon: 'flight',
  wording: ({ from, inARow, side, type }) => `${from?.x} ${from?.y} ${inARow} ${Boolean(side)} ${Boolean(type)}`,
  options(app) {
    const { side, type, count, from } = now(app), why = askFirst({ side, type });
    const types = typeField(app, { label: t('tool.flight.type'), types: flyable(loadTables()), value: type,
      familyOf: ({ helicopter }) => t(helicopter ? 'family.helicopter' : 'family.plane') });
    if (!type) types.querySelector('select').prepend(new Option(t('order.choose', { what: t('order.lack.type') }), '', true, true));
    return [
      sideField(app, side),
      types,
      numberField({ label: t('tool.flight.count'), value: count, min: 1, max: MOST, name: 'tool-count',
        onChange: n => setOption(app, 'count', n) }),
      inARowButton(app),
      tapText(why || t(from ? 'tool.flight.next' : 'tool.flight.first')),
    ];
  },
  tap(app, point) {
    const { from, side, type } = now(app), why = askFirst({ side, type });
    if (why) return message(why);
    if (from) return putInTheAir(app, from, point);
    const base = nearestBase(app.store.terrain, point);
    if (base) return putOnParking(app, base);
    setOption(app, 'from', point);
    return message(t('tool.flight.next'));
  },
};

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
  const { flight } = usual();
  keepUsual({ side, flight: { ...(flight?.type === type && flight), type, count } });
  message(t('tool.flight.route'), { kind: 'done' });
}
