/** The tool that puts a ready-made group: a missile site, a column, a depot; or an ensemble, which shows first (ensemble.js). */
import { freeName, usedNames } from '../../../core/edit.js';
import { loadTables } from '../../../core/tables.js';
import { clock } from '../../../core/views.js';
import { isFlotilla, workOut } from '../../../engine/templates.js';
import { t } from '../../i18n.js';
import { startCircle } from '../../ensembles.js';
import { button, tick } from '../../kit.js';
import { localName } from '../../names.js';
import { templateById } from '../../panels/templates/shelf.js';
import { openTemplates } from '../../panels/templates/window.js';
import { facing } from '../facing.js';
import { countryOf, inARowButton, put, setOption, sideField, tapText } from '../place.js';
import { ensembleInHand, ensembleOptions, ensembleWording, forgetInHand, showEnsemble } from './ensemble.js';
import { takeSupport } from './support.js';
import { groundPlaces, seaPlaces } from './template_places.js';

const START = { side: 'red', template: null, level: 'normal', layout: 'A', rescue: true };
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
  wording: ({ template, inARow }, app) => `${template} ${inARow} ${ensembleInHand(app) ? ensembleWording(app) : ''}`,
  take: app => inHand(app) || chooseTemplate(app),
  options(app) {
    if (ensembleInHand(app)) return ensembleOptions(app, () => chooseTemplate(app));
    const { side } = now(app), template = inHand(app);
    const label = template ? t('tool.template.change', { name: localName(template.name) }) : t('tool.template.choose');
    return [
      sideField(app, side),
      button({ label, name: 'tool-template', onClick: () => chooseTemplate(app) }),
      template?.rescue && tick({ label: t('ship.rescue'), value: now(app).rescue, name: 'tool-rescue',
        onChange: value => setOption(app, 'rescue', value) }),
      template && inARowButton(app),
      template && tapText(t(isFlotilla(template) ? 'tool.tapTheSea' : 'tool.tapToPlace')),
    ];
  },
  tap(app, pos) {
    const { side, level, layout } = now(app), template = inHand(app), tables = loadTables(), { state } = app.store;
    if (!template) return void chooseTemplate(app);
    if (ensembleInHand(app)) return void showEnsemble(app, pos);
    if (isFlotilla(template)) return void putFlotilla(app, pos, template);
    const country = countryOf(app, tables, { side, category: 'vehicle', types: [] });
    if (!country) return;
    const ahead = facing(state, side, pos), name = freeName(localName(template.name), usedNames(state).group);
    const wanted = { level: template.level ?? level, layout, year: yearOf(state), side, country };
    const { inputsAt, spotsFirst } = groundPlaces({ terrain: app.store.terrain, tables }, template, { wanted, name, ahead });
    put(app, pos, { op: 'place_template', category: 'vehicle', label: 'op.placeTemplate', inputsAt, spotsFirst,
      refOf: ({ groupIds }) => ({ kind: 'group', id: groupIds[0] }) });
  },
};

function putFlotilla(app, pos, template) {
  const { side, level, layout, rescue } = now(app), tables = loadTables(), { state, terrain } = app.store;
  const year = yearOf(state), types = workOut(template, { level, layout, year, side }, tables).units.map(({ type }) => type);
  const country = countryOf(app, tables, { side, category: 'ship', types });
  if (!country) return;
  const ahead = facing(state, side, pos), name = freeName(localName(template.name), usedNames(state).group);
  const { inputsAt } = seaPlaces({ terrain, tables }, template, { wanted: { level, layout, year, side, country }, name, ahead });
  const guardOf = { unitId: '$0.unitIds.0', on: true, name: t('ship.rescue.name') };
  const guard = [{ op: 'set_rescue', input: guardOf }], after = template.rescue && rescue ? guard : null;
  put(app, pos, { op: 'place_template', category: 'ship', label: 'op.placeTemplate', inputsAt, after,
    isWhole: input => input.groups.every(piece => piece.route),       // a place offered is one that it can leave
    refOf: result => ({ kind: 'group', id: (result.results?.[0] ?? result).groupIds[0] }) });
}

/** Opens the window; what is chosen there is then in hand. @param {{ template?: string, side?: string }} [asked]  to begin with */
export function chooseTemplate(app, asked = {}) {
  const { side, template, level, layout, sideByHand } = { ...now(app), ...asked };
  const onChoose = chosen => {
    forgetInHand();
    app.session.tool.set('template', { ...chosen, spot: null, isTurned: false });
  };
  openTemplates({ template, level, layout, side, sideByHand, year: yearOf(app.store.state), onChoose,
    onAir: kind => takeSupport(app, kind), onCircle: app.view3d ? null : () => startCircle(app.session) });
}
