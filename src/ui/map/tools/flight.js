/** The tool that puts a flight of players: on the parking of a base, or in the air with the first point of its route. */
import { distance } from '../../../core/geo.js';
import { loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { message, numberField } from '../../kit.js';
import { countryOf, inARowButton, put, setOption, sideField, tapText, typeField } from '../place.js';

const START = { side: 'blue', type: 'Mi-24P', count: 2, from: null };
const BASE_M = 4000;
const MOST = 4;
const now = ({ session }) => ({ ...START, ...session.tool.get().options });
/** The types that a player can fly are those with a task. */
const flyable = ({ aircraft }) => Object.fromEntries(Object.entries(aircraft.types).filter(([, { task }]) => task));
const categoryOf = (tables, type) => (tables.aircraft.types[type].helicopter ? 'helicopter' : 'plane');

/** @type {import('../../tools.js').Tool} */
export const flightTool = {
  id: 'flight',
  icon: 'flight',
  wording: ({ from, inARow }) => `${from?.x} ${from?.y} ${inARow}`,
  options(app) {
    const { side, type, count, from } = now(app);
    return [
      sideField(app, side),
      typeField(app, { label: t('tool.flight.type'), types: flyable(loadTables()), value: type,
        familyOf: ({ helicopter }) => t(helicopter ? 'family.helicopter' : 'family.plane') }),
      numberField({ label: t('tool.flight.count'), value: count, min: 1, max: MOST, name: 'tool-count',
        onChange: n => setOption(app, 'count', n) }),
      inARowButton(app),
      tapText(t(from ? 'tool.flight.next' : 'tool.flight.first')),
    ];
  },
  tap(app, point) {
    const { from } = now(app);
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
  if (done) message(t('tool.flight.route'), { kind: 'done' });
}
