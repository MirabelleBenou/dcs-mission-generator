/**
 * What the last draw says of the mission, as long as it is still true: who marches on whom, where a column goes, who flies first. Somebody
 * may have moved a group or changed a route since; the briefing then says what it sees in the mission, and nothing of this.
 *
 * @typedef {{ genre: 'strike' | 'support' | 'interdiction' | 'airDefence' | 'transport', place: { x: number, y: number } | null,
 *   friends: import('../core/views.js').GroupView | null, stance: 'holds' | 'advances' | null, atS: number | null,
 *   isUrgent: boolean, end: { x: number, y: number, atS: number } | null, signal: { colour: string, menuText: string } | null,
 *   waits?: { sentenceId: number, afterS: number | null, overS: number | null, isInRange: boolean,
 *     tanks: 'ours' | 'theirs' | 'both' | null, later?: { names: string[], fromS: number, wakesS: number, isFirst: boolean } },
 *   atOnce?: true, byS?: number | null, lateS?: number | null, stops: boolean,
 *   waves: { ids: number[], afterS: number }[],
 *   startUpMin: number | null }} Story  `place`: where the players find the objective, when it is on its way; `isUrgent`: our troops
 *   are the weaker ones; `atS`: the first shots, or the hour of the column at that place, in seconds from the start of the mission;
 *   `waits`: the two forces wait for a flight, and `atS` is
 *   only the hour if it is on time: `afterS`, how long after it the first shots come, `overS`, its hour over the objective as it is now,
 *   `tanks`, who has some: they fire from afar, `later`, the flights that are enough from `fromS` on, `isFirst` when they come before it;
 *   `atOnce`: somebody chose that they fight from the start; `waves`: the flights that do not go over the objective
 *   together, the first ones first; `stops`: the column has reached the end of its way, at that hour, before the players can stop it: it
 *   is to be destroyed there, and nobody is told that it must not reach it; of a transport, `place` is where the men get off, `byS` the
 *   hour by which they have to, `lateS` that of the patrol that comes after it
 */
import { distance } from '../core/geo.js';
import { limitOf } from '../core/lift-hour.js';
import { loadTables } from '../core/tables.js';
import { meetsAtS } from '../core/triggers/hours.js';
import { notesOf } from '../core/triggers/notes.js';

const SAME_PLACE_M = 400;
const SAME_HOUR_S = 60;
const GENRES = ['strike', 'support', 'interdiction', 'airDefence', 'transport'];
/** Who holds the place where men get off stands that close to it. */
const HOLDS_WITHIN_M = 2000;

/** The hour of a column is an estimate: it is told to five minutes, unless everything is told as it is. */
const HOUR_STEP_S = 60,
  COLUMN_STEP_S = 300;

/**
 * An hour of the story as it is told, on the screen and in the briefing alike.
 * @param {{ genre: string }} story
 * @param {number} seconds  from the start of the mission, which starts at `startS`
 * @param {{ startS: number, intel: string }} mission
 * @returns {number}  from the start of the mission: it is the hour on the clock that is round
 */
export function toldHour({ genre }, seconds, { startS, intel }) {
  const step = genre === 'interdiction' && intel !== 'exact' ? COLUMN_STEP_S : HOUR_STEP_S;
  return Math.round((startS + seconds) / step) * step - startS;
}

const isPlace = (p) => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const isAt = (a, b) => isPlace(b) && distance(a, b) < SAME_PLACE_M;
/** Where a group is once its route is done. */
const lastOf = (group) => group.route.at(-1) ?? group;

/**
 * @param {import('../core/state.js').State} state
 * @param {import('../core/views.js').GroupView[]} all
 * @param {string} side  that of the players
 * @returns {Story | null}
 */
export function storyOf(state, all, side) {
  const { objective, generator } = state.meta,
    summary = generator?.summary;
  if (!GENRES.includes(summary?.genre) || !summary.success || !objective) return null;
  if (summary.success.groupId !== objective.group || summary.success.targetId !== objective.target) return null;
  const group = all.find((g) => g.id === objective.group) ?? null;
  const told = TOLD[summary.genre](summary, group, all, side, state);
  return told && { genre: summary.genre, ...NOTHING, ...told, ...hoursOf(summary, all, side),
    ...(summary.genre === 'strike' && !isSomethingThere(state, all, side) && { nobody: true }) };
}

