/**
 * The generator in the hands of the assistant: a whole mission is asked for by an order, as with « Generate… », and what nobody said is
 * left to the draw. The order is that of the form, so the next draw starts from it, whoever asks for it. No DOM.
 */
import { batchOf } from '../panels/batch.js';
import { ANY_SIZE, chosenObjective, freshOrder, lastForm, orderFor, periodOfDate, settingOf } from '../panels/asked.js';
import { withUsual } from '../panels/usual.js';
import { hasGround } from '../../core/ground.js';
import { Refusal } from '../../core/refusal.js';
import { briefing, clock, groupById } from '../../core/views.js';
import { fields } from '../../core/ops/define.js';
import { FORCE_SIZES } from '../../engine/force_size.js';
import { GENRES } from '../../engine/genres.js';
import { FIGHT_STARTS, MINUTES_BEFORE, SESSION_MIN } from '../../engine/order.js';
import { isColumn, withColumn, withoutColumn } from './column.js';
import { attempt, draftOn, withBatch } from './draft.js';
import { cardsOf, flightSchema, ofTheirTime } from './flights.js';
import { LEVEL, lifeInOrder } from './life.js';
import { PLACE_HELP, SAID_PLACE, pointOf } from './places.js';

export const ORDER_HELP = `Draws a whole mission with the generator of the page: an objective with its defences, the flights with \
their bases, their routes, their hours and their weapons, the sides of the airfields. This is the way to answer whoever asks for a \
mission. What you leave out is that of the last draw, or the usual. A new draw takes the place of the last one: besides what you ask, \
the bases, the defences and the places may change, and \`sinceLastDraw\` says what did; what the user put, opened or touched stays. For \
one setting, prefer change_mission.
- genre: strike (destroy something), support (help our troops in a fight), interdiction (stop a column on its way), airDefence \
(silence a site of missiles or a radar), transport (helicopters take soldiers from near their base to troops of ours, before a given \
hour: objective.near is then where they get off, objective.kind is left out, and a flight needs a helicopter with room for men).
- side: that of the players. The enemy is the other one.
- period, date, start: the year chooses the equipment of both sides; start is "HH:MM", in the time of the map. For a night mission \
give start.
- session_min: from the start of the engines to the landing, 45 to 360.
- difficulty: easy, normal, hard. Even easy has guns, infantry, often a patrol, and at times a short-range missile: no setting leaves \
missiles out. The answer marks the groups that have some (\`missiles\`): who wants none has them deleted afterwards.
- objective.kind: for a strike, depot, commandPost, artillery, farp, samSite, earlyWarning, factory, powerPlant, fuelDepot, \
radioRelay, building, bridge, runway; for support, armour, mechanised; for interdiction, convoy, mechanised, armour; for airDefence, \
samSite, earlyWarning; or any. objective.near: where, ${PLACE_HELP}; null forgets the last one. medium_range: true, with samSite, for \
a battery such as the SA-6. group_id or target_id: something of the mission that is to be attacked. objective.from and objective.to: \
for an interdiction, both ends of the way of the column, by the roads ("between Homs and Hama, before it reaches Hama": from Homs, to \
Hama); without them the draw chooses the road and the direction, and the answer says where it goes.
- flights: 1 to 4 aircraft each. aircraft: a type ("F-16C_50"), a name ("F-16"), "helicopter", "plane"; left out, the draw chooses. \
crew: players (the usual) or ai. role: strike, support, sead, cap, escort, and transport in a mission of transport. from: an airfield \
(list_airbases with near and radiusM gives those at a distance, and their stands). ship: a flotilla that is put at sea, for who starts \
from a deck. serves: the place in this list, from 0, of the flight that it covers (role cap, sead or escort): only the AI serves \
another flight. An empty list: no flight, then give expected_players. In a \
transport with flights, expected_players is how many of their aircraft have a crew: the others go back for the men who are left.
- enemy_size, our_size: for support, how many armoured vehicles each of the two forces has: small (3 to 4), medium (5 to 7), large \
(8 to 11), or any, for the draw to choose: ours are then a little weaker than the enemy, by the difficulty. The enemy is the objective; \
one that was there already keeps its size. The answer warns when one crushes the other.
- fight_starts: for support, onArrival (the usual: the two forces wait for the flights), before (first shots fight_minutes, 1 to 10, \
before the flights are there; 3 when it is left out) or atOnce (they fight from the start of the mission: the flights may come too late).
- patrols (on the roads), fighters (of the enemy), friendly (troops of ours), awacs, tanker (of ours), forward_pad (a pad near the \
front for helicopters): true or false.
- life: how lived in the bases of the players look, for the eye alone: none, light, normal, rich.
- same_dice: true keeps the numbers of the last draw, so that what you do not change stays as alike as it can, for instance with \
another difficulty.`;

