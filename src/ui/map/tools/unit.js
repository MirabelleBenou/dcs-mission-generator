/** The tool that puts a ground group. */
import { LAYOUT_NAMES } from '../../../core/layout.js';
import { postOf, supportTypes } from '../../../core/support.js';
import { loadTables, vehicleTypes } from '../../../core/tables.js';
import { clock } from '../../../core/views.js';
import { rank } from '../../search.js';
import { countryFor } from '../../countries.js';
import { language, t } from '../../i18n.js';
import { numberField, select } from '../../kit.js';
import { SHIP_ORDER, unitCategories } from '../../sorts.js';
import { optionText } from '../../lists.js';
import { USUAL_SHIP_SPACING_M } from '../../../core/ships.js';
import { facing } from '../facing.js';
import { countryOf, inARowButton, put, setOption, sideField, tapText, typeField } from '../place.js';
import { anyTypeName } from '../../words.js';

const START = { side: 'red', type: 'T-72B' };
/** The number and the formation are kept for each category: four tanks do not make four carriers. */
const START_OF = { vehicle: { count: 4, layout: 'column' }, ship: { count: 1, layout: 'column' } };
const MOST = 99;
const WAYS = 4;                                                  // aircraft offered at once, at most
const isShip = type => Object.hasOwn(loadTables().ships.types, type);
const categoryOf = type => (isShip(type) ? 'ship' : 'vehicle');

function now({ session }) {
  const options = { ...START, ...session.tool.get().options }, category = categoryOf(options.type);
  return { ...options, ...START_OF[category], ...options.kept?.[category] };
}

/** Keeps a choice for the category of the type in hand. */
function keep(app, name, value) {
  const { type, count, layout, kept = {} } = now(app);
  setOption(app, 'kept', { ...kept, [categoryOf(type)]: { count, layout, [name]: value } });
}

/** The side that usually has this aircraft, then the other: who serves the others has a usual owner. */
function sides({ state }, tables, side, type) {
  const both = [side, side === 'red' ? 'blue' : 'red'], post = postOf(tables, type);
  if (!post) return both;
  const isUsual = one => supportTypes({ state, tables }, { side: one, kind: post.role }).some(got => got.type === type && got.isUsual);
  return both.sort((a, b) => isUsual(b) - isUsual(a));
}

/** The ships that were not in service in the year of the mission come after all the others, and say why. */
function outOfService({ store }) {
  const year = Number(clock(store.state).date.slice(0, 4)), { types } = loadTables().ships;
  return (info, type) => {
    if (!Object.hasOwn(types, type)) return null;
    const [from, to] = info.years;
    if (year < from) return t('tool.ship.notYet');
    return to !== null && year > to ? t('tool.ship.noLonger') : null;
  };
}

/**
 * The aircraft that a word names, each with the way to the tool that puts them. A word that only begins one says so when no unit answers.
 * @param {import('../../app.js').App} app
 */
function toFlight({ session, store }, side, query, found) {
  if (query.length < 2) return [];
  const tables = loadTables(), types = Object.keys(tables.aircraft.types);
  const ranks = rank(query, types.map(type => optionText({ label: anyTypeName(type), value: type, group: null })), language());
  const most = found ? 0 : 1;                                     // the ranks of search.js: typed whole, then a beginning
  return types.map((type, i) => ({ type, rank: ranks[i] })).filter(one => one.rank <= most).sort((a, b) => a.rank - b.rank).slice(0, WAYS)
    .map(({ type }) => ({ label: t('tool.unit.aircraft', { type: anyTypeName(type) }), run: () => {
      const { helicopter, task } = tables.aircraft.types[type], category = helicopter ? 'helicopter' : 'plane';
      const owner = sides(store, tables, side, type).find(one => countryFor(store.state, tables,
        { side: one, category, types: [type] }));
      session.tool.set('flight', { who: task ? 'players' : 'ai', type, from: null, ...(owner && { side: owner, sideByHand: true }) });
    } }));
}

/** @type {import('../../tools.js').Tool} */
export const unitTool = {
  id: 'unit',
  in3d: true,
  icon: 'unit',
  wording: ({ inARow, type = START.type }) => `${inARow} ${categoryOf(type)}`,
  options(app) {
    const { side, type, count, layout } = now(app);
    return [
      sideField(app, side),
      typeField(app, { label: t('tool.unit.type'), types: { ...vehicleTypes(loadTables()), ...loadTables().ships.types }, value: type,
        familyOf: ({ family }) => t(`family.${family}`), lastOf: outOfService(app), categories: unitCategories(),
        rankOf: ({ family }) => SHIP_ORDER.indexOf(family),
        elsewhere: (query, found) => toFlight(app, side, query, found) }),
      numberField({ label: t('tool.unit.count'), value: count, min: 1, max: MOST, name: 'tool-count',
        onChange: n => keep(app, 'count', n) }),
      select({ label: t('tool.unit.layout'), value: layout, name: 'tool-layout', onChange: value => keep(app, 'layout', value),
        options: LAYOUT_NAMES.map(value => ({ value, label: t(`layout.${value}`) })) }),
      inARowButton(app),
      tapText(t(isShip(type) ? 'tool.tapTheSea' : 'tool.tapToPlace')),
    ];
  },
  tap(app, pos) {
    const { side, type, count, layout } = now(app), { state } = app.store;
    const category = categoryOf(type), country = countryOf(app, loadTables(), { side, category, types: [type] });
    if (!country) return;
    const headingDeg = facing(state, side, pos), inputsAt = ({ x, y }) => [{ side, country, pos: { x, y }, units: [{ type, count }], layout,
      headingDeg, ...(category === 'ship' && { spacingM: USUAL_SHIP_SPACING_M }) }];
    put(app, pos, { op: category === 'ship' ? 'add_ships' : 'add_group', category, label: 'op.addGroup', inputsAt,
      refOf: ({ groupId }) => ({ kind: 'group', id: groupId }) });
  },
};
