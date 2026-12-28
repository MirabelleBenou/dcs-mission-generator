/**
 * A training: the same flights, the same day, the same weather, and another enemy, so that a squadron can rehearse without knowing the
 * answer. Nothing of the real mission is in it: `carry.js` takes what stays, the generator draws the rest again.
 */

import { distance } from '../core/geo.js';
import { runOperation } from '../core/ops/registry.js';
import { withMeta } from '../core/state.js';
import { briefing, groups } from '../core/views.js';
import { carried, pick } from './carry.js';
import { draw } from './draw.js';
import { GENRES } from './genres.js';
import { travel } from './geometry.js';
import { between, createRandom } from './random.js';
import { LEVELS } from './templates.js';

const TITLES = { fr: 'Entraînement', en: 'Training' };
/** Where the training is: near the objective of the mission, or at one like it, this far at least and at most. */
const AROUND = { same: { askedM: [600, 2000], leastM: 300, mostM: Infinity }, twin: { askedM: [12000, 32000], leastM: 5000, mostM: 40000 } };
const TRIES = 16;
/** A draw that says one of these is only kept when no other try does better. */
const NOT_GOOD = new Set(['TOO_FAR_FOR_SESSION', 'TOO_SHORT_TOGETHER', 'NO_STAND', 'BASE_UNDER_THREAT', 'FARP_POSSIBLE']);
/** The sites of a training are numbered from here: none has the name of one of the mission. */
const NUMBERS_FROM = [51, 1, 101];
/** What the form keeps: what was asked, and not where, nor what it gave. */
const OF_THE_FORM = ['genre', 'period', 'sessionMin', 'side', 'withFlights', 'flights', 'expected', 'kind', 'objective', 'mediumRange',
  'fighters', 'patrols', 'friendly', 'farp'];

/**
 * @typedef {object} Stays what is in the training as it was in the mission, where it was: `groups`, their names; how many `zones` and
 *   `triggers` of the file; `scripts`, their names
 * @typedef {object} Left what is not: how many `sentences`, `triggers` that named something of the draw, `drawings`, `files` (pictures,
 *   pages for the knee), groups of the draw that somebody had `touched`; `scripts`, the names of those that named something of the draw
 *
 * @param {import('../core/state.js').State} state the mission, which does not change
 * @param {{ terrain: object, tables: object, seed: string, around?: 'same'|'twin', easier?: boolean }} wanted
 * @returns {{ state: object, refused: object[], stays: Stays, left: Left }|{ problem: { code: string, params?: object } }} NOT_DRAWN: the
 *   generator has made nothing of this mission; otherwise the reason why no training could be drawn
 */
export function trainingFrom(state, { terrain, tables, seed, around = 'twin', easier = false }) {
  const { generator } = state.meta;
  if (!generator?.order || !generator.summary?.objective) return { problem: { code: 'NOT_DRAWN' } };
  const taken = carried(state, { terrain, tables });
  const order = orderOf(state, taken, { easier });
  let [best, problem] = [null, null];
  for (let i = 0; i < TRIES && !best?.isGood; i++) {
    const tried = tryOnce(state, { ...taken, order }, { terrain, tables, seed: i ? `${seed}-${i + 1}` : seed, around });
    if (tried.problem) problem ??= tried.problem;
    else if (!best || tried.isGood) best = tried;
  }
  if (!best) return { problem: problem ?? { code: 'NO_PLACE' } };
  return { state: best.state, refused: best.refused, stays: taken.stays, left: taken.left };
}

