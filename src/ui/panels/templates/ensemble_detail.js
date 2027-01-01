/** An ensemble in the window of the templates: what it is made of, from above or in 3D, and what can be done to one of the user. */
import { countsOf } from '../../../core/ensembles.js';
import { LEVELS, inUse } from '../../../engine/templates.js';
import { el } from '../../dom.js';
import { countsText, ensembleFrom } from '../../ensembles.js';
import { t } from '../../i18n.js';
import { button, confirmLoss, note, notice, segmented, textField } from '../../kit.js';
import { localName } from '../../names.js';
import { composition } from '../../words.js';
import { giveTemplates } from './editor.js';
import { planOf } from './plan.js';
import { areKept, forgetOwn, keepOwn, newOwn } from './shelf.js';
import { ensembleUnits } from './units.js';

const CATEGORIES = ['vehicle', 'ship', 'static'];

/** What it holds, and the types of it, a line for each kind of thing. */
function about(ensemble, units) {
  const lines = CATEGORIES.map(category => ({ category, units: units.filter(unit => unit.category === category) }))
    .filter(({ units: some }) => some.length).map(composition);
  return [el('p', {}, el('b', {}, countsText(countsOf(ensemble)))), ...lines.map(note)];
}

/** @returns {{ units: Object[], settings: Node[], plan: () => SVGElement, below: Node[] }}  as `ourDetail` of window.js */
export function ourEnsembleDetail(template, { level, year, side, onLevel, in3d }) {
  const ensemble = ensembleFrom(template, { level, year, side }), units = ensembleUnits(ensemble, side);
  return {
    units,
    settings: [segmented({ label: t('templates.level'), value: level, name: 'templates.level', onChange: onLevel,
      options: LEVELS.map(value => ({ value, label: t(`level.${value}`) })) })],
    plan: () => planOf(units, { side }),
    below: [!inUse(template, year) && el('p', {}, `⚠ ${t('templates.notInUse', { year: String(year) })}`), ...about(ensemble, units),
      note(t('templates.real', { text: localName(template.real) })),
      note([!in3d && t('templates.above'), t('ensemble.ours')].filter(Boolean).join(' '))],
  };
}

/**
 * @param {import('../../../core/ensembles.js').Ensemble} ensemble  one of the user
 * @param {{ side: string, in3d: boolean, onOpen: (own: Object) => void, onChange: () => void, onGone: () => void }} parts
 */
export function ownEnsembleDetail(ensemble, { side, in3d, onOpen, onChange, onGone }) {
  const units = ensembleUnits(ensemble, side), { name } = ensemble;
  const drop = async () => {
    const sure = await confirmLoss({ title: t('ensemble.delete.title', { name }), text: t('templates.delete.text'),
      verb: t('templates.delete') });
    if (!sure) return;
    forgetOwn(ensemble.id);
    onGone();
  };
  return {
    units,
    settings: [textField({ label: t('templates.name'), value: name, name: 'templates.name',
      check: text => (text.trim() ? '' : t('ensemble.name.empty')), onChange: text => {
        keepOwn({ ...ensemble, name: text.trim() });
        onChange();
      } }), !areKept() && notice({ title: t('templates.notKept.title'), text: t('templates.notKept.text') })].filter(Boolean),
    plan: () => planOf(units, { side, ensemble }),
    below: [...about(ensemble, units), note([!in3d && t('ensemble.above'), t('ensemble.change')].filter(Boolean).join(' ')),
      el('div', { class: 'mg-row' },
        button({ label: t('templates.export'), name: 'templates.export', onClick: () => giveTemplates([ensemble], name) }),
        button({ label: t('templates.duplicate'), icon: 'copy', name: 'templates.duplicate',
          onClick: () => onOpen({ ...ensemble, ...newOwn(name) }) }),
        button({ label: t('templates.delete'), icon: 'trash', name: 'templates.delete', onClick: drop }))],
  };
}
