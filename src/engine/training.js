/**
 * A training: the same flights, the same day, the same weather, and another enemy, so that a squadron can rehearse without knowing the
 * answer. Nothing of the real mission is in it: `carry.js` takes what stays, the generator draws the rest again.
 */

import { distance } from '../core/geo.js';
import { lifeOf } from '../core/life.js';
import { runOperation } from '../core/ops/registry.js';
import { withMeta } from '../core/state.js';
import { briefing, clock, groups } from '../core/views.js';
import { carried, pick as fieldsOf, placesIn } from './carry.js';
import { draw } from './draw.js';
import { GENRES } from './genres.js';
import { travel } from './geometry.js';
import { depthsLike, isBetween, lineOf } from './line.js';
import { between, pick, seedFrom } from './random.js';
import { isKnown } from './search.js';
import { LEVELS } from './templates.js';

const TITLES = { fr: 'Entraînement', en: 'Training' };
/** Where the training is, around the real objective or at one like it: this far at least and at most; `goodM`: no need to look on. */
const AROUND = {
  // each try may look a little further
  same: { askedM: [600, 2000], widerByM: 500, leastM: 300, goodM: 10000, mostM: Infinity },
  twin: { askedM: [12000, 32000], widerByM: 0, leastM: 5000, goodM: 40000, mostM: 40000 },
};
const TRIES = 16;
/** Between the sea and the mountains, few of the places around have room for anything: as long as nothing was found, it goes on so far. */
const TRIES_WITHOUT_ANY = 64;
/** After so many, a twin may be of another kind: there is no second runway around every runway. */
const SAME_KIND_TRIES = 8;
/** After so many around the same place, the runway or the bridge that is there is the one; before, any other that is as near is tried. */
const OTHER_TARGET_TRIES = 4;
const OTHERS_WITHIN_M = [AROUND.same.leastM, AROUND.same.goodM];
const BESIDE_IT = { askedM: [300, 900], widerByM: 0 };
/** Where a front line parts the two sides, few places are as far behind it as they have to be. */
const PLACES_TO_TRY = 1500;
/** After so many, what is on the same side of the line will do, however far from it. */
const OTHER_DEPTH_TRIES = 12;
/** Elsewhere, a runway is only the objective when so many others are as near to it as the real one may be: one alone would be it. */
const OTHER_RUNWAYS = 2;
/** What is this close to an objective belongs to it: the road that passes it is the same for every draw. */
const AT_IT_M = 1000;
/** The guns, the stores and the parked aircraft of an airfield stand where its runway puts them, whatever the draw. */
const ON_AIRFIELD_M = 3000;
/** A draw that says one of these is only kept when no other try does better, unless the mission said it already. */
const NOT_GOOD = new Set(['TOO_FAR_FOR_SESSION', 'TOO_SHORT_TOGETHER', 'NO_STAND', 'BASE_UNDER_THREAT', 'FARP_POSSIBLE']);
/** The sites of a training are numbered from here: none has the name of one of the mission. */
const NUMBERS_FROM = [51, 1, 101];
/** What the notes of a training keep of its order: who plays, and what the checks count with. No draw can be made from it again. */
const OF_THE_ORDER = ['genre', 'period', 'side', 'lang', 'sessionMin', 'difficulty', 'seed', 'forces',
  'fight'];
/** What the draw says to the user at its screen, and that is no use to whoever flies it. */
const FOR_THE_SCREEN = new Set(['FAR_FROM_ASKED', 'FARP_POSSIBLE']);

