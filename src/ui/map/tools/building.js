/** The tool that puts a building, or any static that we know. */
import { loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { countryOf, inARowButton, put, sideField, tapText, typeField } from '../place.js';
import { buildingCategories } from '../../sorts.js';

const START = { side: 'red', type: '.Command Center' };
const now = ({ session }) => ({ ...START, ...session.tool.get().options });

/** @type {import('../../tools.js').Tool} */
export const buildingTool = {
  id: 'building',
  in3d: true,
  icon: 'building',
  wording: ({ inARow }) => inARow,
  options(app) {
    const { side, type } = now(app);
    return [
      sideField(app, side),
      typeField(app, { label: t('tool.building'), types: loadTables().statics.types, value: type, categories: buildingCategories(),
        familyOf: ({ role }) => t(`building.${role}`) }),
      inARowButton(app),
      tapText(t('tool.tapToPlace')),
    ];
  },
  tap(app, pos) {
    const { side, type } = now(app), country = countryOf(app, loadTables(), { side, category: 'static', types: [type] });
    if (!country) return;
    put(app, pos, { op: 'add_static', category: 'static', label: 'op.addStatic',
      inputsAt: ({ x, y }) => [{ side, country, type, pos: { x, y } }], refOf: ({ groupId }) => ({ kind: 'group', id: groupId }) });
  },
};