/** Around the middle of a runway, past its ends: what is there stands on its airfield. */
const BESIDE_M = 1000;

/**
 * Is there something to destroy? A bridge or a building of the map, a group; of a runway, which DCS cannot count, what stands on its
 * airfield. The page and the briefing promise a success by this alone.
 */
function isSomethingThere({ meta }, all, side) {
  const { target } = meta.objective, aim = meta.targets.find(({ id }) => id === target);
  if (aim?.kind !== 'runway') return true;
  const reachM = (aim.lengthM ?? 0) / 2 + BESIDE_M;
  return all.some((g) => g.side !== side && g.side !== 'neutrals' && !g.dead
    && g.units.some((unit) => distance(unit, aim) <= reachM));
}

const NOTHING = { place: null, friends: null, stance: null, atS: null, isUrgent: false, end: null, signal: null, stops: false };

const TOLD = {
  strike: () => ({}),
  transport({ lift }, group, all, side, state) {
    // it is told from the side that the men are of
    if (!group || group.side !== side || !isPlace(lift?.drop) || !Number.isFinite(lift.byS)) return null;
    if (distance(group, lift.drop) > HOLDS_WITHIN_M) return null;
    const isComing = all.some((g) => g.meta?.slot === 'late' && !g.dead && g.route.length > 1);
    // somebody may have moved the drop-off since: what the first flight is told is where the men get off
    const { x, y } = notesOf(state).find(({ id, values }) => lift.sentences?.includes(id) && isPlace(values?.to))?.values.to ?? lift.drop;
    return { place: { x, y }, byS: limitOf(state, lift), lateS: isComing && Number.isFinite(lift.lateS) ? lift.lateS : null };
  },
  airDefence: () => ({}),
  support(summary, group, all, side, state) {
    const { contact, objective, start } = summary,
      friends = all.find((g) => g.id === summary.success.friendsId && g.side === side && !g.dead);
    if (!group || !friends || !isPlace(contact) || !isAt(lastOf(group), objective) || !isAt(lastOf(friends), contact)) return null;
    if (isPlace(start) && !isAt(contact.stance === 'advances' ? friends : group, start)) return null;
    return {
      place: { x: objective.x, y: objective.y },
      friends,
      stance: contact.stance === 'advances' ? 'advances' : 'holds',
      isUrgent: areWeaker(contact, friends, group),
      signal: signalOf(summary),
      ...hourOfContact(contact, { state, all, side, ours: friends, theirs: group }),
    };
  },
  interdiction({ meeting, end, start, success }, group) {
    if (!group || !isPlace(meeting) || !isAt(lastOf(group), end) || !isAt(group, start)) return null;
    if (!Number.isFinite(meeting.atS) || !Number.isFinite(end.atS)) return null;
    if (success?.code === 'DESTROY_OBJECTIVE') return { place: { x: end.x, y: end.y }, atS: end.atS, stops: true };
    return { place: { x: meeting.x, y: meeting.y }, atS: meeting.atS, end: { x: end.x, y: end.y, atS: end.atS } };
  },
};

/** Are ours the weaker ones, whom nobody finds again when he comes late? Once somebody touched either force, they have to be fewer too. */
function areWeaker({ ratio }, ours, theirs) {
  const isTouched = [ours, theirs].some(({ meta }) => meta?.touched);
  return !(ratio <= 1) && !(isTouched && ours.units.length >= theirs.units.length);
}

/**
 * When two forces fight: at the hour of the draw; or, when they wait for a flight, so long after this one, whose hour may have changed, or
 * after the others that are enough from their own hour on, when these come first. Without the sentence that holds them, they set off as the
 * mission starts. With another distance, nobody knows how long it takes.
 */