/**
 * @typedef {{ group?: string, target?: object }} Aim what somebody made the objective himself: the name of a group, or a target
 * @typedef {object} Stays what is in the training as it was in the mission, where it was: `groups`, their names; `aiming`, those of them
 *   that went for a group of the draw; `numbered`, those that keep a number, since a trigger or a script says it; `targets`; how many
 *   `zones`, `triggers` of the file and `files`, the pictures and sounds of these; `scripts`, their names; `aim`; `radios`, the names of
 *   the flights whose frequency somebody chose
 * @typedef {object} Left what is not: `aim`; how many `sentences`, `triggers` that named something of the draw, `goals`, `drawings`,
 *   `files` (pictures, pages for the knee), `radios` that may tell the seed of an older draw, groups of the draw that somebody had
 *   `touched`; `scripts`, the names of those that spoke of it
 *
 * @param {import('../core/state.js').State} state the mission, which does not change
 * @param {{ terrain: object, tables: object, random: () => number, around?: 'same'|'twin', easier?: boolean, lang?: string }} wanted
 *   random: a chance that nobody can play again, never one of our streams: the seed that they come from is in the training, and this one
 *   chooses how far the training is from the real objective; lang: that of what the draw writes, without it the one of the last draw
 * @returns {{ state: object, refused: object[], stays: Stays, left: Left, draw: object }|{ problem: { code: string, params?: object } }}
 *   draw: `{ before, after, order, result }`, the draw that made it, for whoever judges it; NOT_DRAWN: the generator has made nothing of
 *   this mission; otherwise the reason why no training could be drawn
 */
export function trainingFrom(state, { terrain, tables, random, around = 'twin', easier = false, lang }) {
  const { generator } = state.meta;
  if (!generator?.order || !generator.summary?.objective) return { problem: { code: 'NOT_DRAWN' } };
  if (!terrain) return { problem: { code: 'NO_TERRAIN' } };
  const taken = carried(state, { terrain, tables, around });
  const order = orderOf(state, taken, { easier, lang });
  const front = frontOf(state, order, { terrain, tables });
  let [best, problem] = [null, null];
  for (let i = 0; i < (best ? TRIES : TRIES_WITHOUT_ANY) && !best?.isGood; i++) {
    const tried = tryOnce(state, { ...taken, order, front }, { terrain, tables, random, around, nth: i });
    if (tried.problem) problem ??= tried.problem;
    else if (!best || tried.isGood) best = tried;
  }
  if (!best) return { problem: problem ?? { code: 'NO_PLACE' } };
  return { state: best.state, refused: best.refused, stays: taken.stays, left: taken.left, draw: best.draw };
}

/**
 * What a training of this mission would keep and leave, before anything is drawn.
 * @returns {{ stays: Stays, left: Left, flights: number[] }} flights: the numbers that they have in the mission
 */
export function trainingKeeps(state, { terrain, tables, around }) {
  const { stays, left, flights } = carried(state, { terrain, tables, around });
  return { stays, left, flights: flights.map(({ wasId }) => wasId) };
}

