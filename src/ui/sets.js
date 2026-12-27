/**
 * What was put as one thing and stands in several groups: a battery with its support and its guard, a depot with its buildings, what stands
 * on an airfield. The screen shows one line for it, and moves or takes away the whole unless the user says otherwise.
 *
 * @typedef {import('../core/views.js').GroupView} GroupView
 * @typedef {{ key: string, main: GroupView, members: GroupView[] }} GroupSet  `members`: all of them, the main one first
 */
import { loadTables } from '../core/tables.js';
import { groupById, groups } from '../core/views.js';
import { t } from './i18n.js';
import { groupOfRef, groupTitle } from './titles.js';

const known = new WeakMap();

/** @param {Object} state @returns {Map<number, GroupSet>}  by the id of each group; a group on its own is a set of one */
export function setsOf(state) {
  const all = groups(state), last = known.get(all);
  if (last) return last;
  const byKey = new Map(), byGroup = new Map();
  for (const group of all) {
    const key = keyOf(state, group), set = byKey.get(key) ?? { key, main: group, members: [] };
    set.members.push(group);
    byKey.set(key, set);
    byGroup.set(group.id, set);
  }
  known.set(all, byGroup);
  return byGroup;
}

function keyOf(state, { id, side, meta }) {
  if (meta?.set) {
    // once the main group is gone, DCS and the core may give its id to another
    const isMain = groupById(state, meta.set)?.meta?.template === meta.template;
    return `${isMain ? 'group' : 'rest'} ${meta.set}`;
  }
  const onAirfield = meta?.source === 'generated' && !meta.template && meta.why?.find(({ code }) => code === 'ON_AIRFIELD');
  return onAirfield && meta.role === 'objective' ? `airfield ${onAirfield.params.airfield} ${side}` : `group ${id}`;
}

/** The set that a group belongs to. */
export const setOf = (state, groupId) => setsOf(state).get(groupId);

/** Does the whole set follow this group? Yes, until one of its groups, or one of their units, is in hand by itself. */
export function isTogether({ store: { state }, selection }, groupId) {
  const { key, members } = setOf(state, groupId), chosen = selection.get();
  const parted = chosen && (chosen.kind === 'unit' || chosen.alone) && groupOfRef(state, chosen);
  return members.length > 1 && !(parted && setOf(state, parted.id).key === key);
}

const plain = ({ kind, id }) => ({ kind, id });

/** What a ref stands for: a group with its whole set, itself first, unless it is `alone`. @param {import('./held.js').Ref} ref */
export function refsOf(state, ref) {
  if (ref.kind !== 'group' || ref.alone) return [plain(ref)];
  return [plain(ref), ...setOf(state, ref.id).members.filter(({ id }) => id !== ref.id).map(({ id }) => ({ kind: 'group', id }))];
}

/**
 * What goes with a thing when it moves, as things are in hand now.
 * @param {import('./session.js').Session} session
 * @param {import('./held.js').Ref} ref
 */
export const refsTogether = (session, ref) => refsOf(session.store.state,
  { ...ref, alone: ref.kind === 'group' && !isTogether(session, ref.id) });

// ---- what a set is made of

const PARTS_OF_SAM = [
  ['shoulder', /manpad|stinger/i],
  ['radar', /\b(str|tr|sr|cwar)\b|radar|tracker|^SNR/i],
  ['command', /\b(p?cp|CC|ECS|EPP|AMG)\b/],
];
const COUNTED = ['tank', 'carrier', 'artillery', 'aaa', 'radar', 'command', 'truck', 'infantry'];
const IN_ORDER = ['launcher', 'radar', 'aaa', 'tank', 'carrier', 'artillery', 'command', 'truck', 'infantry', 'shoulder', 'vehicle',
  'aircraft', 'building'];

function pieceOf(tables, category, { type, kind }) {
  if (category === 'plane' || category === 'helicopter' || kind === 'Planes' || kind === 'Helicopters') return 'aircraft';
  if (category === 'static') return 'building';
  const family = tables.vehicles.types[type]?.family;
  if (family === 'sam') return PARTS_OF_SAM.find(([, pattern]) => pattern.test(type))?.[0] ?? 'launcher';
  return COUNTED.includes(family) ? family : 'vehicle';
}

/** « 1 lanceur, 1 camion ». @param {GroupView[]} members */
export function piecesText(members) {
  const tables = loadTables(), count = {};
  for (const { category, units } of members) {
    for (const unit of units) {
      const piece = pieceOf(tables, category, unit);
      count[piece] = (count[piece] ?? 0) + 1;
    }
  }
  return IN_ORDER.filter(piece => count[piece]).map(piece => t(`piece.${piece}`, { n: count[piece] })).join(', ');
}

/** What a set is called: by its template, « Section SA-8 »; what stands on an airfield has no template. */
export const setTitle = ({ key, main }) => (key.startsWith('airfield') ? t('list.onAirfield') : groupTitle(main));
