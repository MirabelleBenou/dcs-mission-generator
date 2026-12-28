/** Who sees on the F10 map of DCS what is drawn on this one, layer by layer. */
import { f10Drawings, f10Warnings, viewersOf } from '../../../export/f10.js';
import { t } from '../../i18n.js';
import { note, section, segmented } from '../../kit.js';
import { sideLabel } from '../../side.js';
import { toldWith, warningsList } from '../../told.js';
import { act } from '../run.js';

const VIEWERS = ['blue', 'red', 'all', 'nobody'];
const labelOf = to => (to === 'all' || to === 'nobody' ? t(`f10.${to}`) : sideLabel(to));

/** @param {import('../../app.js').App} app */
export function drawingsSection(app) {
  const { state } = app.store, layers = state.meta.drawings.filter(({ items }) => items.length), told = toldWith(app);
  const { drawings, left } = f10Drawings(state, told), n = drawings.length;
  const summary = !layers.length ? t('f10.summary.none') : n ? t('f10.summary', { n }) : t('f10.summary.nobody');
  return section({ id: 'briefing.f10', title: t('f10.title'), summary, open: false, body: () => (layers.length ? [
    note(t('f10.text')),
    ...layers.map(layer => segmented({ label: layer.name || t('f10.unnamed'), name: `f10.${layer.id}`,
      value: viewersOf(state, layer, told.side), options: VIEWERS.map(value => ({ value, label: labelOf(value) })),
      onChange: to => act(app, 'show_drawings', { layerId: layer.id, to }, 'op.showDrawings') })),
    left > 0 && note(t('f10.left', { n: left })),
    warningsList(f10Warnings(state, told)),
    n > 0 && note(t('f10.unseen')),
  ] : [note(t('f10.none'))]) });
}
