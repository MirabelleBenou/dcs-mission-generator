/**
 * A sentence that carries something goes on with what it is about: the men who are added to a group get off too, an aircraft that joins the
 * flight carries its share, the zone that somebody drags is where one lands from then on. `runOperation` asks it of every operation, so one
 * step of undo puts everything back.
 */
import { distance } from '../geo.js';
import { heldGroups } from '../locks.js';
import { Refusal } from '../refusal.js';
import { groupById, zones } from '../views.js';
import { arrivalsInStep } from './arrivals.js';
import { notesOf } from './notes.js';
import { sentencesOf, writeSentence } from './ours.js';
import { fromZoneOfValues, namedBy, recipeOf, zoneOfValues } from './recipes.js';

const SAME_PLACE_M = 1;
const TOGETHER = 'troopsTogether';
const CARRIES = ['troopsCarried', 'loadDelivered', 'troopsArrived', TOGETHER];

const zoneById = (state, id) => zones(state).find((zone) => zone.id === id);
const isThere = (zone, wanted) => distance(zone, wanted) <= SAME_PLACE_M && Math.abs(zone.radiusM - wanted.radiusM) <= SAME_PLACE_M;
const placeOf = ({ x, y }) => ({ x, y });
/** Is there something left to follow: who carries, what is carried, or somebody of those who arrive? */
const hasSubject = (state, { flightId, loadId, troops }) =>
  (flightId || loadId ? [flightId ?? loadId] : (troops ?? [])).some((id) => groupById(state, id));

/** The radius that somebody gave a zone, as the sentence can take it. */
function radiusIn(tables, { recipe }, zone) {
  const field = recipe === 'troopsCarried' ? 'radiusM' : 'distanceM',
    { min, max } = recipeOf(tables, recipe).fields[field];
  return Number.isFinite(zone.radiusM) ? { [field]: Math.min(max, Math.max(min, Math.round(zone.radiusM))) } : {};
}

/** The groups that the sentences of a team still carry, those that are gone left out. */
const teamIn = (state, tables, id) =>
  sentencesOf(state, tables).flatMap(({ values }) => (values.countedIn === id ? values.troops.filter((one) => groupById(state, one)) : []));

/** The values that a sentence has now: where its zones were put, and those of its groups that are still there. */
function valuesNow(tables, before, state, { id, recipe, values, made }) {
  const next = { ...values };
  if (recipe === TOGETHER) {
    // while a draw writes them one after the other, the sentence already says how many they will be
    const [was, is] = [before, state].map((one) => teamIn(one, tables, id).length);
    if (!is) return null;
    return is < was || is > next.groups ? { ...next, groups: is, enough: Math.min(next.enough, is) } : next;
  }
  if (values.troops) {
    next.troops = values.troops.filter((id) => groupById(state, id));
    if (next.enough >= next.troops.length) delete next.enough;
    if (!next.troops.length) return null;
  }
  const zone = zoneById(state, made.zoneId);
  if (zone && !isThere(zone, zoneOfValues(state, { recipe, values })))
    Object.assign(next, { to: placeOf(zone) }, radiusIn(tables, { recipe }, zone));
  const from = made.fromZoneId && zoneById(state, made.fromZoneId),
    was = from && zoneById(before, made.fromZoneId);
  // the zone goes with the men who wait, unless somebody took it elsewhere
  if (from && was && !isThere(from, was) && !isThere(from, fromZoneOfValues(state, next, made)))
    Object.assign(next, { from: placeOf(from) }, radiusIn(tables, { recipe }, from));
  return next;
}

function isInStep(state, { recipe, values, made }, next) {
  if (JSON.stringify(next) !== JSON.stringify(values)) return false;
  const { unitIds, men } = namedBy(state, values, recipe),
    from = made.fromZoneId && zoneById(state, made.fromZoneId);
  if (String(unitIds) !== String(made.unitIds) || men !== made.men) return false;
  return !made.groupIds || ((!from || isThere(from, fromZoneOfValues(state, values, made))) && arrivalsInStep(state, { values, made }));
}

/** Those of its groups that the operation moved by itself: they do not go twice as far. */
const movedOf = (before, state, { made: { groupIds = [] } }) =>
  groupIds.filter((id) => {
    const [was, is] = [groupById(before, id), groupById(state, id)];
    return was && is && distance(was, is) > SAME_PLACE_M;
  });

/**
 * The state where the sentences say what the mission has become. One that cannot be written again stays as it is, and the list of the
 * triggers says why; so does one whose own groups are locked.
 * @param {{ terrain: object | null, tables: object }} ctx
 * @returns {{ state: object, changed: { kind: string, id: number }[] }}
 */
export function keepInStep(ctx, before, after) {
  const { tables } = ctx,
    changed = [];
  if (before === after || !notesOf(after).some((note) => CARRIES.includes(note?.recipe))) return { state: after, changed };
  const held = heldGroups(after);
  let state = after;
  for (const { id } of sentencesOf(after, tables).filter(({ recipe }) => CARRIES.includes(recipe))) {
    const sentence = sentencesOf(state, tables).find((one) => one.id === id),
      { values, made } = sentence;
    if ((sentence.recipe !== TOGETHER && !hasSubject(state, values)) || made.groupIds?.some((group) => held.has(group))) continue;
    const next = valuesNow(tables, before, state, sentence);
    if (!next || isInStep(state, sentence, next)) continue;
    try {
      const how = { moved: movedOf(before, state, sentence) },
        written = writeSentence({ ...ctx, state }, state, { ...sentence, values: next }, sentence, how);
      ({ state } = written);
      const { groupIds = [] } = written.sentence.made;
      changed.push({ kind: 'sentence', id }, ...groupIds.map((group) => ({ kind: 'group', id: group })));
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
    }
  }
  return { state, changed };
}
