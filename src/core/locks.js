/**
 * The padlock of a group. It holds the group where it is, whatever the operation: nobody moves it, turns it or takes it away, adds or takes
 * a unit, or changes where its route goes; and the next draw keeps it. Its settings can change. A site is one thing: when one of its groups
 * is locked, all of them are held. `runOperation` asks it of every operation, in one place, so none has to think of it.
 */
import { get, list } from './lua.js';
import { groupById } from './views.js';
import { indexOf } from './walk.js';
import { Refusal } from './refusal.js';

/**
 * The site that a group belongs to, as a key; a group on its own is a site of one.
 * @param {Record<string, object>} notes  `state.meta.groups`
 */
export function siteKey(notes, id) {
  const { site, set, template, source } = notes[id] ?? {};
  // the life of a base has one name, and is no site: what goes together there is a scene, an aircraft with what stands around it
  if (site && source !== 'life') return `site ${site}`;
  // once the main group is gone, its id may be given to another
  if (set) return `${notes[set]?.template === template ? 'group' : 'rest'} ${set}`;
  return `group ${id}`;
}

const known = new WeakMap();

/** The ids of the groups that a padlock holds. @returns {Set<number>} */
export function heldGroups({ meta: { groups } }) {
  if (!known.has(groups)) {
    const ids = Object.keys(groups).map(Number),
      sites = new Set(ids.filter((id) => groups[id].locked).map((id) => siteKey(groups, id)));
    known.set(groups, new Set(sites.size ? ids.filter((id) => sites.has(siteKey(groups, id))) : []));
  }
  return known.get(groups);
}

/** Does a group carry nothing of ours but its padlock? It was not changed: the checks do not look at it more than before. */
export const isOnlyLocked = (notes) => Object.keys(notes).every((name) => name === 'locked');

/** Where the units of a group are and look, and where its route goes: what a padlock holds. */
const standing = (table) =>
  JSON.stringify([
    list(get(table, 'units')).map((unit) => ['unitId', 'x', 'y', 'heading'].map((key) => get(unit, key))),
    list(get(table, 'route', 'points')).map((point) => [get(point, 'x'), get(point, 'y')]),
  ]);

/** Refuses what would move a group that is locked, or take it away: LOCKED, with its name. */
export function requireHeld(before, after) {
  const held = heldGroups(before),
    [was, is] = [before, after].map(({ docs }) => docs.mission.root);
  if (!held.size || was === is) return;
  for (const id of held) {
    const [old, now] = [was, is].map((root) => indexOf(root).groups.get(id)?.table);
    if (!old || old === now || (now && standing(old) === standing(now))) continue;
    throw new Refusal('LOCKED', { kind: 'group', id, name: groupById(before, id).name });
  }
}
