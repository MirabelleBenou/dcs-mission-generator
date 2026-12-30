/** The tool that puts a ready-made group: a missile site, a column, a depot. */
import { normalDeg } from '../../../core/geo.js';
import { freeName, usedNames } from '../../../core/edit.js';
import { loadTables } from '../../../core/tables.js';
import { clock } from '../../../core/views.js';
import { columnOf, unitsOnPath } from '../../../engine/column.js';
import { templateInput, workOut } from '../../../engine/templates.js';
import { t } from '../../i18n.js';
import { button } from '../../kit.js';
import { localName } from '../../names.js';
import { templateById } from '../../panels/templates/shelf.js';
import { openTemplates } from '../../panels/templates/window.js';
import { countryOf, facing, inARowButton, put, sideField, tapText } from '../place.js';
import { roadSpots } from '../room.js';

const START = { side: 'red', template: null, level: 'normal', layout: 'A' };
const TURNS_DEG = [0, ...[15, 30, 45, 60, 90, 120, 150].flatMap(deg => [deg, -deg]), 180];
const ANYWHERE = { isClear: () => true };                 // what stands there already is looked at in room.js
const now = ({ session }) => ({ ...START, ...session.tool.get().options });
/** The one in hand, or null: one of the user may have been deleted since. */
const inHand = app => {
  const { template } = now(app);
  return template && templateById(template);
};
const yearOf = state => Number(clock(state).date.slice(0, 4));

/** @type {import('../../tools.js').Tool} */
export const templateTool = {
  id: 'template',
  in3d: true,
  icon: 'template',
  wording: ({ template, inARow }) => `${template} ${inARow}`,
  take: app => inHand(app) || chooseTemplate(app),
  options(app) {
    const { side } = now(app), template = inHand(app);
    const label = template ? t('tool.template.change', { name: localName(template.name) }) : t('tool.template.choose');
    return [
      sideField(app, side),
      button({ label, name: 'tool-template', onClick: () => chooseTemplate(app) }),
      template && inARowButton(app),
      template && tapText(t('tool.tapToPlace')),
    ];
  },
  tap(app, pos) {
    const { side, level, layout } = now(app), template = inHand(app), tables = loadTables(), { state } = app.store;
    if (!template) return void chooseTemplate(app);
    const country = countryOf(app, tables, { side, category: 'vehicle', types: [] });
    if (!country) return;
    const ahead = facing(state, side, pos), name = freeName(localName(template.name), usedNames(state).group);
    const wanted = { level: template.level ?? level, layout, year: yearOf(state), side, country };
    const resolvedAt = ({ x, y }, headingDeg) => workOut(template, { ...wanted, x, y, headingDeg }, tables);
    const inputOf = resolved => templateInput(resolved, { side, name }), column = resolvedAt({ x: 0, y: 0 }, 0);
    const inputsAt = function* (spot) {
      if (spot.path) yield* onRoad(app.store, column, spot).map(inputOf);
      else for (const by of TURNS_DEG) yield inputOf(resolvedAt(spot, normalDeg(ahead + by)));
    };
    const spotsFirst = (terrain, point) => (column.moving ? roadSpots(terrain, point, columnOf(column).lengthM, ahead) : []);
    put(app, pos, { op: 'place_template', category: 'vehicle', label: 'op.placeTemplate', inputsAt, spotsFirst,
      refOf: ({ groupIds }) => ({ kind: 'group', id: groupIds[0] }) });
  },
};

/** The column with its vehicles one behind the other on the road; none when there is water there. */
function onRoad({ terrain }, column, { path, headM }) {
  const units = unitsOnPath({ terrain, ground: ANYWHERE }, column, path, headM);
  return units ? [{ ...column, units }] : [];
}

/** Opens the window; what is chosen there is then in hand. @param {{ template?: string, side?: string }} [asked]  to begin with */
export function chooseTemplate(app, asked = {}) {
  const { side, template, level, layout } = { ...now(app), ...asked };
  const onChoose = chosen => app.session.tool.set('template', { ...chosen, side });
  openTemplates({ template, level, layout, side, year: yearOf(app.store.state), onChoose });
}
