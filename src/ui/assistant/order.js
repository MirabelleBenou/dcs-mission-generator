/**
 * The generator in the hands of the assistant: a whole mission is asked for by an order, as with « Generate… », and what nobody said is
 * left to the draw. The order is that of the form, so the next draw starts from it, whoever asks for it. No DOM.
 */
import { SUPPORTS } from '../panels/cards.js';
import { castOfSort } from '../panels/cast.js';
import { batchOf } from '../panels/batch.js';
import { freshOrder, lastForm, orderFor, periodOfDate, settingOf } from '../panels/asked.js';
import { withUsual } from '../panels/usual.js';
import { hasGround } from '../../core/ground.js';
import { FLIGHT_ROLES } from '../../core/roles.js';
import { Refusal } from '../../core/refusal.js';
import { briefing, clock } from '../../core/views.js';
import { fields } from '../../core/ops/define.js';
import { GENRES } from '../../engine/genres.js';
import { SESSION_MIN } from '../../engine/order.js';
import { rank } from '../search.js';
import { readName } from '../names.js';
import { attempt, draftOn, withBatch } from './draft.js';
import { PLACE_HELP, pointOf } from './places.js';

export const ORDER_HELP = `Draws a whole mission with the generator of the page: an objective with its defences, the flights with \
their bases, their routes, their hours and their weapons, the sides of the airfields. This is the way to answer whoever asks for a \
mission. What you leave out is that of the last draw, or the usual; to change a mission that was drawn, give only what changes. A new \
draw takes the place of the last one; what the user put, opened or touched stays.
- genre: strike (destroy something), support (help our troops in a fight), interdiction (stop a column on its way), airDefence \
(silence a site of missiles or a radar).
- side: that of the players. The enemy is the other one.
- period, date, start: the year chooses the equipment of both sides; start is "HH:MM", in the time of the map. For a night mission \
give start.
- session_min: from the start of the engines to the landing, 45 to 360.
- difficulty: easy for a light defence, normal, hard.
- objective.kind: for a strike, depot, commandPost, artillery, farp, samSite, earlyWarning, factory, powerPlant, fuelDepot, \
radioRelay, building, bridge, runway; for support, armour, mechanised; for interdiction, convoy, mechanised, armour; for airDefence, \
samSite, earlyWarning; or any. objective.near: where, ${PLACE_HELP}; null forgets the last one. medium_range: true, with samSite, for \
a battery such as the SA-6. group_id or target_id: something of the mission that is to be attacked.
- flights: 1 to 4 aircraft each. aircraft: a type ("F-16C_50"), a name ("F-16"), "helicopter", "plane"; left out, the draw chooses. \
crew: players (the usual) or ai. role: strike, support, sead, cap, escort. from: an airfield. ship: a flotilla that is put at sea, for \
who starts from a deck. serves: the place in this list, from 0, of the flight that it covers (role cap, sead or escort, flown by the \
AI). An empty list: no flight, then give expected_players.
- patrols (on the roads), fighters (of the enemy), friendly (troops of ours), awacs, tanker (of ours), forward_pad (a pad near the \
front for helicopters): true or false.
- same_dice: true keeps the numbers of the last draw, so that what you do not change stays as alike as it can, for instance with \
another difficulty.`;

const SORTS = ['helicopter', 'plane'];
const KINDS = [...new Set(Object.values(GENRES).flatMap(({ kinds }) => kinds))];
export const SAID_PLACE = fields({ place: { type: 'string', minLength: 1 }, 'towards?': { type: ['string', 'number'] },
  'km?': { type: 'number', minimum: 0, maximum: 1000 } });
const YES_NO = { type: 'boolean' };

