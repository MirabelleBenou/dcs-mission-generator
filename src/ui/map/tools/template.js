/** The tool that puts a ready-made group: a missile site, a column, a depot. */
import { normalDeg } from '../../../core/geo.js';
import { freeName, usedNames } from '../../../core/edit.js';
import { loadTables } from '../../../core/tables.js';
import { clock } from '../../../core/views.js';
import { templateInput, workOut } from '../../../engine/templates.js';
import { t } from '../../i18n.js';
import { button } from '../../kit.js';
import { localName } from '../../names.js';
import { templateById } from '../../panels/templates/shelf.js';
import { openTemplates } from '../../panels/templates/window.js';
import { countryOf, facing, inARowButton, put, sideField, tapText } from '../place.js';

const START = { side: 'red', template: null, level: 'normal', layout: 'A' };
const TURNS_DEG = [0, ...[15, 30, 45, 60, 90, 120, 150].flatMap(deg => [deg, -deg]), 180];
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
    const wanted = { ...pos, level: template.level ?? level, layout, year: yearOf(state), side, country };
    const turned = by => workOut(template, { ...wanted, headingDeg: normalDeg(ahead + by) }, tables);
    const inputs = TURNS_DEG.map(by => templateInput(turned(by), { side, name }));
    put(app, { op: 'place_template', inputs, label: 'op.placeTemplate', refOf: ({ groupIds }) => ({ kind: 'group', id: groupIds[0] }) });
  },
};

/** Opens the window; what is chosen there is then in hand. @param {{ template?: string, side?: string }} [asked]  to begin with */
export function chooseTemplate(app, asked = {}) {
  const { side, template, level, layout } = { ...now(app), ...asked };
  const onChoose = chosen => app.session.tool.set('template', { ...chosen, side });
  openTemplates({ template, level, layout, side, year: yearOf(app.store.state), onChoose });
}
