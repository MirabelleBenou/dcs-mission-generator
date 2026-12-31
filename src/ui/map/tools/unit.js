/** The tool that puts a ground group. */
import { LAYOUT_NAMES } from '../../../core/layout.js';
import { loadTables, vehicleTypes } from '../../../core/tables.js';
import { clock } from '../../../core/views.js';
import { t } from '../../i18n.js';
import { numberField, select } from '../../kit.js';
import { SHIP_ORDER, unitCategories } from '../../sorts.js';
import { USUAL_SHIP_SPACING_M } from '../../../core/ships.js';
import { countryOf, facing, inARowButton, put, setOption, sideField, tapText, typeField } from '../place.js';

const START = { side: 'red', type: 'T-72B', count: 4, layout: 'column' };
const MOST = 99;
const now = ({ session }) => ({ ...START, ...session.tool.get().options });

const isShip = type => Object.hasOwn(loadTables().ships.types, type);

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

/** @type {import('../../tools.js').Tool} */
export const unitTool = {
  id: 'unit',
  in3d: true,
  icon: 'unit',
  wording: ({ inARow }) => inARow,
  options(app) {
    const { side, type, count, layout } = now(app);
    return [
      sideField(app, side),
      typeField(app, { label: t('tool.unit.type'), types: { ...vehicleTypes(loadTables()), ...loadTables().ships.types }, value: type,
        familyOf: ({ family }) => t(`family.${family}`), lastOf: outOfService(app), categories: unitCategories(),
        rankOf: ({ family }) => SHIP_ORDER.indexOf(family) }),
      numberField({ label: t('tool.unit.count'), value: count, min: 1, max: MOST, name: 'tool-count',
        onChange: n => setOption(app, 'count', n) }),
      select({ label: t('tool.unit.layout'), value: layout, name: 'tool-layout', onChange: value => setOption(app, 'layout', value),
        options: LAYOUT_NAMES.map(value => ({ value, label: t(`layout.${value}`) })) }),
      inARowButton(app),
      tapText(t(isShip(type) ? 'tool.tapTheSea' : 'tool.tapToPlace')),
    ];
  },
  tap(app, pos) {
    const { side, type, count, layout } = now(app), { state } = app.store;
    const category = isShip(type) ? 'ship' : 'vehicle', country = countryOf(app, loadTables(), { side, category, types: [type] });
    if (!country) return;
    const headingDeg = facing(state, side, pos), inputsAt = ({ x, y }) => [{ side, country, pos: { x, y }, units: [{ type, count }], layout,
      headingDeg, ...(category === 'ship' && { spacingM: USUAL_SHIP_SPACING_M }) }];
    put(app, pos, { op: category === 'ship' ? 'add_ships' : 'add_group', category, label: 'op.addGroup', inputsAt,
      refOf: ({ groupId }) => ({ kind: 'group', id: groupId }) });
  },
};