/** One draw. It is no training when a flight stayed where it was, or when the objective is not where it was asked. */
function tryOnce(state, { state: empty, flights, restore, isKnown, order, front, stays, aimId }, { terrain, tables, random, around, nth }) {
  const { objective: real, name } = placeOf(state);
  const seed = seedFrom(random);
  const given = givenObjective(stays, aimId);
  const behindM = front && (nth < OTHER_DEPTH_TRIES ? front.behindM : front.sameSideM);
  const isThere = (p) => !front || isBetween(behindM, front.depthM(p));
  const others = given || around !== 'same' || nth === 0 || nth >= OTHER_TARGET_TRIES ? []
    : othersLike(terrain, state.meta.generator.summary).filter((p) => isThere(p) && isBetween(OTHERS_WITHIN_M, distance(p, real)));
  const near = given ? null : others.length ? nearby(random, { terrain, isThere }, pick(random, others), BESIDE_IT, nth)
    : nearby(random, { terrain, isThere }, real, AROUND[around], nth);
  if (!given && !near) return { problem: { code: 'NO_PLACE' } };
  const { kind } = order.objective, isLoose = around === 'twin' && nth >= SAME_KIND_TRIES, { kinds } = GENRES[order.genre];
  const objective = given || { ...order.objective, near, ...(front && { behindM }), ...(isLoose && { kind: pick(random, kinds) }) };
  const life = lifeOf(state)?.asked, asked = { ...order, seed, objective, ...(life && { life }) };
  const result = draw(asked, { terrain, state: empty, tables, namesFrom: numbersFrom(state) });
  if (!result.summary) return { problem: result.refused[0] };
  const routed = new Set(result.summary.routes?.map((r) => r.groupId));
  if (!flights.every(({ groupId }) => routed.has(groupId))) return { problem: result.refused.find((r) => r.role === 'flight') };
  const metres = distance(result.summary.objective, real);
  const isSame = metres < AROUND[around].leastM;
  // around the same objective, a bridge or a runway may be the only one: another is taken when there is one
  const isOnMap = around === 'same' && result.summary.success.targetId !== undefined;
  if (!given && ((isSame && !isOnMap) || metres > AROUND[around].mostM)) return { problem: { code: 'NO_PLACE' } };

  if (around === 'twin' && result.summary.kind === 'runway' && runwaysAround(terrain, result.summary.objective) < OTHER_RUNWAYS) {
    return { problem: { code: 'NO_PLACE' } };
  }
  const words = result.name[order.lang];
  if (name.includes(words)) return { problem: { code: 'NO_PLACE' } };

  const title = `${TITLES[order.lang]} – ${words}`;
  const operations = [...result.operations, { op: 'set_briefing', input: { title } }];
  const { state: drawn } = runOperation({ state: empty, terrain, tables }, 'apply_batch', { label: 'training', operations });
  const isOther = isLoose && kind !== 'any' && result.summary.kind !== kind;
  // two columns on one road may stop at the same place: of the real one, not even that. What is on an objective that is the same is alike
  const aroundM = isSame && isOnMap ? ON_AIRFIELD_M : given ? AT_IT_M : 0;
  const isTold = (place) => isKnown(place) && distance(place, real) >= aroundM;
  if (placesIn(drawn).some(isTold)) return { problem: { code: 'NO_PLACE' } };
  const said = result.refused.filter(({ code }) => !FOR_THE_SCREEN.has(code));
  // told to whoever makes the training, and not written in it: it says what the real objective is not
  const refused = [...(isOther ? [{ role: 'objective', code: 'OTHER_KIND' }] : []), ...said];
  const isElsewhere = given || !isSame || nth >= OTHER_TARGET_TRIES;
  const wasSaid = new Set(state.meta.generator.refused?.map(({ code }) => code));
  const isGood = isElsewhere && metres <= AROUND[around].goodM && !refused.some(({ code }) => NOT_GOOD.has(code) && !wasSaid.has(code));
  return { state: noted(restore(drawn), { refused: said }), refused, isGood, draw: { before: empty, after: drawn, order: asked, result } };
}

const placeOf = (state) => ({ objective: state.meta.generator.summary.objective, name: briefing(state).title });

/** What the user made the objective himself, when it is still there: it is still the objective. */
function givenObjective({ aim }, aimId) {
  if (!aim) return null;
  return { kind: 'any', ...(aim.target ? { targetId: aim.target.id } : { groupId: aimId }) };
}

/** Where a line parts the two sides, the side of it that the training is on, and how far from it: as the real one. */
function frontOf(state, { genre, side }, { terrain, tables }) {
  const line = lineOf(tables.theatres.theatres[state.theatre], terrain), enemy = side === 'blue' ? 'red' : 'blue';
  return line && { ...depthsLike(genre, line.depthM(placeOf(state).objective, enemy)), depthM: (p) => line.depthM(p, enemy) };
}

/**
 * A place on the ground at that distance from the real one, any way round, and on the same side of a front line; null when the sea, the
 * edge of the map or its bare ground is everywhere.
 */
