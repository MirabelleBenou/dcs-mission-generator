/**
 * The hour by which men have to be on the ground, and when they are there: as far as the routes say, what a sentence counts comes down at
 * these hours, and the time limit goes with H when somebody moves it.
 */
import { AT_STOP_M, carriages, crewsOf } from './carriage.js';
import { findGroup, saveGroup } from './edit.js';
import { distance } from './geo.js';
import { assign, get, relist, setIn } from './lua.js';
import { pointsOf } from './route.js';
import { withMeta } from './state.js';
import { stopOfAi } from './transport.js';
import { sentencesOf, writeSentence } from './triggers/ours.js';
import { fromZoneOfValues } from './triggers/recipes.js';
import { clock, groupById } from './views.js';

/** The hour at which a route comes to a place, by the closest of its points, or null. */
export function hourAt(route, place) {
  const near = route.slice(1).filter((point) => distance(point, place) < AT_STOP_M);
  return near.toSorted((a, b) => distance(a, place) - distance(b, place))[0]?.etaS || null;
}

/** When each group of « Carry troops » is on the ground: the aircraft that have a crew go together, as many times as it takes. */
function carriedAt(state, { values, made }) {
  const { flightId, troops, to, leaveS } = values,
    flight = groupById(state, flightId);
  if (!flight) return [];
  const [pickS, dropS] = [fromZoneOfValues(state, values, made), to].map((place) => hourAt(flight.route, place));
  if (pickS === null || dropS === null) return [];
  const crews = crewsOf(state, flight, troops.length);
  return troops.map((_, i) => dropS + Math.floor(i / crews) * 2 * Math.max(0, dropS - pickS) + leaveS);
}

/** The same for those whom the AI puts down: a flight puts all of its men down in one stop. */
function arrivesAt(state, tables, { values: { troops } }) {
  return carriages(state, tables)
    .filter(({ how, hours }) => how === 'ai' && hours?.toS)
    .flatMap(({ troops: its, hours }) => {
      const men = its.reduce((sum, id) => sum + groupById(state, id).units.length, 0);
      return its.filter((id) => troops.includes(id)).map(() => hours.toS + stopOfAi('dropOff', men).groundS);
    });
}

/**
 * When enough of the groups that a sentence counts are on the ground, in seconds from the start, or null when the routes do not say it.
 * @param {object} state @param {object} tables @param {import('./triggers/sentences.js').Sentence} sentence
 */
export function enoughDownAtS(state, tables, sentence) {
  const { id, recipe, values } = sentence,
    hours =
      recipe === 'troopsCarried' ? carriedAt(state, sentence)
      : recipe === 'troopsArrived' ? arrivesAt(state, tables, sentence)
      : recipe === 'troopsTogether' ? membersOf(state, tables, id).flatMap((one) => carriedAt(state, one))
      : [],
    enough = values.enough ?? values.troops?.length;
  return hours.length >= enough ? hours.toSorted((a, b) => a - b)[enough - 1] : null;
}

/** The transports whose groups a sentence counts together. */
export const membersOf = (state, tables, id) => sentencesOf(state, tables).filter(({ values }) => values.countedIn === id);

/** A group of the draw that sets off so much later, or sooner. */
function setOffLater(state, id, byS) {
  const placement = findGroup(state, id),
    points = pointsOf(placement.table).map((point) => assign(point, { ETA: Math.max(0, (get(point, 'ETA') ?? 0) + byS) })),
    ways = ['route', 'points'],
    table = setIn(placement.table, ways, relist(get(placement.table, ...ways), points));
  return saveGroup(state, placement, assign(table, { start_time: get(points[0], 'ETA') }));
}

/**
 * The state where the time limit of a drawn transport has moved as H did, with the patrol that comes after it, and what is told of both. An
 * hour that somebody chose, in a sentence, and a patrol that somebody touched or holds stay his.
 * @returns {{ state: object, changed: { kind: string, id: number }[] }}
 */
export function moveLimit(ctx, before, byS) {
  const { generator } = before.meta,
    { lift } = generator?.summary ?? {},
    { byS: limitS, sentences = [], lateS } = lift ?? {};
  if (!byS || !Number.isFinite(limitS) || !Array.isArray(sentences)) return { state: before, changed: [] };
  const nextS = Math.max(60, limitS + byS),
    changed = [];
  let state = before;
  for (const id of sentences) {
    const sentence = sentencesOf(state, ctx.tables).find((one) => one.id === id);
    if (sentence?.values.beforeS !== limitS) continue;
    const next = { ...sentence, values: { ...sentence.values, beforeS: nextS } };
    ({ state } = writeSentence({ ...ctx, state }, state, next, sentence));
    changed.push({ kind: 'sentence', id });
  }
  const patrol = [generator.slots?.late ?? []].flat().map((id) => groupById(state, id)).filter(Boolean),
    isOurs = ({ meta, lateActivation }) => !meta?.touched && !meta?.locked && !lateActivation;
  for (const { id } of patrol.filter(isOurs)) {
    state = setOffLater(state, id, byS);
    changed.push({ kind: 'group', id });
  }
  const told = { ...lift, byS: nextS, ...(Number.isFinite(lateS) && { lateS: lateS + byS }) },
    { summary } = state.meta.generator,
    moved = (one) => ({ ...one, params: { ...one.params, atS: one.params.atS + byS } }),
    later = (why) => why?.map((one) => (HOURS_TOLD.includes(one.code) ? moved(one) : one)),
    groups = Object.fromEntries(Object.entries(state.meta.groups ?? {}).map(([id, note]) => (
      [id, note?.why?.some(({ code }) => HOURS_TOLD.includes(code)) ? { ...note, why: later(note.why) } : note])));
  const objective = summary.objective?.why ? { objective: { ...summary.objective, why: later(summary.objective.why) } } : {};
  const next = { ...state.meta.generator, summary: { ...summary, byS: nextS, lift: told, ...objective } };
  return { state: withMeta(state, { groups, generator: next }), changed };
}
/** The reasons of the draw that say an hour of the men: by when they have to be there, and when the patrol is. */
const HOURS_TOLD = ['MEN_IN_TIME', 'COMES_TOO_LATE'];

/** The hour of the day of a second of the mission. */
export const atClock = (state, seconds) => clock(state).startS + seconds;
