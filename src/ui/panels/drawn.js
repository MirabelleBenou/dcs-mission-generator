/** What a draw has just done, in one message: what is new, what stayed, what it left behind, and the way back. */
import { farDrawings } from '../../export/drawn_places.js';
import { firstNames } from '../../export/f10.js';
import { groups } from '../../core/views.js';
import { loadTables } from '../../core/tables.js';
import { sentencesAfterDraw } from '../../core/triggers/after_draw.js';
import { t } from '../i18n.js';
import { message } from '../kit.js';
import { showPlaces } from '../map/map.js';
import { textOf } from './triggers/words.js';
import { goalOf } from '../why.js';
import { isDrawn, redrawnIn } from './asked.js';

const goalIn = state => goalOf(state, state.meta.generator?.summary ?? undefined);

/**
 * To call before a draw: it looks at the mission as it is.
 * @param {import('../app.js').App} app
 * @returns {(options?: { isBrief?: boolean }) => void}  says what the draw did; `isBrief`: one group went elsewhere, and the map shows it:
 *   only what it left behind is said
 */
export function watchDraw(app) {
  const before = app.store?.state ?? null, read = app.store && wordsOf(app.store);
  return options => say(app, { before, read }, options);
}

function say(app, { before, read }, { isBrief } = {}) {
  const { store } = app, { state } = store, last = before?.meta.generator ? before : null, left = leftBehind(app, before);
  const said = [...(isBrief ? [] : [...(last ? changesOf(last, state) : []), ...placed(state)]),
    ...(before ? sentencesNow(before, state, read) : []), left?.text].filter(Boolean).join(' ');
  if (!said) return;
  const back = last && !isBrief && { label: t('undo'), run: () => backTo(store, before) };
  message(said, { kind: 'done', action: back || left?.action, other: back ? left?.action : undefined });
}

/** As it was before the draw, whatever was done since: doing it again is still possible. */
function backTo(store, before) {
  while (store.canUndo && store.state !== before) store.undo();
}

/** « Nouvel objectif : dépôt de munitions. Départ : Gaziantep. » */
function changesOf(before, state) {
  const [was, is] = [before, state].map(goalIn), [from, to] = [before, state].map(basesIn);
  const isElsewhere = is && (!was || was.x !== is.x || was.y !== is.y);
  return [isElsewhere && t('order.newObjective', { objective: is.title }), to && to !== from && t('order.newBase', { base: to })];
}

/** Where the flights of the draw that pilots fly leave from. */
function basesIn(state) {
  const { airports } = loadTables().theatres.theatres[state.theatre] ?? {};
  const names = groups(state).filter(group => isDrawn(group) && group.players > 0).map(({ route }) => airports?.[route[0]?.airbaseId]);
  return [...new Set(names)].filter(Boolean).join(', ');
}

/** Our flights alone, as on the timeline. « Posé : 24 véhicules, 3 vols. Gardé : 1 groupe que tu as retouché ou verrouillé. » */
function placed(state) {
  const isFresh = redrawnIn(state), drawn = groups(state).filter(isDrawn), fresh = drawn.filter(isFresh);
  const ground = fresh.filter(({ category }) => category === 'vehicle').reduce((sum, { units }) => sum + units.length, 0);
  const flights = fresh.filter(({ meta }) => meta.role === 'flight').length, kept = drawn.length - fresh.length;
  const count = [ground && t('finish.ground', { n: ground }), flights && t('count.flights', { n: flights })].filter(Boolean).join(', ');
  return [count && t('order.placed', { count }), kept && t('order.stayed', { n: kept })];
}

/** What became of the sentences of the triggers: those that go with the new objective, and those that somebody has to look at again. */
function sentencesNow(before, state, read) {
  const touched = sentencesAfterDraw(before, state, loadTables()), again = touched.filter(({ fate }) => fate !== 'follows');
  const n = touched.length - again.length;
  return [n && t('order.sentencesFollow', { n }),
    again.length && t('order.sentencesAgain', { n: again.length, list: again.map(({ id }) => read.get(id)).join(' ; ') })];
}

/** Each sentence of the mission in its words: after the draw, what it names may be gone. */
const wordsOf = store => new Map(store.run('list_triggers', {}).sentences.map(one => [one.id, textOf(store.state, one)]));

/** The drawings that a draw leaves far behind, when it takes the objective elsewhere: they still go in the .miz. */
function leftBehind(app, before) {
  const { state } = app.store, now = goalIn(state), was = before && goalIn(before);
  if (!now || (was && was.x === now.x && was.y === now.y)) return null;
  const { names, places } = farDrawings(state, now);
  return names.length ? { text: t('order.farDrawings', { n: names.length, names: firstNames(names).join(', ') }),
    action: { label: t('order.farDrawings.show'), run: () => showPlaces(app, places) } } : null;
}
