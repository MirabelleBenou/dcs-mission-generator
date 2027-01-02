/**
 * Several groups in hand: what is done to all of them is one operation, so one step of undo. What one of them cannot do does not stop the
 * others, and is said at the end.
 */
import { loadTables } from '../core/tables.js';
import { centre, offset } from '../core/geo.js';
import { groupById, groups } from '../core/views.js';
import { isSound, removeAnd } from './actions.js';
import { countryFor } from './countries.js';
import { wholeRef } from './held.js';
import { t } from './i18n.js';
import { message } from './kit.js';
import { groundText, refusalText, sayRefusal, warningText } from './refusals.js';
import { isSiteLocked, setOf } from './sets.js';
import { spoken } from './words.js';

/** How far a group may stand aside when its place does not take it: never for the ground, by hand. */
const NEARBY_M = 500;
const BESIDE_M = 1000;
const ref = id => ({ kind: 'group', id });

/** These groups, each with its whole site. @param {number[]} ids @returns {number[]} */
export const withSites = (state, ids) => [...new Set(ids.flatMap(id => setOf(state, id).members.map(group => group.id)))];

/** The groups in hand. @param {import('./session.js').Session} session @returns {import('../core/views.js').GroupView[]} */
export const groupsInHand = ({ store: { state }, many }) => many.get().map(id => groupById(state, id)).filter(Boolean);

/** Are several groups in hand, or being chosen? */
export const isSeveral = ({ many, tool }) => many.get().length > 0 || (tool.get().name === 'choose' && Boolean(tool.get().options.several));

/**
 * Adds groups to those in hand, or takes them out when all of them are there. What was in hand alone is the first of them.
 * @param {number[]} ids  each stands for its site
 */
export function toggle(session, ids) {
  const now = inHand(session), touched = withSites(session.store.state, ids);
  session.many.set(touched.every(id => now.includes(id)) ? now.filter(id => !touched.includes(id)) : [...now, ...touched]);
}

/** Adds groups to those in hand. */
export const add = (session, ids) => session.many.set([...inHand(session), ...withSites(session.store.state, ids)]);

function inHand({ store: { state }, many, selection }) {
  const chosen = selection.get(), ids = many.get();
  if (ids.length || !chosen) return [...ids];
  const group = groups(state).find(({ id, units }) => (chosen.kind === 'group' ? id === chosen.id
    : chosen.kind === 'unit' && units.some(unit => unit.id === chosen.id)));
  return group ? withSites(state, [wholeRef(state, group.id).id]) : [];
}

/** Each touch adds a group or takes it out, until this is switched off. */
export function chooseSeveral(session, on, options = {}) {
  if (on) session.many.set(inHand(session));
  else session.many.set([]);
  session.tool.set('choose', { several: on, addPoints: false, source: null, circle: null, ...options });
}

/** Starts to choose the groups that will take the settings of this one. */
export const giveSettings = (session, id) => chooseSeveral(session, true, { source: id });

// ---- who can go

/** The ids of the units that others stand on: the deck of a ship, a pad. */
const carriers = state => new Set(groups(state).flatMap(({ route, units }) => [route[0]?.padUnitId, ...units.map(unit => unit.linkedTo)])
  .filter(id => id !== null && id !== undefined));

/** Why a group stays where it is: 'locked', 'parked' on its base, 'tied' to another; or null. */
function whyStays(state, group, carrying) {
  const { id, category, units, route: [start] } = group;
  if (isSiteLocked(state, id)) return 'locked';
  const linked = units.some(unit => unit.linkedTo !== null);
  if (category === 'static' ? linked : units.some(unit => carrying.has(unit.id))) return 'tied';
  return category !== 'static' && start && (start.airbaseId !== null || start.padUnitId !== null || linked) ? 'parked' : null;
}

/**
 * Those of the groups in hand that can move, and how many stay, by reason.
 * @returns {{ groups: import('../core/views.js').GroupView[], stays: { locked: number, parked: number, tied: number } }}
 */
export function movable(session) {
  const { state } = session.store, carrying = carriers(state), stays = { locked: 0, parked: 0, tied: 0 }, free = [];
  for (const group of groupsInHand(session)) {
    const why = whyStays(state, group, carrying);
    if (why) stays[why] += 1;
    else free.push(group);
  }
  return { groups: free, stays };
}

/** The point that they turn around: the mean of their places, as `rotate_objects` takes it. */
export const middleOf = list => centre(list.map(({ x, y }) => ({ x, y })));

// ---- what is done to them

/**
 * Moves them all, the patrols with their round; the flights that go to the objective follow it.
 * @param {{ x: number, y: number }} by  in metres
 */
export function moveAll(session, by) {
  const { groups: free, stays } = movable(session);
  if (!free.length) return void say({}, stays);
  const [first] = free, input = { refs: free.map(({ id }) => ref(id)), to: { x: first.x + by.x, y: first.y + by.y },
    route: 'loop', nearbyM: NEARBY_M };
  return void sayOf(session.run('move_objects', input, 'op.moveSeveral'), stays);
}

/** Turns them all around their middle, the patrols with their round. */
export function turnAll(session, byDeg) {
  const { groups: free, stays } = movable(session);
  if (!free.length || !byDeg) return void say({}, stays);
  const input = { refs: free.map(({ id }) => ref(id)), byDeg, pivot: 'together', route: 'loop', nearbyM: NEARBY_M };
  return void sayOf(session.run('rotate_objects', input, 'op.turnSeveral'), stays);
}

