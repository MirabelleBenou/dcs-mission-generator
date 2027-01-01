/** Keeping what is in hand as an ensemble: its name, what goes in, and what does not. */
import { countsOf } from '../../../core/ensembles.js';
import { el, rewrite } from '../../dom.js';
import { countsText, keptAs, wouldKeep } from '../../ensembles.js';
import { t } from '../../i18n.js';
import { button, message, note, notice, openWindow, textField, tick } from '../../kit.js';
import { refusalText } from '../../refusals.js';
import { listText } from '../../words.js';
import { planOf } from './plan.js';
import { areKept, keepOwn, newOwn } from './shelf.js';
import { ensembleUnits } from './units.js';

/** What does not go in, a few words for each reason; the last one is always true. */
function leftOut({ flights, linked, unknown, tasks, starts, arrivals, stocks }) {
  return [flights && t('ensemble.left.flights', { n: flights }), linked && t('ensemble.left.linked', { n: linked }),
    unknown.length && t('ensemble.left.unknown', { n: unknown.length, types: listText(unknown.slice(0, 4)) }),
    arrivals && t('ensemble.left.arrivals', { n: arrivals }), starts && t('ensemble.left.starts', { n: starts }),
    tasks && t('ensemble.left.tasks', { n: tasks }), stocks && t('ensemble.left.stocks'), t('ensemble.left.triggers')].filter(Boolean);
}

/**
 * @param {import('../../app.js').App} app
 * @param {(ensemble: import('../../../core/ensembles.js').Ensemble) => void} onPlace  « Le poser ailleurs »
 */
export function openKeep(app, onPlace) {
  const { session } = app, { store } = session, all = wouldKeep(session), named = newOwn(t('ensemble.new.name'));
  const wanted = { name: named.name, zones: true, drawings: true };
  const made = () => keptAs(store, { ...all, zoneIds: wanted.zones ? all.zoneIds : [], layers: wanted.drawings ? all.layers : [] },
    { ...named, name: wanted.name.trim() });
  const summary = el('p', { class: 'mg-ensemble-sum', role: 'status' }), picture = el('div', {});
  const keep = button({ label: t('ensemble.keep.do'), primary: true, name: 'ensemble.keep', onClick: () => {
    const ensemble = made();
    keepOwn(ensemble);
    window.close();
    message(t(areKept() ? 'ensemble.kept' : 'ensemble.kept.notOnDevice', { name: ensemble.name }), { kind: 'done',
      action: { label: t('ensemble.placeElsewhere'), run: () => onPlace(ensemble) } });
  } });
  const draw = () => {
    try {
      const ensemble = made();
      summary.textContent = countsText(countsOf(ensemble));
      rewrite(picture, [planOf(ensembleUnits(ensemble), { side: ensemble.side, ensemble })]);
      keep.disabled = false;
    } catch (error) {
      if (!error.code) throw error;
      summary.textContent = refusalText(error);
      keep.disabled = true;
    }
  };
  const count = layers => layers.reduce((sum, { items }) => sum + items.length, 0);
  const also = [['zones', all.zoneIds.length], ['drawings', count(all.layers)]].filter(([, n]) => n).map(([what, n]) => (
    tick({ label: t(`ensemble.with.${what}`, { n }), value: true, name: `ensemble.${what}`, onChange: on => {
      wanted[what] = on;
      draw();
    } })));
  const window = openWindow({ title: t('ensemble.keep.title'), actions: [keep], body: [
    textField({ label: t('templates.name'), value: wanted.name, name: 'ensemble.name',
      check: name => (name.trim() ? '' : t('ensemble.name.empty')), onChange: name => { wanted.name = name; } }),
    summary, picture, ...also,
    notice({ title: t('ensemble.left'), text: `${listText(leftOut(all))}.` }), note(t('ensemble.keep.help'))] });
  draw();
}
