/** What goes away was the target of a flight, or of guns: they are given another one in the same gesture, or are left without. */
import { distance } from '../core/geo.js';
import { hasRadar } from '../core/job-roles.js';
import { loadTables } from '../core/tables.js';
import { groupById, groups, tasksAt } from '../core/views.js';
import { el } from './dom.js';
import { t } from './i18n.js';
import { button, message, openWindow } from './kit.js';
import { groupTitle, objectiveOf } from './titles.js';
import { distanceText } from './units.js';
import { listText } from './words.js';

/** The tasks that name one of our own: another one is no target. */
const FRIENDS = ['escort', 'follow'];
/** From the nearest one on, how many are tried: a weapon that is meant for armour does not go for all of them. */
const TRIED = 12;

/** @typedef {{ groupId: number, index: number, taskIndex: number, job: string, field: 'targetId' | 'unitId' }} Attack */

/** The tasks that attack what goes away. @param {Object} state @param {{ kind: string, id: number }[]} refs @returns {Attack[]} */
export function attacksOn(state, refs) {
  const { targetId, unitId } = goneWith(state, refs), isGone = { targetId: id => targetId.has(id), unitId: id => unitId.has(id) };
  return groups(state).filter(({ id }) => !targetId.has(id)).flatMap(({ id: groupId, route }) => route.flatMap((point, index) =>
    (point.tasks ? tasksAt(state, groupId, index) : []).flatMap(({ task: job, params }, taskIndex) => {
      const field = !FRIENDS.includes(job) && Object.keys(isGone).find(name => isGone[name](params[name]));
      return field ? [{ groupId, index, taskIndex, job, field }] : [];
    })));
}

/** The groups that go away, and the units, those of these groups too. */
function goneWith(state, refs) {
  const targetId = new Set(refs.filter(({ kind }) => kind === 'group').map(({ id }) => id));
  const units = [...targetId].flatMap(id => groupById(state, id)?.units ?? []);
  return { targetId, unitId: new Set([...units, ...refs.filter(({ kind }) => kind === 'unit')].map(({ id }) => id)) };
}

/** The same tasks, on another group or on the unit of it that is the closest to a place. @returns {Object[]} operations */
export const aimedAt = (attacks, { id, units }, unitId = units[0].id) => attacks.map(({ groupId, index, taskIndex, field }) =>
  ({ op: 'change_task', input: { groupId, index, taskIndex, params: { [field]: field === 'targetId' ? id : unitId } } }));

/** A group with a radar: what a flight sent against the air defences is there for. */
export const isRadarSite = ({ category, units }) => category === 'vehicle' && units.some(({ type }) => hasRadar(loadTables(), type));

const hunts = (state, attacks) => attacks.some(({ groupId }) => groupById(state, groupId).task === 'SEAD');

/**
 * The enemies that could be attacked instead, the closest to the objective first; to what goes away, when that is the objective.
 * For a SEAD flight, those with a radar come before the others.
 * @returns {{ group: Object, distanceM: number, isObjective: boolean }[]}
 */
export function othersNear(state, refs, attacks) {
  const { targetId, unitId } = goneWith(state, refs), { side } = groupById(state, attacks[0].groupId), objective = objectiveOf(state);
  const isGone = ({ id, units }) => targetId.has(id) || units.every(unit => unitId.has(unit.id));
  const isLost = objective?.ref.kind === 'group' && targetId.has(objective.ref.id), all = groups(state);
  const isSead = hunts(state, attacks);
  const from = objective && !isLost ? objective : all.find(({ id, units }) => targetId.has(id) || units.some(unit => unitId.has(unit.id)));
  return all.filter(group => group.side !== side && group.side !== 'neutrals' && ['vehicle', 'ship'].includes(group.category)
    && !isGone(group))
    .map(group => ({ group, distanceM: distance(group, from), isObjective: from === objective }))
    .toSorted((a, b) => (isSead && isRadarSite(b.group) - isRadarSite(a.group)) || a.distanceM - b.distanceM)
    .slice(0, TRIED);
}

/**
 * Asks what the attackers do now.
 * @param {import('./session.js').Session} session
 * @param {{ refs: Object[], attacks: Attack[], others: string, run: (first: Object[], options?: { dryRun: true }) => string }} work
 *   `others`: who else names what goes away; `run` takes it away after these operations, and returns why not, or ''
 * @returns {Promise<boolean>}  false when the user gives up: nothing went away
 */
export const askNewTarget = (session, { refs, attacks, others, run }) => new Promise(answer => {
  const { state } = session.store, names = [...new Set(attacks.map(({ groupId }) => groupTitle(groupById(state, groupId))))];
  const who = { n: names.length, flights: listText(names) };
  const near = othersNear(state, refs, attacks).find(({ group }) => !run(aimedAt(attacks, group), { dryRun: true }));
  const choice = (label, act, primary) => button({ label, primary, onClick: () => {
    act();
    close();
  } });
  const give = operations => answer(!run(operations));
  const { job, field } = attacks[0];
  const { close } = openWindow({ title: t('retarget.title', who), onClose: () => answer(false), body: [
    el('p', {}, t('retarget.text', who)),
    near && el('p', {}, t(whyNear(near, hunts(state, attacks)), { target: groupTitle(near.group),
      distance: distanceText(near.distanceM) })),
    others && el('p', {}, t('retarget.others', { list: others }))].filter(Boolean),
  actions: [
    choice(t('retarget.leave', who), () => give([])),
    session.pickTarget && choice(t('retarget.onMap'), () => session.pickTarget(job, field, value => run(attacks.map(attack =>
      ({ op: 'change_task', input: { ...placeOf(attack), params: { [attack.field]: value } } }))))),
    near && choice(t('retarget.give', who), () => {
      give(aimedAt(attacks, near.group));
      sayGiven(session.store, state, groupTitle(near.group));
    }, true),
  ].filter(Boolean) });
});

/** The text that says why this one is proposed. */
function whyNear({ group, distanceM, isObjective }, isSead) {
  if (isSead && isRadarSite(group)) return 'retarget.radar';
  if (!isObjective) return 'retarget.nearestToIt';
  return distanceM ? 'retarget.nearest' : 'retarget.objective';
}

/** The new target in a word, with the way back to before anything went away. */
function sayGiven(store, before, target) {
  if (store.state === before) return;
  message(t('retarget.given', { target }), { kind: 'done', action: { label: t('undo'), run: () => {
    while (store.canUndo && store.state !== before) store.undo();
  } } });
}

const placeOf = ({ groupId, index, taskIndex }) => ({ groupId, index, taskIndex });