/** A copy of each, beside it; the copies are then in hand. A flight without another stand is not copied. */
export function duplicateAll(session) {
  const { store } = session, all = groupsInHand(session), ships = all.filter(({ category }) => category === 'ship');
  const parked = all.filter(group => ['parked', 'tied'].includes(whyStays(store.state, group, new Set())));
  const tries = [all, all.filter(group => !parked.includes(group) && !ships.includes(group))];
  let result = null, left = 0;
  for (const list of tries) {
    if (!list.length) continue;
    left = all.length - list.length;
    const refs = list.map(({ id }) => ref(id));
    // beside them, on the first side where the ground has nothing wrong for any
    const places = [1, 2].flatMap(far => [90, 135, 45, 180, 0, 225, 315, 270].map(way => offset(list[0], way, far * BESIDE_M)));
    const to = places.find(one => isSound(store, 'duplicate_objects', { refs, to: one })) ?? places[0];
    result = store.run('duplicate_objects', { refs, to, nearbyM: NEARBY_M }, 'op.duplicateSeveral');
    if (result.ok) break;
  }
  if (!result?.ok) return void sayRefusal(result?.error ?? { code: 'NO_STAND', params: {} });
  session.many.set(result.created.map(({ id }) => id));
  const said = { ...result, unusual: result.unusual, notCopied: left };
  return void say(said, {}, t('several.copied', { n: result.created.length }));
}

/** Takes them all away, but for those that are locked. Asks first when something still names one of them. */
export async function removeAll(session) {
  const { state } = session.store, all = groupsInHand(session), free = all.filter(({ id }) => !isSiteLocked(state, id));
  if (free.length) await removeAnd(session, free.map(({ id }) => ref(id)), 'op.deleteSeveral');
  if (free.length < all.length) say({}, { locked: all.length - free.length });
}

/** Locks these groups with their sites, or frees them. @param {number[]} ids @param {boolean} locked */
export const lock = (session, ids, locked) => session.run('lock_groups', { groupIds: withSites(session.store.state, ids), locked },
  locked ? 'op.lock' : 'op.unlock');

/** Gives them all to a side: each to the country of that side that has the most groups there and owns what it is made of. */
export function changeSideOfAll(session, side) {
  const { state } = session.store, tables = loadTables(), others = groupsInHand(session).filter(group => group.side !== side);
  const wanted = others.map(({ id, category, units }) => ({ groupId: id,
    country: countryFor(state, tables, { side, category, types: units.map(({ type }) => type) }) }));
  const changes = wanted.filter(({ country }) => country);
  const stay = others.length - changes.length, without = stay ? t('several.noCountry', { n: stay }) : '';
  if (!changes.length) return void message(without || t('several.already'), { kind: without ? 'error' : 'info' });
  const result = session.run('change_sides', { changes }, 'op.side');
  if (result.ok) say({ ...result, others: [without] }, {}, t(`several.side.${side}`, { n: result.moved.length }));
}

/** Gives some settings of a group to the others in hand. @param {number} fromId @param {string[]} sections */
export function copySettings(session, fromId, sections) {
  const toGroupIds = session.many.get().filter(id => id !== fromId);
  const result = session.run('copy_settings', { fromGroupId: fromId, toGroupIds, sections }, 'op.copySettings');
  if (!result.ok) return;
  const done = new Set(Object.values(result.copied).flat()).size, partly = new Set(result.skipped.map(({ groupId }) => groupId)).size;
  say({ ...result, others: [partly ? t('several.settings.partly', { n: partly }) : ''] }, {}, t('several.settings', { n: done }));
}

// ---- what is said at the end

// `unusual` is not a field like the others: it is asked for
const sayOf = (result, stays) => result.ok && say({ ...result, unusual: result.unusual }, stays);

const NO_ROOM = ['BAD_GROUND', 'OUTSIDE_THEATRE'];

/** Those that stayed for another reason than the ground: how many, and the reason of the first. */
function leftText(left) {
  const others = left.filter(({ code }) => !NO_ROOM.includes(code)), room = left.length - others.length;
  return [room && t('several.left', { n: room }), others.length && t('several.refused', { n: others.length, why: refusalText(others[0]) })];
}

/** What did not go as the others, and what the operation wants the user to know: nothing is said when all went well. */
function say({ followed = [], aside = [], left = [], notCopied = 0, warnings = [], others = [], unusual }, stays, done = '') {
  const said = [
    unusual && groundText(unusual),
    ...others,
    followed.length && t('map.followed', { n: followed.length, flights: spoken().list(followed.map(({ name }) => name)) }),
    aside.length && t('several.aside', { n: aside.length }),
    ...leftText(left),
    notCopied && t('several.notCopied', { n: notCopied }),
    ...Object.entries(stays).filter(([, n]) => n).map(([why, n]) => t(`several.stays.${why}`, { n })),
    ...new Set(warnings.map(warningText)),
  ].filter(Boolean);
  const kind = left.length || notCopied || unusual ? 'info' : 'done';
  if (done || said.length) message([done, ...said].filter(Boolean).join(' '), { kind });
}
