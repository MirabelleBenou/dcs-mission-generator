/** Finding what an operation is about. */
import { groups, zones } from '../views.js';
import { locate, mission } from '../edit.js';
import { indexOf } from '../walk.js';
import { Refusal } from '../refusal.js';

const CLOSE = 5;

/**
 * The refs of an input, each by its id, without the doubles and without what goes along with another: a unit whose group is there too, the
 * zone of a target.
 */
export function resolveRefs(state, refs) {
  const byKey = new Map(refs.map((ref) => resolveRef(state, ref)).map((ref) => [`${ref.kind} ${ref.id}`, ref]));
  const found = [...byKey.values()];
  const zonesOfTargets = found.filter(({ kind }) => kind === 'target').map(({ id }) => state.meta.targets.find((t) => t.id === id).zoneId);
  const goesAlong = { unit: (id) => byKey.has(`group ${groupIdOfUnit(state, id)}`), zone: (id) => zonesOfTargets.includes(id) };
  return found.filter(({ kind, id }) => !goesAlong[kind]?.(id));
}

/** One ref by its id. Refused: NOT_FOUND, AMBIGUOUS_NAME, AMBIGUOUS_ID. */
export function resolveRef(state, { kind, id, name }) {
  if ((id === undefined) === (name === undefined)) throw new Refusal('BAD_VALUE', { field: 'ref', allowed: ['id', 'name'] });
  const found = id ?? idOfName(state, kind, name);
  requireExists(state, kind, found);
  return { kind, id: found };
}

function requireExists(state, kind, id) {
  if (kind === 'group' || kind === 'unit') locate(state, kind, id);
  else if (!named(state, kind).some((thing) => thing.id === id)) throw new Refusal('NOT_FOUND', { kind, id });
}

function named(state, kind) {
  if (kind === 'group') return groups(state);
  if (kind === 'unit') return groups(state).flatMap((group) => group.units);
  return kind === 'zone' ? zones(state) : state.meta.targets;
}

function idOfName(state, kind, name) {
  const all = named(state, kind),
    found = all.filter((thing) => thing.name === name);
  if (found.length > 1) throw new Refusal('AMBIGUOUS_NAME', { kind, name, ids: found.map((thing) => thing.id) });
  if (found.length) return found[0].id;
  const wanted = name.toLowerCase(),
    close = all.map((thing) => thing.name ?? '').filter((n) => n && (n.toLowerCase().includes(wanted) || wanted.includes(n.toLowerCase())));
  throw new Refusal('NOT_FOUND', { kind, name, close: close.slice(0, CLOSE) });
}

/** The id of the group that holds a unit. */
export function groupIdOfUnit(state, unitId) {
  return indexOf(mission(state)).units.get(unitId).id;
}
