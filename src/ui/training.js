/** « Un entraînement »: the same flights against another enemy, as a file of its own. The mission that is open does not change. */
import { distance } from '../core/geo.js';
import { hasGround } from '../core/ground.js';
import { saveMiz } from '../core/miz.js';
import { loadTables } from '../core/tables.js';
import { briefing } from '../core/views.js';
import { LEVELS } from '../engine/templates.js';
import { trainingFrom, trainingKeeps } from '../engine/training.js';
import { withDcsTexts } from '../export/in_dcs.js';
import { el } from './dom.js';
import { datedName, giveFile } from './files.js';
import { t } from './i18n.js';
import { button, message, note, notice, openWindow, relabel, segmented } from './kit.js';
import { sayRefusal } from './refusals.js';
import { targetTitle } from './titles.js';
import { toldWith } from './told.js';
import { distanceText } from './units.js';
import { drawnText } from './why.js';

/** @type {import('./finish.js').Output} */
export const trainingOutput = {
  id: 'training',
  icon: 'training',
  place: 'training',
  missing: ({ store: { state: { meta } }, terrain }) => {
    if (!meta.generator?.summary?.objective) return 'output.training.none';
    return hasGround(terrain) ? undefined : terrain ? 'output.training.noGround' : 'output.training.terrain';
  },
  run: openTraining,
};

function openTraining(app) {
  try {
    keepsOf(app);
  } catch (error) {
    return sayBroken(error);
  }
  const wanted = { around: 'twin', easier: false };
  const body = el('div', { class: 'mg-finish' }), said = el('div', { role: 'status' });
  const change = changes => {
    Object.assign(wanted, changes);
    render();
  };
  const render = () => body.replaceChildren(...trainingFields(app, wanted, change), said);
  const give = button({ label: t('training.draw'), icon: 'dice', primary: true, name: 'training.draw', onClick: async () => {
    give.disabled = true;
    const made = await giveTraining(app, wanted).finally(() => { give.disabled = false; });
    if (!made) return;
    said.replaceChildren(...givenLines(made));
    relabel(give, t('training.again'));
  } });
  render();
  const { close } = openWindow({ title: t('training.title'), body: [body],
    actions: [button({ label: t('kit.close'), onClick: () => close() }), give] });
}

/** An error of the page, and not of who asked: a button that does nothing, without a word, helps nobody. */
export function sayBroken(error) {
  console.error(error);
  message(t('order.broke'), { kind: 'error' });
}

/** What the trainings of a mission keep and leave, worked out once for each state of it. */
let known = {};
export function keepsOf({ store: { state }, terrain }) {
  if (known.state !== state || known.terrain !== terrain) {
    const [twin, same] = ['twin', 'same'].map(around => trainingKeeps(state, { terrain, tables: loadTables(), around }));
    known = { state, terrain, twin, same };
  }
  return known;
}

/** What is asked of a training, and what it says before it is drawn: for the window of « Finish… » and for the order. */
export function trainingFields(app, { around, easier }, change) {
  const { state } = app.store, { difficulty } = state.meta.generator.order;
  return [el('p', {}, t('training.text')),
    segmented({ label: t('training.around'), name: 'training.around', value: around, onChange: value => change({ around: value }),
      options: ['twin', 'same'].map(value => ({ value, label: t(`training.around.${value}`) })) }),
    note(t(`training.around.${around}.text`)),
    difficulty !== LEVELS[0] && segmented({ label: t('training.level'), name: 'training.level',
      value: easier ? 'easier' : 'same', onChange: level => change({ easier: level === 'easier' }),
      options: ['same', 'easier'].map(value => ({ value, label: t(`training.level.${value}`) })) }),
    ...keptLines(state, keepsOf(app)[around]), note(t('training.many'))].filter(Boolean);
}

