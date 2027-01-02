/** What can be done to a chosen thing, from the bar under the map as from the panel. */
import { groupById } from '../core/views.js';
import { offset } from '../core/geo.js';
import { citedText } from './cited.js';
import { el } from './dom.js';
import { groupRef, heldBy } from './held.js';
import { t } from './i18n.js';
import { button, confirmLoss, message, openWindow } from './kit.js';
import { outOfOrder } from './panels/asked.js';
import { askNewTarget, attacksOn } from './retarget.js';
import { groundText, refusalText, sayRefusal, warningText } from './refusals.js';
import { isSiteLocked, isTogether, piecesText, refsTogether, setOf, setTitle } from './sets.js';
import { askSentences } from './spoken_of.js';
import { groupOfRef } from './titles.js';
import { anyTypeName } from './words.js';

const BESIDE_M = [500, 1000, 2000];

/** Takes a thing away. If a trigger, a task or a link still names it, asks first. @param {import('./session.js').Session} session */
export async function remove(session, { kind, id }) {
  const group = groupOfRef(session.store.state, { kind, id });
  if (group && isSiteLocked(session.store.state, group.id)) return void message(t('lock.stays'), { kind: 'error' });
  const refs = kind === 'group' && isTogether(session, id) ? await askWhole(setOf(session.store.state, id), id) : [{ kind, id }];
  if (refs) await keepingGroup(session, () => removeAnd(session, refs, 'op.delete'));
  return undefined;
}

/** When the unit in hand goes away, its group is in hand: what is left of it is what the user was working on. */
async function keepingGroup(session, change) {
  const { store, selection } = session, held = heldBy(session);
  await change();
  if (held?.level === 'unit' && !selection.get() && groupById(store.state, held.group.id)) {
    selection.set(groupRef(store.state, held.group.id));
  }
}

/** A group of a set: the whole set first, then this group alone. @returns {Promise<Object[] | null>}  null when the user gives up */
const askWhole = (set, id) => new Promise(answer => {
  const choice = (label, chosen, primary) => button({ label, primary, onClick: () => {
    answer(chosen.map(group => ({ kind: 'group', id: group.id })));
    close();
  } });
  const { close } = openWindow({ title: t('delete.set.title', { name: setTitle(set) }), onClose: () => answer(null),
    body: [el('p', {}, t('delete.set.text', { n: set.members.length, pieces: piecesText(set.members) }))],
    actions: [choice(t('choose.thisGroup'), [{ id }]), choice(t('choose.wholeSite'), set.members, true)] });
});

export async function removeAnd(session, refs, label, after = []) {
  const said = await askSentences(session.store, refs);
  if (!said) return;
  const run = (evenIfReferenced, first = [], options = {}) => session.store.run('apply_batch', { label, ...options,
    operations: [...said.before, ...first, { op: 'delete_objects', input: { refs, evenIfReferenced } }, ...after] }, label);
  const { state } = session.store, done = result => result.ok && sayWhatFollows(state, session.store.state, result);
  const result = run(false);
  if (result.ok) return void done(result);
  const { code, params } = result.error.params;
  if (code !== 'STILL_REFERENCED') return void sayRefusal(result.error);
  if (params.references.every(said.isKnown)) return void done(run(true));
  const attacks = attacksOn(state, refs), isAttack = ({ as, by, index }) => as === 'task' && attacks.some(({ groupId, index: at }) =>
    groupId === by.id && at === index);
  const text = citedText(state, params.references.filter(reference => !said.isKnown(reference) && !isAttack(reference)));
  if (attacks.length) {
    return void await askNewTarget(session, { refs, attacks, others: text, run: (first, options) => {
      const given = run(true, first, options);
      if (!options?.dryRun) done(given);
      return given.ok ? '' : refusalText(given.error);
    } });
  }
  const options = { title: t('delete.named.title'), text: t('delete.named.text', { list: text }), verb: t('delete.named.verb') };
  if (await confirmLoss(options)) done(run(true));
}

/** What became of the flights of a ship that is gone, else what the next draw would bring back. */
function sayWhatFollows(before, after, { warnings }) {
  const lost = warnings.filter(({ code }) => code === 'DECK_GONE').map(({ params }) => params.name);
  if (lost.length) message(`⚠ ${warningText({ code: 'DECK_GONE', params: { name: lost.join(', ') } })}`);
  else sayOutOfOrder(before, after);
}

/** A flight that the generator was asked for would come back with the next draw: it is no longer asked for, and that is said. */
function sayOutOfOrder(before, after) {
  const said = outOfOrder(before, after);
  if (!said) return;
  const { again, withIt } = said, flight = again && `${again.count} × ${anyTypeName(again.type)}`;
  const key = !again ? `outOfOrder${withIt ? '.withSupport' : ''}` : again.crew === 'ai' ? 'lastFlight' : 'lastPilots';
  message(t(`delete.${key}`, { flight }));
}

const NO_ROOM = ['BAD_GROUND', 'OUTSIDE_THEATRE'];

/** Is the operation done without fault of the ground? As a search reads it: by hand, it is done anyway. */
export function isSound(store, op, input) {
  const { ok, left = [] } = store.dry(op, input);
  return ok && !left.some(({ code }) => NO_ROOM.includes(code));
}

/** Puts a copy of a group, and of what goes with it, beside it, on the first side where the ground has nothing wrong, and chooses it. */
export function duplicate(session, id) {
  const { store } = session, group = groupById(store.state, id), refs = refsTogether(session, { kind: 'group', id });
  const places = BESIDE_M.flatMap(far => [90, 135, 45, 180, 0, 225, 315, 270].map(way => offset(group, way, far)));
  const sound = places.find(to => isSound(store, 'duplicate_objects', { refs, to }));
  let result = null;
  for (const to of sound ? [sound] : places) {
    result = store.run('duplicate_objects', { refs, to }, 'op.duplicate');
    if (result.ok || !NO_ROOM.includes(result.error.code)) break;
  }
  if (!result.ok) return sayRefusal(result.error);
  session.selection.set(result.created[0]);
  if (result.unusual) message(groundText(result.unusual));
}

/** One unit more, like the chosen one or the last; or one less, the chosen one or the last. */
export function changeCount(session, way) {
  const { store, selection } = session, { state } = store, chosen = selection.get();
  const group = groupOfRef(state, chosen);
  const unit = group.units.find(({ id }) => id === chosen.id && chosen.kind === 'unit') ?? group.units.at(-1);
  if (way > 0) {
    const result = session.run('add_unit', { groupId: group.id, type: unit.type }, 'op.addUnit');
    if (result.ok && result.unusual) message(groundText(result.unusual));
  }
  else if (group.units.length > 1) keepingGroup(session, () => takeOut(session, group, unit));
}

/** The others close up when the group stands in a formation. */
function takeOut(session, { id: groupId, meta, units }, unit) {
  const inOrder = meta?.formation && unit !== units.at(-1);
  const closeUp = inOrder ? [{ op: 'arrange_units', input: { groupId, layout: meta.formation } }] : [];
  return removeAnd(session, [{ kind: 'unit', id: unit.id }], 'op.removeUnit', closeUp);
}
