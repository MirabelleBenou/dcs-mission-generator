/** The tool that puts a building, or any static that we know. */
import { loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { massField } from '../../panels/crate.js';
import { countryOf, inARowButton, put, setOption, sideField, tapText, typeField } from '../place.js';
import { buildingCategories } from '../../sorts.js';
import { sideOfPlayers } from '../../titles.js';

const START = { side: 'red', type: '.Command Center' };
const isCrate = type => loadTables().statics.types[type]?.massKg !== undefined;
/** A building is most often the enemy's; a crate is for the players to lift, until somebody says otherwise. */
function now(app) {
  const given = { ...START, ...app.session.tool.get().options };
  return !given.sideByHand && isCrate(given.type) ? { ...given, side: sideOfPlayers(app) ?? 'blue' } : given;
}

/** What a crate of this type is put with: what somebody gave it, else its usual mass; undefined for a building. */
function massOf({ type, mass }) {
  const usual = loadTables().statics.types[type]?.massKg;
  return usual !== undefined && mass?.type === type ? mass.kg : usual;
}

/** @type {import('../../tools.js').Tool} */
export const buildingTool = {
  id: 'building',
  in3d: true,
  icon: 'building',
  wording: ({ inARow, type, mass }) => [inARow, massOf({ type, mass }) !== undefined && type].join(' '),
  options(app) {
    const { side, type, mass } = now(app), massKg = massOf({ type, mass });
    return [
      sideField(app, side),
      typeField(app, { label: t('tool.building'), types: loadTables().statics.types, value: type, categories: buildingCategories(),
        familyOf: ({ role }) => t(`building.${role}`) }),
      massKg !== undefined && massField({ type, massKg, onChange: kg => setOption(app, 'mass', { type, kg }) }),
      inARowButton(app),
      tapText(t('tool.tapToPlace')),
    ].filter(Boolean);
  },
  tap(app, pos) {
    const { side, type, mass } = now(app), country = countryOf(app, loadTables(), { side, category: 'static', types: [type] });
    const massKg = massOf({ type, mass });
    if (!country) return;
    put(app, pos, { op: 'add_static', category: 'static', label: 'op.addStatic',
      inputsAt: ({ x, y }) => [{ side, country, type, pos: { x, y }, ...(massKg !== undefined && { massKg }) }],
      refOf: ({ groupId }) => ({ kind: 'group', id: groupId }) });
  },
};