/** The file that was given, and what its draw could not do. */
export const givenLines = ({ told, refused }) => [el('p', { class: 'mg-good' }, told),
  ...(refused.length ? [el('ul', { class: 'mg-warnings' }, ...refused.map(one => el('li', {}, drawnText(one))))] : [])];

/** What stays and could tell something, then what is left out. */
function keptLines(state, { stays, left }) {
  const titleOfAim = aim => aim && (aim.group ?? targetTitle(state, aim.target));
  const counted = (key, n) => n > 0 && t(`training.${key}`, { n });
  const named = (key, names) => names.length > 0 && t(`training.${key}`, { names: names.join(', ') });
  const line = (key, parts) => {
    const what = parts.filter(Boolean).join(', ');
    return what && notice({ title: t(`training.${key}`), text: t(`training.${key}.text`, { what }) });
  };
  return [
    line('stays', [...stays.groups, ...stays.targets.map(target => targetTitle(state, target)), counted('zones', stays.zones),
      counted('triggers', stays.triggers), counted('shown', stays.files), named('scripts', stays.scripts)]),
    stays.radios.length > 0 && notice({ title: t('training.chosen'), text: t('training.chosen.text', { names: stays.radios.join(', ') }) }),
    stays.aim && notice({ title: t('training.aim'), text: t('training.aim.stays', { name: titleOfAim(stays.aim) }) }),
    stays.aiming.length > 0 && notice({ title: t('training.aiming'), text: t('training.aiming.text', { names: stays.aiming.join(', ') }) }),
    stays.numbered.length > 0
      && notice({ title: t('training.numbered'), text: t('training.numbered.text', { names: stays.numbered.join(', ') }) }),
    line('left', [left.aim && t('training.aim.left', { name: titleOfAim(left.aim) }), counted('radios', left.radios),
      counted('sentences', left.sentences), counted('told', left.triggers), named('toldScripts', left.scripts),
      counted('goals', left.goals), counted('touched', left.touched), counted('drawings', left.drawings), counted('files', left.files)]),
  ];
}

/** How many were given under each name since the page was opened: the same title may be drawn twice in the same minute. */
const given = new Map();
function ownName(name) {
  const n = (given.get(name) ?? 0) + 1;
  given.set(name, n);
  return n > 1 ? `${name}_${n}.miz` : `${name}.miz`;
}

/**
 * Draws one and hands its file.
 * @param {import('./app.js').App} app
 * @param {{ around: 'same'|'twin', easier: boolean }} wanted
 * @returns {Promise<{ told: string, refused: { code: string }[] } | null>} what to say of it; null when the reason why not was said
 */
export async function giveTraining(app, wanted) {
  try {
    const { state, refused } = trainingToGive(app, wanted), name = ownName(datedName({ title: briefing(state).title }, new Date()));
    giveFile(name, await saveMiz(state));
    const metres = distance(state.meta.generator.summary.objective, app.store.state.meta.generator.summary.objective);
    return { told: t('training.given', { name, distance: distanceText(metres) }), refused };
  } catch (error) {
    if (typeof error.code !== 'string') sayBroken(error);
    else if (error.isOfDraw) message(drawnText(error), { kind: 'error' });
    else sayRefusal(error);
    return null;
  }
}

/** The chance of the browser: nobody can play it again, and nothing of it is written. */
const chance = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

/** A training as its .miz has it, with its briefing. @returns {{ state: Object, refused: { code: string }[] }} */
export function trainingToGive(app, { around, easier, random = chance }) {
  const { store: { state }, terrain, work } = app, tables = loadTables(), told = toldWith(app);
  const made = trainingFrom(state, { terrain, tables, random, around, easier, lang: told.lang });
  if (made.problem) throw Object.assign(new Error(made.problem.code), { role: 'objective', ...made.problem, isOfDraw: true });
  const written = withDcsTexts(made.state, { ...told, tables, saidSide: work.side });
  if (!written.ok) throw Object.assign(new Error(written.error.code), written.error);
  return { state: written.state, refused: made.refused };
}