function nearby(random, { terrain, isThere }, { x, y }, { askedM: [least, most], widerByM }, nth) {
  for (let i = 0; i < PLACES_TO_TRY; i++) {
    const place = travel({ x, y }, random() * 360, between(random, least, most + nth * widerByM));
    const isLand = !['water', 'outside'].includes(terrain.ground(place));
    if (isThere(place) && isLand && isKnown({ terrain }, place)) return { x: Math.round(place.x), y: Math.round(place.y) };
  }
  return null;
}

/** What the map has of the same sort, when it is the map that the players struck: its bridges, or its runways. */
const othersLike = ({ bridges, airfields }, { kind }) => (
  { bridge: bridges, runway: airfields.flatMap(({ runways }) => runways.slice(0, 1)) }[kind] ?? []);

/** What was asked for the mission, for the flights that are there and at the hour that it has now, and nothing of where. */
function orderOf(state, { flights }, { easier, lang }) {
  const { order, summary } = state.meta.generator;
  const { startS } = clock(state);
  const { genre, period, date, side, sessionMin, difficulty, objective = {}, players = {}, extras, forces, fight } = order;
  const { kinds } = GENRES[genre];
  const kind = [objective.kind, summary.kind].find((one) => kinds.includes(one)) ?? 'any';
  const level = easier ? LEVELS[Math.max(0, LEVELS.indexOf(difficulty) - 1)] : difficulty;
  const isTeam = Boolean(summary.package), placeOf = (id) => flights.findIndex(({ wasId }) => wasId === id);
  return {
    genre, lang: lang ?? order.lang ?? 'fr', period, date, startS, side, sessionMin, difficulty: level, extras: extras ?? { patrols: true },
    ...(forces && { forces }), ...(fight && { fight }),
    objective: { kind, ...(objective.sam && { sam: objective.sam }) },
    players: {
      flights: flights.map(({ groupId, role, crew, airfieldId, isFromPad, isRetuned, isChosen, servesId }) => ({
        groupId, ...(isTeam && role && { role }), ...(crew === 'ai' && { crew }), ...(airfieldId && !isFromPad && { airfieldId }),
        ...(isRetuned && { isRetuned, isChosen }), ...(isTeam && placeOf(servesId) >= 0 && { for: placeOf(servesId) }) })),
      ...(players.expected && { expected: players.expected }), ...(players.kind && { kind: players.kind }),
      ...(flights.some((f) => f.isFromPad) && { farp: true }), ...(!isTeam && { together: false }),
      ...(summary.package?.commonMhz && !flights.some((f) => f.isRetuned) && { commonMhz: summary.package.commonMhz }),
    },
  };
}

/** How many other airfields have a runway as far from this one as a real objective may be. */
const runwaysAround = ({ airfields }, place) => airfields.filter(({ runways, ...airfield }) => {
  const metres = distance(airfield, place);
  return runways.length > 0 && metres >= AROUND.twin.leastM && metres <= AROUND.twin.mostM;
}).length;

/** The numbers that no site of the mission has. */
function numbersFrom(state) {
  const used = groups(state).flatMap((g) => /^[A-Z]+-(\d+)(?=-|$)/.exec(g.name)?.[1] ?? []).map(Number);
  return NUMBERS_FROM.find((from) => !used.some((n) => n >= from && n < from + 50)) ?? Math.max(...used) + 1;
}

/**
 * The notes of the draw, with what the page and the checks read of them. The rest would help to play the real one again: what was asked,
 * the form, how many times it was tried.
 */
function noted(state, { refused }) {
  const { generator } = state.meta, { order, summary } = generator, { commonMhz } = summary.package ?? {};
  // no seed is in any of them: the training of a training leaves them as they are
  const tuned = { ...(commonMhz && { commonMhz }), flights: groups(state).filter(({ meta }) => meta?.role === 'flight')
    .map(({ id, frequencyMhz }) => ({ groupId: id, mhz: frequencyMhz })) };
  return withMeta(state, { generator: {
    ...generator, refused, tries: {}, summary: { ...summary, tuned, training: true }, order: fieldsOf(order, OF_THE_ORDER) } });
}