function hourOfContact({ atS, waits: noted, atOnce }, { state, all, side, ours, theirs }) {
  // two forces that fight from the start may be made to wait since, by a sentence written by hand
  const hour = Number.isFinite(atS) ? atS : null, pair = [ours.id, theirs.id], waits = noted ?? (atOnce && { drivesS: hour });
  if (!waits) return { atS: hour };
  const isOfBoth = ({ recipe, values }) => recipe === 'fightWaits' && pair.every((id) => [values?.groupId, values?.otherId].includes(id));
  const sentence = notesOf(state).find(isOfBoth);
  if (!sentence && atOnce) return { atS: hour, atOnce: true };
  if (!sentence) return { atS: Number.isFinite(waits.drivesS) ? Math.max(1, waits.drivesS) : null };
  const { flights, distanceM } = sentence.values, isOurs = (g) => g.side === side && !g.dead && !g.lateActivation;
  const awaited = all.filter((g) => isOurs(g) && (flights ? flights.includes(g.id) : isForIt(g)));
  const hours = awaited.map((g) => g.route.find(({ name }) => name === 'OBJ')?.etaS).filter((s) => s > 0);
  const overS = hours.length ? Math.min(...hours) : null;
  const afterS = Number.isFinite(waits.shotsAfterS) && distanceM === waits.distanceM ? waits.shotsAfterS : null;
  const isInRange = Boolean(waits.isInRange) && afterS !== null;
  const told = { sentenceId: sentence.id, afterS, overS, isInRange, tanks: tanksOf(ours, theirs) };
  const later = laterIn(sentence.values, { all, isOurs });
  if (overS === null || afterS === null) return { atS: null, waits: { ...told, ...(later && { later: { ...later, isFirst: false } }) } };
  const firstS = overS + afterS, othersS = later ? later.wakesS + (waits.drivesS ?? 0) : Infinity, isFirst = othersS < firstS - SAME_HOUR_S;
  return { atS: isFirst ? othersS : firstS, waits: { ...told, ...(later && { later: { ...later, isFirst } }) } };
}

/** Those who wake two forces from an hour on, that hour, and when they really do by their routes; null when nobody does. */
function laterIn({ others, othersAfterS, othersM, groupId }, { all, isOurs }) {
  const flights = others ? all.filter((g) => isOurs(g) && others.includes(g.id)) : [], middle = all.find(({ id }) => id === groupId);
  if (!flights.length || !middle) return null;
  const there = [{ x: middle.x, y: middle.y, etaS: 0 }], comesS = Math.min(...flights.map((g) => meetsAtS(g, there, othersM)));
  return { names: flights.map(({ name }) => name), fromS: othersAfterS, wakesS: Math.max(othersAfterS, comesS) };
}

/** Which of two forces has tanks: `ours`, `theirs`, `both`, or null. */
function tanksOf(ours, theirs) {
  const { types } = loadTables().vehicles, isTank = ({ type }) => types[type]?.family === 'tank';
  const [own, foe] = [ours, theirs].map(({ units }) => units.some(isTank));
  return own && foe ? 'both' : own ? 'ours' : foe ? 'theirs' : null;
}

/** Does this one go over the objective, whoever flies it? */
const isForIt = ({ category, route }) => ['plane', 'helicopter'].includes(category) && route.some(({ name }) => name === 'OBJ');

function signalOf({ signals }) {
  const signal = Array.isArray(signals) ? signals.find((one) => one?.menuText) : undefined;
  return typeof signal?.menuText === 'string' && ['green', 'red'].includes(signal.colour) ? signal : null;
}

/** The hours that the draw gave to the flights, when they still have them all. */
function hoursOf({ flights, startUpMin }, all, side) {
  const none = { waves: [], startUpMin: null },
    ours = all.filter((g) => g.side === side && g.players);
  if (!Array.isArray(flights) || !Number.isFinite(startUpMin) || !ours.length) return none;
  const hours = ours.map((g) => ({ id: g.id, atS: g.route.find((p) => p.name === 'OBJ')?.etaS })),
    given = flights.map((f) => f?.overS);
  if (!hours.every(({ atS }) => given.some((s) => Math.abs(s - atS) < SAME_HOUR_S))) return none;
  const firstS = Math.min(...hours.map(({ atS }) => atS)),
    afterOf = ({ atS }) => Math.round((atS - firstS) / 60) * 60,
    gaps = [...new Set(hours.map(afterOf))].toSorted((a, b) => a - b);
  const waves = gaps.map((afterS) => ({ ids: hours.filter((h) => afterOf(h) === afterS).map(({ id }) => id), afterS }));
  return { waves: waves.length > 1 ? waves : [], startUpMin };
}