/** One draw. It is no training when a flight stayed where it was, or when the objective is not where it was asked. */
function tryOnce(state, { state: empty, flights, restore, order }, { terrain, tables, seed, around }) {
  const { objective: real, name } = placeOf(state);
  const random = createRandom(seed, 'training');
  const given = around === 'same' && givenObjective(state, empty);
  const near = given ? null : nearby(random, terrain, real, AROUND[around]);
  if (!given && !near) return { problem: { code: 'NO_PLACE' } };
  const asked = { ...order, seed, objective: given || { ...order.objective, near }, ...(order.form && { form: { ...order.form, seed } }) };
  const result = draw(asked, { terrain, state: empty, tables, namesFrom: numbersFrom(state) });
  if (!result.summary) return { problem: result.refused[0] };
  const routed = new Set(result.summary.routes?.map((r) => r.groupId));
  if (!flights.every(({ groupId }) => routed.has(groupId))) return { problem: result.refused.find((r) => r.role === 'flight') };
  const metres = distance(result.summary.objective, real);
  if (!given && (metres < AROUND[around].leastM || metres > AROUND[around].mostM)) return { problem: { code: 'NO_PLACE' } };

  const title = titled(result.name, order.lang, { seed, unlike: name });
  const operations = [...result.operations, { op: 'set_briefing', input: { title } }];
  const { state: drawn } = runOperation({ state: empty, terrain, tables }, 'apply_batch', { label: 'training', operations });
  const refused = result.refused.filter(({ code }) => code !== 'FAR_FROM_ASKED');
  return { state: noted(restore(drawn), { refused }), refused, isGood: !refused.some(({ code }) => NOT_GOOD.has(code)) };
}

const placeOf = (state) => ({ objective: state.meta.generator.summary.objective, name: briefing(state).title });

/** What the user made the objective himself is still there, and is still it. */
function givenObjective(state, empty) {
  const { objective, targets } = state.meta;
  if (objective?.group !== undefined && groups(empty).some((g) => g.id === objective.group)) return { kind: 'any', groupId: objective.group };
  const target = targets.find((t) => t.id === objective?.target);
  return target && target.source !== 'generated' ? { kind: 'any', targetId: target.id } : null;
}

function nearby(random, terrain, { x, y }, { askedM }) {
  for (let i = 0; i < 60; i++) {
    const place = travel({ x, y }, random() * 360, between(random, ...askedM));
    if (['free', 'forest', 'town'].includes(terrain.ground(place)) || askedM[1] < 5000) return { x: Math.round(place.x), y: Math.round(place.y) };
  }
  return null;
}

/** What was asked for the mission, for the flights that are there, and nothing of where. */
function orderOf(state, { flights }, { easier }) {
  const { order, summary } = state.meta.generator;
  const { genre, lang = 'fr', period, date, startS, side, sessionMin, difficulty, objective = {}, players = {}, extras, form } = order;
  const { kinds } = GENRES[genre];
  const kind = [objective.kind, summary.kind].find((one) => kinds.includes(one)) ?? 'any';
  const level = easier ? LEVELS[Math.max(0, LEVELS.indexOf(difficulty) - 1)] : difficulty;
  const isTeam = Boolean(summary.package);
  return {
    genre, lang, period, date, startS, side, sessionMin, difficulty: level, extras: { ...extras },
    objective: { kind, ...(objective.sam && { sam: objective.sam }) },
    players: {
      flights: flights.map(({ groupId, role, crew, airfieldId, isFromPad }) => ({
        groupId, ...(isTeam && role && { role }), ...(crew === 'ai' && { crew }), ...(airfieldId && !isFromPad && { airfieldId }) })),
      ...(players.expected && { expected: players.expected }), ...(players.kind && { kind: players.kind }),
      ...(flights.some((f) => f.isFromPad) && { farp: true }), ...(!isTeam && { together: false }),
      ...(summary.package?.commonMhz && { commonMhz: summary.package.commonMhz }),
    },
    // whoever opens the training can draw another one like it
    ...(form && { form: { ...pick(form, OF_THE_FORM), near: null, difficulty: level } }),
  };
}

/** Two words of its own, whatever those of the mission. */
function titled(name, lang, { seed, unlike }) {
  const words = name?.[lang] ?? seed;
  return `${TITLES[lang]} – ${unlike.includes(words) ? seed : words}`;
}

/** The numbers that no site of the mission has. */
function numbersFrom(state) {
  const used = groups(state).flatMap((g) => /^[A-Z]+-(\d+)(?=-|$)/.exec(g.name)?.[1] ?? []).map(Number);
  return NUMBERS_FROM.find((from) => !used.some((n) => n >= from && n < from + 50)) ?? Math.max(...used) + 1;
}

/** The notes of the draw, without the place that was asked: it was counted from the real objective. */
function noted(state, { refused }) {
  const { generator } = state.meta, { order, summary } = generator;
  const { near: _, ...objective } = order.objective;
  return withMeta(state, { generator: { ...generator, refused, summary: { ...summary, training: true }, order: { ...order, objective } } });
}
