/** What a draw has just done, in one message: what is new, what stayed, what it left behind, and the way back. */
import { farDrawings } from '../../export/drawn_places.js';
import { firstNames } from '../../export/f10.js';
import { groups } from '../../core/views.js';
import { kindOfSlot } from '../../engine/names.js';
import { loadTables } from '../../core/tables.js';
import { sentencesAfterDraw } from '../../core/triggers/after_draw.js';
import { t } from '../i18n.js';
import { message } from '../kit.js';
import { baseTitle, fromPlace } from '../names.js';
import { showPlaces } from '../map/map.js';
import { textOf } from './triggers/words.js';
import { goalOf } from '../why.js';
import { isRouteOurs, isStartOurs } from '../../engine/flights.js';
import { groupTitle } from '../titles.js';
import { isDrawn, redrawnIn } from './asked.js';
import { undoTo } from '../undo.js';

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
  const sinceLast = !isBrief && last ? [...stayed(last, state), ...heldBases(last, state)] : [];
  const said = [...(isBrief ? [] : [...(last ? changesOf(last, state) : []), ...placed(state)]), ...sinceLast,
    ...(before ? sentencesNow(before, state, read) : []), left?.text].filter(Boolean).join(' ');
  if (!said) return;
  const back = last && !isBrief && undoTo(store, before);
  message(said, { kind: 'done', action: back || left?.action, other: back ? left?.action : undefined });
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

/** Our flights alone, as on the timeline, then those that serve them all. « Posé : 24 véhicules, 3 navires, 3 vols, 1 ravitailleur. » */
function placed(state) {
  const isFresh = redrawnIn(state), drawn = groups(state).filter(isDrawn), fresh = drawn.filter(isFresh);
  const [ground, ships] = ['vehicle', 'ship'].map(sort => fresh.filter(({ category }) => category === sort)
    .reduce((sum, { units }) => sum + units.length, 0));
  const flights = fresh.filter(({ meta }) => meta.role === 'flight').length;
  const [radars, tankers] = ['awacs', 'tanker'].map(kind => fresh.filter(({ meta: { slot = '' } }) => kindOfSlot(slot) === kind).length);
  const count = [ground && t('finish.ground', { n: ground }), ships && t('count.ships', { n: ships }),
    flights && t('count.flights', { n: flights }), radars && t('count.awacs', { n: radars }),
    tankers && t('count.tankers', { n: tankers })].filter(Boolean).join(', ');
  return [count && t('order.placed', { count })];
}

/**
 * « FLT-02 garde la route que tu as retouchée. Gardé : OBJ-01, que tu as retouché ou verrouillé. » A site is one thing, whatever is in it.
 */
function stayed(before, state) {
  const isFresh = redrawnIn(state), kept = groups(state).filter(group => isDrawn(group) && !isFresh(group));
  const routes = before.meta.generator.summary?.routes ?? [];
  // a padlock holds a route that is still ours
  const isOnItsWay = ({ id, route, meta: { locked, ...meta } }) => meta.role === 'flight'
    && !isRouteOurs({ route, meta }, routes.find(({ groupId }) => groupId === id));
  const named = (key, some) => {
    const names = [...new Set(some.map(({ name, meta }) => (meta.role === 'flight' ? name : meta.site ?? name)))];
    return names.length > 0 && t(key, { n: names.length, names: firstNames(names).join(', ') });
  };
  return [named('order.stayedRoute', kept.filter(isOnItsWay)), named('order.stayed', kept.filter(group => !isOnItsWay(group)))];
}

/** « FLT-01 part toujours de Hama, la base que tu as choisie. » A flight goes to the new objective from the base that somebody gave it. */
function heldBases(before, state) {
  const { airports } = loadTables().theatres.theatres[state.theatre] ?? {}, routes = before.meta.generator.summary?.routes ?? [];
  const isChosen = group => isDrawn(group) && group.meta.role === 'flight' && group.route.length > 0
    && !isStartOurs(group, routes.find(({ groupId }) => groupId === group.id));
  const all = groups(state), chosen = new Map(groups(before).filter(isChosen).map(group => [group.id, group]));
  return all.filter(({ id }) => chosen.has(id)).map(({ id, name, route: [start] }) => {
    const [was] = chosen.get(id).route, isSame = start?.airbaseId === was.airbaseId && start?.padUnitId === was.padUnitId;
    const pad = start && start.padUnitId !== null && all.find(({ units }) => units.some(unit => unit.id === start.padUnitId));
    const base = pad ? groupTitle(pad) : airports?.[start?.airbaseId];
    return isSame && base && t('order.keptBase', { name, from: fromPlace(baseTitle(base)) });
  });
}

/** The sentences of the triggers: those that go with the new objective, those that lost what they name, those that call from afar. */
function sentencesNow(before, state, read) {
  const touched = sentencesAfterDraw(before, state, loadTables());
  return ['follows', 'gone', 'left'].map(now => {
    const some = touched.filter(({ fate }) => fate === now);
    return some.length && t(`order.sentences.${now}`, { n: some.length, list: some.map(({ id }) => read.get(id)).join(' ; ') });
  });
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
