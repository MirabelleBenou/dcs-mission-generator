/** « Un entraînement »: the same flights against another enemy, as a file of its own. The mission that is open does not change. */
import { distance } from '../core/geo.js';
import { saveMiz } from '../core/miz.js';
import { loadTables } from '../core/tables.js';
import { briefing } from '../core/views.js';
import { LEVELS } from '../engine/templates.js';
import { trainingFrom, trainingKeeps } from '../engine/training.js';
import { withDcsTexts } from '../export/in_dcs.js';
import { el } from './dom.js';
import { fileName, giveFile } from './files.js';
import { t } from './i18n.js';
import { button, message, note, notice, openWindow, relabel, segmented } from './kit.js';
import { newSeed } from './panels/asked.js';
import { sayRefusal } from './refusals.js';
import { toldWith } from './told.js';
import { distanceText } from './units.js';
import { drawnText, whyList } from './why.js';

/** @type {import('./finish.js').Output} */
export const trainingOutput = {
  id: 'training',
  icon: 'dice',
  missing: ({ store: { state: { meta } }, terrain }) => {
    if (!meta.generator?.summary?.objective) return 'output.training.none';
    return terrain ? undefined : 'output.training.terrain';
  },
  run: openTraining,
};

function openTraining(app) {
  const wanted = { around: 'twin', easier: false };
  const body = el('div', { class: 'mg-finish' }), said = el('div', { role: 'status' });
  const change = changes => {
    Object.assign(wanted, changes);
    render();
  };
  const keeps = trainingKeeps(app.store.state, { terrain: app.terrain, tables: loadTables() });
  const { difficulty } = app.store.state.meta.generator.order;
  const render = () => body.replaceChildren(...[
    el('p', {}, t('training.text')),
    segmented({ label: t('training.around'), name: 'training.around', value: wanted.around, onChange: around => change({ around }),
      options: ['twin', 'same'].map(value => ({ value, label: t(`training.around.${value}`) })) }),
    note(t(`training.around.${wanted.around}.text`)),
    difficulty !== LEVELS[0] && segmented({ label: t('training.level'), name: 'training.level',
      value: wanted.easier ? 'easier' : 'same', onChange: level => change({ easier: level === 'easier' }),
      options: ['same', 'easier'].map(value => ({ value, label: t(`training.level.${value}`) })) }),
    ...keptLines(keeps), said].filter(Boolean));
  const give = button({ label: t('training.draw'), icon: 'dice', primary: true, name: 'training.draw', onClick: async () => {
    give.disabled = true;
    const made = await giveTraining(app, wanted);
    give.disabled = false;
    if (!made) return;
    said.replaceChildren(el('p', { class: 'mg-good' }, made.told), whyList(made.refused));
    relabel(give, t('training.again'));
  } });
  render();
  const { close } = openWindow({ title: t('training.title'), body: [body],
    actions: [button({ label: t('kit.close'), onClick: () => close() }), give] });
}

/** What stays and could tell something, then what is left out. */
function keptLines({ stays, left }) {
  const counted = (key, n) => n > 0 && t(`training.${key}`, { n });
  const named = (key, names) => names.length > 0 && t(`training.${key}`, { names: names.join(', ') });
  const line = (key, parts) => {
    const what = parts.filter(Boolean).join(', ');
    return what && notice({ title: t(`training.${key}`), text: t(`training.${key}.text`, { what }) });
  };
  return [
    line('stays', [...stays.groups, counted('zones', stays.zones), counted('triggers', stays.triggers), named('scripts', stays.scripts)]),
    line('left', [counted('sentences', left.sentences), counted('told', left.triggers), named('toldScripts', left.scripts),
      counted('goals', left.goals), counted('touched', left.touched), counted('drawings', left.drawings), counted('files', left.files)]),
  ];
}

/**
 * Draws one and hands its file.
 * @param {import('./app.js').App} app
 * @param {{ around: 'same'|'twin', easier: boolean }} wanted
 * @returns {Promise<{ told: string, refused: { code: string }[] } | null>} what to say of it; null when the reason why not was said
 */
async function giveTraining(app, wanted) {
  try {
    const { state, refused } = trainingToGive(app, wanted), name = `${fileName(briefing(state).title, 'training')}.miz`;
    giveFile(name, await saveMiz(state));
    const metres = distance(state.meta.generator.summary.objective, app.store.state.meta.generator.summary.objective);
    return { told: t('training.given', { name, distance: distanceText(metres) }), refused };
  } catch (error) {
    if (typeof error.code !== 'string') throw error;
    if (error.isOfDraw) message(drawnText(error), { kind: 'error' });
    else sayRefusal(error);
    return null;
  }
}

/** A training as its .miz has it, with its briefing. @returns {{ state: Object, refused: { code: string }[] }} */
export function trainingToGive(app, { around, easier, seed = newSeed() }) {
  const { store: { state }, terrain, work } = app, tables = loadTables(), told = toldWith(app);
  const made = trainingFrom(state, { terrain, tables, seed, around, easier, lang: told.lang });
  if (made.problem) throw Object.assign(new Error(made.problem.code), { role: 'objective', ...made.problem, isOfDraw: true });
  const written = withDcsTexts(made.state, { ...told, tables, saidSide: work.side });
  if (!written.ok) throw Object.assign(new Error(written.error.code), written.error);
  return { state: written.state, refused: made.refused };
}
