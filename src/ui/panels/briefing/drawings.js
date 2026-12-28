/** Who sees what is drawn on the map, layer by layer: one choice for the F10 map, the map of the briefing and the files. */
import { f10Drawings, f10Warnings } from '../../../export/f10.js';
import { t } from '../../i18n.js';
import { note, section, segmented } from '../../kit.js';
import { keepOpen } from '../../rp.js';
import { sideLabel } from '../../side.js';
import { toldWith, warningsList } from '../../told.js';
import { act } from '../run.js';

const SECTION = 'briefing.f10';
const VIEWERS = ['blue', 'red', 'all', 'nobody'];
const labelOf = to => (to === 'all' || to === 'nobody' ? t(`f10.${to}`) : sideLabel(to));

/** « 2 pour les bleus, 1 pour tous, 3 restent ici ». @param {ReturnType<typeof f10Drawings>} drawn */
export const whoSees = ({ counts }) => VIEWERS.filter(to => counts[to]).map(to => t(`f10.count.${to}`, { n: counts[to] })).join(', ')
  || t('f10.count.none');

/** Shows the section in its tab. @param {import('../../app.js').App} app */
export function openDrawings(app) {
  keepOpen(SECTION, true);
  app.show('briefing');
  setTimeout(() => document.querySelector(`[data-fold="${SECTION}"]`)?.scrollIntoView({ block: 'start' }));
}

/** @param {import('../../app.js').App} app */
export function drawingsSection(app) {
  const { state } = app.store, layers = state.meta.drawings.filter(({ items }) => items.length), drawn = f10Drawings(state);
  const isWaiting = layers.some(({ to }) => to === null);
  const summary = !layers.length ? t('f10.summary.none') : isWaiting ? t('f10.summary.choose') : whoSees(drawn);
  return section({ id: SECTION, title: t('f10.title'), summary, open: false, body: () => (layers.length ? [
    note(t('f10.text')),
    ...layers.flatMap(layer => [segmented({ label: layer.name || t('f10.unnamed'), name: `f10.${layer.id}`, value: layer.to,
      options: VIEWERS.map(value => ({ value, label: labelOf(value) })),
      onChange: to => act(app, 'show_drawings', { layerId: layer.id, to }, 'op.showDrawings') }),
    layer.to === null && note(t('f10.choose'))]),
    warningsList(f10Warnings(state, toldWith(app))),
    drawn.drawings.length > 0 && note(t('f10.unseen')),
  ] : [note(t('f10.none'))]) });
}
