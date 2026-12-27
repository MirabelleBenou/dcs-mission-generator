/** The tool that puts a ready-made group: a missile site, a column, a depot. */
import { normalDeg } from '../../../core/geo.js';
import { freeName, usedNames } from '../../../core/edit.js';
import { loadTables } from '../../../core/tables.js';
import { clock } from '../../../core/views.js';
import { findTemplate, resolveTemplate, templateInput } from '../../../engine/templates.js';
import { t } from '../../i18n.js';
import { button } from '../../kit.js';
import { localName } from '../../names.js';
import { countryOf, facing, inARowButton, put, sideField, tapText } from '../place.js';
import { openTemplates } from '../templates.js';

const START = { side: 'red', template: null, level: 'normal', layout: 'A' };
const TURNS_DEG = [0, ...[15, 30, 45, 60, 90, 120, 150].flatMap(deg => [deg, -deg]), 180];
const now = ({ session }) => ({ ...START, ...session.tool.get().options });
const nameOf = template => localName(findTemplate(template, loadTables()).name);
const yearOf = state => Number(clock(state).date.slice(0, 4));

/** @type {import('../../tools.js').Tool} */
export const templateTool = {
  id: 'template',
  icon: 'template',
  wording: ({ template, inARow }) => `${template} ${inARow}`,
  take: app => now(app).template || choose(app),
  options(app) {
    const { side, template } = now(app);
    const label = template ? t('tool.template.change', { name: nameOf(template) }) : t('tool.template.choose');
    return [
      sideField(app, side),
      button({ label, name: 'tool-template', onClick: () => choose(app) }),
      template && inARowButton(app),
      template && tapText(t('tool.tapToPlace')),
    ];
  },
  tap(app, pos) {
    const { side, template, level, layout } = now(app), tables = loadTables(), { state } = app.store;
    if (!template) return void choose(app);
    const country = countryOf(app, tables, { side, category: 'vehicle', types: [] });
    if (!country) return;
    const ahead = facing(state, side, pos), name = freeName(nameOf(template), usedNames(state).group);
    const wanted = { ...pos, level, layout, year: yearOf(state), side, country };
    const turned = by => resolveTemplate(template, { ...wanted, headingDeg: normalDeg(ahead + by) }, tables);
    const inputs = TURNS_DEG.map(by => templateInput(turned(by), { side, name }));
    put(app, { op: 'place_template', inputs, label: 'op.placeTemplate', refOf: ({ groupIds }) => ({ kind: 'group', id: groupIds[0] }) });
  },
};

function choose(app) {
  const { side, template, level, layout } = now(app);
  const onChoose = chosen => app.session.tool.set('template', chosen);
  openTemplates({ template, level, layout, side, year: yearOf(app.store.state), onChoose });
}
