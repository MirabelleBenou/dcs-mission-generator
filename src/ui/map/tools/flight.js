/** The tool that puts a flight of players: on the parking of a base, or in the air with the first point of its route. */
import { distance } from '../../../core/geo.js';
import { loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { message, numberField } from '../../kit.js';
import { countryOf, put, setOption, sideField, tapText, typeField } from '../place.js';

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
  wording: ({ from }) => from,
  options(app) {
    const { side, type, count, from } = now(app);
    return [
      sideField(app, side),
      typeField(app, { label: t('tool.flight.type'), types: flyable(loadTables()), value: type,
        familyOf: ({ helicopter }) => t(helicopter ? 'family.helicopter' : 'family.plane') }),
      numberField({ label: t('tool.flight.count'), value: count, min: 1, max: MOST, name: 'tool-count',
        onChange: n => setOption(app, 'count', n) }),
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

const putOnParking = (app, { id }) => putFlight(app, { start: 'parkingCold', airbaseId: id });
const putInTheAir = (app, pos, next) => putFlight(app, { start: 'air', pos, route: [{ pos: next }] });

/** After that, each tap adds a point to its route. */
function putFlight(app, start) {
  const { side, type, count } = now(app), tables = loadTables();
  const country = countryOf(app, tables, { side, category: categoryOf(tables, type), types: [type] });
  if (!country) return;
  const done = put(app, { op: 'add_flight', inputs: [{ side, country, type, count, player: true, ...start }], label: 'op.addFlight',
    refOf: ({ groupId }) => ({ kind: 'group', id: groupId }) });
  setOption(app, 'from', null);
  if (!done) return;
  app.session.tool.set('choose', { addPoints: true });
  message(t('tool.flight.route'), { kind: 'done' });
}