/** What the order may say, in the words of `draw_mission`. */
export const orderSchema = ({ flotillas }) => fields({
  'genre?': { enum: Object.keys(GENRES) },
  'side?': { enum: ['blue', 'red'] },
  'period?': { enum: ['coldWar', 'modern'] },
  'date?': { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  'start?': { type: 'string', pattern: '^([01]?\\d|2[0-3]):[0-5]\\d$' },
  'session_min?': { type: 'integer', minimum: SESSION_MIN.least, maximum: SESSION_MIN.most },
  'difficulty?': { enum: ['easy', 'normal', 'hard'] },
  'objective?': fields({ 'kind?': { enum: ['any', ...KINDS] }, 'near?': { ...SAID_PLACE, type: ['object', 'null'] },
    'medium_range?': YES_NO, 'group_id?': { type: 'integer' }, 'target_id?': { type: 'integer' } }),
  'flights?': { type: 'array', maxItems: 12, items: fields({
    'aircraft?': { type: 'string', minLength: 1 },
    'count?': { type: 'integer', minimum: 1, maximum: 4 },
    'crew?': { enum: ['players', 'ai'] },
    'role?': { enum: FLIGHT_ROLES },
    'from?': { type: 'string', minLength: 1 },
    'ship?': { enum: flotillas.templates.map(({ id }) => id) },
    'serves?': { type: 'integer', minimum: 0 },
  }) },
  'expected_players?': { type: 'integer', minimum: 1, maximum: 100 },
  'patrols?': YES_NO,
  'fighters?': YES_NO,
  'friendly?': YES_NO,
  'awacs?': YES_NO,
  'tanker?': YES_NO,
  'forward_pad?': YES_NO,
  'same_dice?': YES_NO,
});

const PLAIN = { genre: 'genre', side: 'side', session_min: 'sessionMin', difficulty: 'difficulty', expected_players: 'expected',
  patrols: 'patrols', fighters: 'fighters', friendly: 'friendly', awacs: 'awacs', tanker: 'tanker', forward_pad: 'farp' };

const secondsOf = (text) => text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 60;

/**
 * @typedef {Object} Env   what the assistant works with, whatever draws the page
 * @property {object | null} terrain @property {object} tables @property {'fr' | 'en'} language
 * @property {(period: string, date: string | null) => object} freshState  an empty mission of the map that is shown
 * @property {() => string} newSeed
 */

/**
 * Draws on the draft. What the order does not say is that of the last draw, when there is one; else the usual.
 * @param {import('./draft.js').Draft} draft @param {object} asked  checked against `orderSchema` @param {Env} env
 * @returns {{ ok: true, draft: import('./draft.js').Draft } | { ok: false, error: object } | { ok: false, refused: object[] }}
 */
export const drawOn = (draft, asked, env) => attempt(() => drawn(started(draft, asked, env), asked, env));

/** The mission that the order is drawn on: an empty one is of the year that is asked for; the day and the hour are set before the draw. */
function started(draft, { period, date, start }, env) {
  const isBlank = draft.isFresh && !draft.steps.length, wanted = date ? periodOfDate(date) : period;
  const from = isBlank && wanted ? draftOn(env.freshState(wanted, date ?? null), true) : draft;
  const input = { ...(date && { date }), ...(start && { startS: secondsOf(start) }) };
  if (!Object.keys(input).length) return from;
  const done = withBatch(from, env, [{ op: 'set_date_time', input }]);
  if (!done.ok) throw new Refusal(done.error.code, done.error.params);
  return done.draft;
}

function drawn(draft, asked, env) {
  const { terrain, tables } = env;
  if (!hasGround(terrain)) throw new Refusal(terrain ? 'MAP_WITHOUT_GROUND' : 'TERRAIN_NOT_THERE');
  const ready = aimed(draft, asked, env), { state } = ready, form = formOf(state, asked, env);
  const wrong = problemOf(form);
  if (wrong) throw wrong;
  const { drawn: said, operations } = batchOf(form, state, { terrain, tables, isNamed: Boolean(briefing(state).title.trim()) });
  if (!operations.length) return { ok: false, refused: said.refused };
  const isFirst = !ready.steps.some((step) => step.draw);
  return withBatch(ready, env, operations, { holdsLocked: false, notes: { draw: { refused: said.refused, isFirst } } });
}

/** What is there already and is to be attacked becomes the objective first: the draw builds around it. */
function aimed(draft, { objective = {} }, env) {
  const { group_id: groupId, target_id: targetId } = objective;
  if (groupId === undefined && targetId === undefined) return draft;
  const done = withBatch(draft, env, [{ op: 'set_objective', input: groupId === undefined ? { targetId } : { groupId } }]);
  if (!done.ok) throw new Refusal(done.error.code, done.error.params);
  return done.draft;
}

function formOf(state, asked, env) {
  const last = lastForm(state), start = withUsual({ ...freshOrder(), seed: env.newSeed() }), { objective } = asked;
  const own = Object.entries(PLAIN).filter(([name]) => asked[name] !== undefined).map(([name, field]) => [field, asked[name]]);
  const form = { ...orderFor(state, start), ...Object.fromEntries(own), ...((!last || !asked.same_dice) && { seed: start.seed }) };
  // what it was about before goes with the kind of mission that it was
  if (last && asked.genre && asked.genre !== last.genre && !objective?.kind) Object.assign(form, { objective: 'any' });
  // « further from the town »: the same sort of thing, elsewhere
  else if (last && objective?.near) Object.assign(form, { objective: state.meta.generator.summary?.kind ?? last.objective });
  if (objective?.kind) Object.assign(form, { objective: objective.kind });
  if (objective?.near !== undefined) Object.assign(form, { near: objective.near && pointOf({ state, ...env }, objective.near) });
  if (objective?.medium_range !== undefined) Object.assign(form, { mediumRange: objective.medium_range });
  if (!form.side) form.side = 'blue';
  if (asked.flights) form.flights = asked.flights.map((flight, i) => cardOf(flight, i, asked.flights, { state, form, env }));
  return form;
}

/** A flight of the form. `serves`: the place in the list of the one that it covers, escorts, or opens the way for. */
function cardOf({ aircraft, count = 2, crew, role, from, ship, serves }, index, all, { state, form, env }) {
  const isAi = crew === 'ai' || serves !== undefined;
  if (serves !== undefined && (serves === index || !all[serves] || all[serves].serves !== undefined || !SUPPORTS.includes(role)))
    throw new Refusal('BAD_VALUE', { field: `flights[${index}].serves`, why: 'role cap, sead or escort, for another flight of the list' });
  const { type, isCast } = aircraftFor(aircraft, role, isAi, { ...settingOf(state, form), seed: `${form.seed} ${index}` }, env);
  return { type, count, airfieldId: from === undefined ? null : airfieldNamed(from, env).id,
    ...(isCast && { cast: true }), ...(role && { role }), ...(isAi && { crew: 'ai' }), ...(serves !== undefined && { for: serves }),
    ...(ship && { ship: { template: ship } }) };
}

/** « Mi-24 », « F-16C_50 », « helicopter », or nothing: left to the draw. Refused: TYPE_NOT_FOUND, with those that look like it. */
function aircraftFor(wanted, role, isAi, setting, { tables, language }) {
  const sort = SORTS.find((one) => wanted?.toLowerCase().replace(/s$/, '') === one);
  if (!wanted && !isAi) return { type: null };
  if (!wanted || sort) {
    const type = castOfSort(sort ?? 'plane', role, setting, tables);
    if (type) return { type, isCast: true };
    throw new Refusal('NOBODY_HAS_ONE', { aircraft: wanted ?? 'plane', side: setting.side, year: setting.year });
  }
  const { types } = tables.aircraft, all = Object.keys(types).filter((type) => isAi || types[type].task);
  if (all.includes(wanted)) return { type: wanted };
  const nameOf = (type) => `${readName(types[type]) ?? ''} ${type}`, ranks = rank(wanted, all.map(nameOf), language);
  const found = all.map((type, i) => ({ type, rank: ranks[i] })).filter((one) => one.rank < Infinity).sort((a, b) => a.rank - b.rank);
  if (!found.length) throw new Refusal('TYPE_NOT_FOUND', { aircraft: wanted, canBeFlown: isAi ? undefined : all });
  const best = found.filter((one) => one.rank === found[0].rank).map(({ type }) => type);
  // of several models, the last one that flew that year
  const year = (type) => tables.serviceYears.aircraft[type]?.[1] ?? 0, flew = best.filter((type) => year(type) <= setting.year);
  return { type: (flew.length ? flew : best).sort((a, b) => year(b) - year(a))[0] };
}

function airfieldNamed(name, { terrain, language }) {
  const all = terrain.airfields, ranks = rank(name, all.map((one) => one.name), language), best = Math.min(...ranks);
  if (best === Infinity) throw new Refusal('PLACE_NOT_FOUND', { place: name, kind: 'airfield' });
  return all[ranks.indexOf(best)];
}

/** What the generator would only call a bad order, said in the words of this one. */
function problemOf({ genre, objective }) {
  const { kinds } = GENRES[genre];
  return objective === 'any' || kinds.includes(objective) ? null
    : new Refusal('BAD_VALUE', { field: 'objective.kind', allowed: ['any', ...kinds], why: `for a mission of ${genre}` });
}

/** The hour at which the mission starts, « 05:40 ». */
export const startOf = (state) => hourOf(clock(state).startS);
export const hourOf = (seconds) => [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60]
  .map((part) => String(part).padStart(2, '0')).join(':');