const KINDS = [...new Set(Object.values(GENRES).flatMap(({ kinds }) => kinds))];
const YES_NO = { type: 'boolean' };
const SIZE = { enum: [ANY_SIZE, ...Object.keys(FORCE_SIZES)] };

/** What the order may say, in the words of `draw_mission`. */
export const orderSchema = (tables) => fields({
  'genre?': { enum: Object.keys(GENRES) },
  'side?': { enum: ['blue', 'red'] },
  'period?': { enum: ['coldWar', 'modern'] },
  'date?': { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  'start?': { type: 'string', pattern: '^([01]?\\d|2[0-3]):[0-5]\\d$' },
  'session_min?': { type: 'integer', minimum: SESSION_MIN.least, maximum: SESSION_MIN.most },
  'difficulty?': { enum: ['easy', 'normal', 'hard'] },
  'objective?': fields({ 'kind?': { enum: ['any', ...KINDS] }, 'near?': { ...SAID_PLACE, type: ['object', 'null'] },
    'from?': SAID_PLACE, 'to?': SAID_PLACE, 'medium_range?': YES_NO, 'group_id?': { type: 'integer' }, 'target_id?': { type: 'integer' } }),
  'flights?': { type: 'array', maxItems: 12, items: flightSchema(tables) },
  'expected_players?': { type: 'integer', minimum: 1, maximum: 100 },
  'patrols?': YES_NO,
  'fighters?': YES_NO,
  'friendly?': YES_NO,
  'enemy_size?': SIZE,
  'our_size?': SIZE,
  'fight_starts?': { enum: FIGHT_STARTS },
  'fight_minutes?': { type: 'integer', minimum: MINUTES_BEFORE.least, maximum: MINUTES_BEFORE.most },
  'awacs?': YES_NO,
  'tanker?': YES_NO,
  'forward_pad?': YES_NO,
  'life?': LEVEL,
  'same_dice?': YES_NO,
});

const PLAIN = { genre: 'genre', side: 'side', session_min: 'sessionMin', difficulty: 'difficulty', expected_players: 'expected',
  patrols: 'patrols', fighters: 'fighters', friendly: 'friendly', enemy_size: 'theirSize', our_size: 'ourSize',
  fight_starts: 'fightStart', fight_minutes: 'fightMinutes', awacs: 'awacs', tanker: 'tanker', forward_pad: 'farp' };
/** With one of these, a column that stays on its road is made again. */
const REMAKE = ['difficulty', 'period', 'date'];

const secondsOf = (text) => text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 60;

/**
 * @typedef {Object} Env   what the assistant works with, whatever draws the page
 * @property {object | null} terrain @property {object} tables @property {'fr' | 'en'} language
 * @property {object} english  the texts of the page in English: those that a model reads
 * @property {(period: string, date: string | null) => object} freshState  an empty mission of the map that is shown
 * @property {() => string} newSeed
 */

/**
 * Draws on the draft. What the order does not say is that of the last draw, when there is one; else the usual.
 * @param {import('./draft.js').Draft} draft @param {object} asked  checked against `orderSchema` @param {Env} env
 * @returns {{ ok: true, draft: import('./draft.js').Draft } | { ok: false, error: object } | { ok: false, refused: object[] }}
 */
export const drawOn = (draft, asked, env) => attempt(() => drawn(started(draft, asked, env), asked, env));

/** The batch, or its refusal as that of the order. */
function through(done) {
  if (!done.ok) throw new Refusal(done.error.code, done.error.params);
  return done.draft;
}

const isDrawing = ({ draw, isAim, operations }) => Boolean(draw || isAim) || operations.every(({ op }) => op === 'set_date_time');

/**
 * The mission that the order is drawn on. While no mission is open and nothing else was done, the year that is asked starts it again: the
 * countries and the day are those of that year, and what the last draw was asked is kept apart.
 * @returns {{ draft: import('./draft.js').Draft, kept: { form: object, year: number } | null }}
 */
function started(draft, { period, date, start }, env) {
  const { state } = draft, wanted = date ? periodOfDate(date) : period, now = clock(state);
  const isNew = draft.isFresh && draft.steps.every(isDrawing) && wanted && (date ?? wanted) !== (date ? now.date : periodOfDate(now.date));
  const from = isNew ? draftOn(env.freshState(wanted, date ?? null), true) : draft;
  const startS = start ? secondsOf(start) : isNew && draft.steps.length ? now.startS : undefined;
  const input = { ...(date && { date }), ...(startS !== undefined && { startS }) };
  return { draft: Object.keys(input).length ? through(withBatch(from, env, [{ op: 'set_date_time', input }])) : from,
    kept: isNew ? lastOf(state) : null };
}

/** What the last draw was asked, and the year that it was for; null before the first one. */
function lastOf(state) {
  const form = lastForm(state);
  return form && { form, year: Number(state.meta.generator.order.date.slice(0, 4)) };
}

function drawn({ draft, kept }, asked, env) {
  const { terrain, tables } = env;
  if (!hasGround(terrain)) throw new Refusal(terrain ? 'MAP_WITHOUT_GROUND' : 'TERRAIN_NOT_THERE');
  const { form: wanted, told } = formOf(draft.state, asked, env, kept), wrong = problemOf(wanted, asked.objective);
  if (wrong) throw wrong;
  const { draft: ready, form } = aimed(draft, asked, { form: wanted, isAgain: Boolean(kept) }, env), { state } = ready;
  // a title that the last draw gave goes with it
  const given = draft.steps.findLast((step) => step.draw)?.draw.title, { title } = briefing(state);
  const { drawn: said, operations } = batchOf(form, state, { terrain, tables, isNamed: Boolean(title.trim()) && title !== given });
  if (!operations.length) return { ok: false, refused: said.refused };
  const named = operations.find(({ op, input }) => op === 'set_briefing' && input.title)?.input.title;
  const notes = { draw: { refused: said.refused, told, ...(named && { title: named }) } };
  return withBatch(ready, env, operations, { holdsLocked: false, notes });
}

/**
 * What the mission is about, when it is not for the draw to choose: something that is there already, or a column put on its road. Another
 * objective takes the place of the one that was chosen before, else the draw would keep that one.
 */
function aimed(draft, { objective = {}, ...asked }, { form, isAgain }, env) {
  const { group_id: groupId, target_id: targetId, kind, near } = objective, { column, ...rest } = form;
  const isMade = column && (isAgain || REMAKE.some((name) => asked[name] !== undefined)) && !kind && !near;
  const way = isColumn(objective) ? objective : isMade ? column : null, bare = { ...rest, ...(column && { objective: kind ?? 'any' }) };
  if (way && form.genre === 'interdiction') {
    const sort = (way.kind === 'any' ? null : way.kind) ?? 'convoy', { from, to } = way;
    const made = withColumn(withoutColumn(draft, column?.groupId, env), { from, to, kind: sort, level: form.difficulty,
      side: form.side === 'blue' ? 'red' : 'blue' }, env);
    return { draft: made.draft, form: { ...rest, objective: sort, near: null, column: { groupId: made.groupId, from, to, kind: sort } } };
  }
  const isChosen = groupId !== undefined || targetId !== undefined;
  if (isChosen) return { form: { ...bare }, draft: through(withBatch(withoutColumn(draft, column?.groupId, env), env,
    [{ op: 'set_objective', input: groupId === undefined ? { targetId } : { groupId } }], { notes: { isAim: true } })) };
  const isKept = column && form.genre === 'interdiction' && !kind && !near && groupById(draft.state, column.groupId)?.side !== form.side;
  if (isKept) return { draft, form };
  const without = withoutColumn(draft, column?.groupId, env);
  if (!(kind || near) || !chosenObjective(without.state)) return { draft: without, form: bare };
  return { form: bare, draft: through(withBatch(without, env, [{ op: 'set_objective', input: {} }], { notes: { isAim: true } })) };
}

function formOf(state, asked, env, kept) {
  const before = lastOf(state) ?? kept, last = before && { ...before.form,
    ...(kept && { flights: kept.form.flights.map(({ placed, ...card }) => card) }) };
  const start = withUsual({ ...freshOrder(), seed: env.newSeed() }), { objective } = asked, base = orderFor(state, start);
  const own = Object.entries(PLAIN).filter(([name]) => asked[name] !== undefined).map(([name, field]) => [field, asked[name]]);
  const form = { ...base, ...last, period: asked.date ? base.period : asked.period ?? base.period, ...Object.fromEntries(own),
    ...lifeInOrder(asked.life, base),
    ...((!last || !asked.same_dice) && { seed: start.seed }) };
  // a column whose ends are said is stopped on its way
  if (isColumn(objective) && !asked.genre) Object.assign(form, { genre: 'interdiction' });
  // what it was about before goes with the kind of mission that it was
  if (last && form.genre !== last.genre && !objective?.kind) Object.assign(form, { objective: 'any' });
  // « further from the town »: the same sort of thing, elsewhere
  else if (last && objective?.near) Object.assign(form, { objective: sortOf(state) ?? last.objective });
  if (objective?.kind) Object.assign(form, { objective: objective.kind });
  if (objective?.near !== undefined) Object.assign(form, { near: objective.near && pointOf({ state, ...env }, objective.near) });
  if (objective?.medium_range !== undefined) Object.assign(form, { mediumRange: objective.medium_range });
  if (!form.side) form.side = 'blue';
  if (!asked.flights && !last) return { form, told: [] };
  if (!asked.flights) return { told: [], form: withCrews({ ...form,
    flights: ofTheirTime(form.flights, { side: last.side, year: before.year }, settingOf(state, form), env.tables) }, asked) };
  const { cards, told } = cardsOf(asked.flights, { state, form, env });
  return { form: withCrews({ ...form, flights: cards }, asked), told };
}

/** In a transport, « we will be two » is how many of the aircraft have a crew: the others go back for the men who are left. */
function withCrews(form, { expected_players: coming, flights }) {
  if (form.genre !== 'transport' || (coming === undefined && !flights)) return form;
  const seats = form.flights.filter(({ crew }) => crew !== 'ai').reduce((sum, { count }) => sum + count, 0);
  return { ...form, crews: coming !== undefined && coming < seats ? coming : null };
}

/** The sort of objective of the last draw; one that was there before the draw has none for the generator. */
export function sortOf(state) {
  const { summary, order } = state.meta.generator ?? {}, asked = order?.form?.objective;
  return summary?.kind === 'given' ? asked !== 'any' ? asked : undefined : summary?.kind;
}

/** What the generator would only call a bad order, said in the words of this one. */
function problemOf({ genre, objective }, asked) {
  const { kinds } = GENRES[genre], wrong = (field, why, more) => new Refusal('BAD_VALUE', { field, ...more, why });
  if (isColumn(asked) && genre !== 'interdiction') return wrong('objective.from', 'from and to are the way of a column: an interdiction');
  if (isColumn(asked) && asked.near) return wrong('objective.near', 'from and to say where already');
  return objective === 'any' || kinds.includes(objective) ? null
    : wrong('objective.kind', `for a mission of ${genre}`, { allowed: ['any', ...kinds] });
}
