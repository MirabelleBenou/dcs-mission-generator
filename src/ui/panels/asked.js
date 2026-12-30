/** What is asked of the generator: what the form holds, and the order that the generator reads. */
import { flightRole } from '../../core/roles.js';
import { heldSites, siteOf } from '../../engine/clean.js';
import { seedFrom } from '../../engine/random.js';
import { partIn } from '../../engine/tuning.js';
import { loadTables } from '../../core/tables.js';
import { withMeta } from '../../core/state.js';
import { clock, groupById, groups } from '../../core/views.js';
import { language } from '../i18n.js';
import { objectiveOf } from '../titles.js';
import { mainOf, withAircraft } from './presets.js';

const MODERN_FROM = 1992;
export const DIFFICULTIES = ['easy', 'normal', 'hard'];
export const SESSIONS = [60, 90, 120];
export const USUAL_DATES = { coldWar: '1986-05-12', modern: '2008-05-12' };

/** A seed that can be read aloud. */
export const newSeed = () => seedFrom(Math.random);

/**
 * An order of which nothing has been said. What is null comes from the device: `withUsual`. A flight without a type is left to the draw,
 * and what helicopters can reach is within the reach of everybody.
 */
export function freshOrder() {
  return { genre: null, period: null, sessionMin: null, side: null, withFlights: true,
    flights: [{ type: null, count: 2, airfieldId: null }], expected: 6,
    kind: 'helicopter', objective: 'any', near: null, mediumRange: false, difficulty: 'normal',
    fighters: false, patrols: true, friendly: false, seed: newSeed() };
}

/** What the form held at the last draw of a mission, or null. The first missions knew no other genre than the strike. */
export function lastForm(state) {
  const form = state.meta.generator?.order?.form;
  if (!form) return null;
  const flights = form.flights && cardsLeft(state, form.flights).map(card => asItIs(state, card));
  return { genre: 'strike', ...form, ...(flights && { flights }) };
}

/** A card whose flight was given another aircraft, or was made larger, asks for what stands there. */
function asItIs(state, card) {
  if (card.placed === undefined || isOffMap(state, card)) return card;
  const { units } = groupById(state, card.placed), [{ type }] = units;
  return card.type === type && card.count === units.length ? card : { ...card, type, count: units.length };
}

/** No group has this number. */
const NOWHERE = 0;

/**
 * The mission with the cards of its order bound to their flights, when it was drawn before they were noted: by the place that each had,
 * else by what it is made of. One that has no flight was taken away since, unless the draw had found no place for it. To do when it is
 * opened: once a flight is gone, nobody can tell any more.
 */
export function withOldCards(state) {
  const { generator } = state.meta, form = generator?.order?.form;
  if (!form?.withFlights || !Array.isArray(form.flights) || form.flights.some(({ placed }) => placed !== undefined)) return state;
  const drawn = groups(state).filter(isDrawn);
  const free = drawn.filter(group => group.meta.role === 'flight' && group.side === form.side);
  if (!free.length) return state;
  const take = test => {
    const at = free.findIndex(test);
    return at < 0 ? undefined : free.splice(at, 1)[0].id;
  };
  const isLike = card => ({ units }) => units[0]?.type === card.type && units.length === card.count;
  const inPlace = form.flights.map((card, i) => take(({ id, meta }) => [generator.slots?.[`flight${i + 1}`]].flat().includes(id)
    || meta.slot === `flight${i + 1}`));
  const refused = (generator.refused ?? []).filter(({ role }) => role === 'flight').map(({ params }) => params?.type);
  const flights = form.flights.map((card, i) => {
    const placed = inPlace[i] ?? take(isLike(card));
    return placed === undefined && refused.includes(card.type) ? card : { ...card, placed: placed ?? NOWHERE };
  });
  // a patrol called the fighters then, whatever the box said: it says now that they are there
  const fighters = form.fighters || drawn.some(group => group.meta.role === 'fighters');
  return withMeta(state, { generator: { ...generator, order: { ...generator.order, form: { ...form, flights, fighters } } } });
}

// ---- a flight that is taken off the map goes out of the order

const isPiloted = ({ crew }) => crew !== 'ai';

/** Was this card placed, and its flight taken away since? A mission drawn before the cards were noted says nothing of it. */
function isOffMap(state, { placed }) {
  const group = placed === undefined ? null : groupById(state, placed);
  return placed !== undefined && !(isDrawn(group ?? {}) && group.meta.role === 'flight');
}

/** The cards whose flight still stands, or never did. An order keeps somebody to fly: the first of its pilots, else its first flight. */
function cardsLeft(state, cards) {
  const left = cards.filter(card => !isOffMap(state, card));
  if (left.some(isPiloted) || (left.length && !cards.some(isPiloted))) return left;
  const last = cards.find(isPiloted) ?? cards[0];
  return cards.filter(card => card === last || left.includes(card));
}

/**
 * What a change of the mission did to the order, for the flights that it took off the map.
 * @returns {{ again: Object | null } | null}  null when the order asked for none of them; `again`: the card that it keeps all the same,
 *   when it was the last one
 */
export function outOfOrder(before, after) {
  const form = after.meta.generator?.order?.form;
  if (!form?.withFlights || flightsThere(after, form.side).length) return null;
  const gone = form.flights.filter(card => isOffMap(after, card) && !isOffMap(before, card));
  if (!gone.length) return null;
  const againIn = state => cardsLeft(state, form.flights).find(card => isOffMap(state, card)) ?? null, again = againIn(after);
  return { again: again === againIn(before) ? null : again };
}

/** The operations of a draw, whose notes say which group each card became. @param {Object} asked  as `engineOrder` gives it */
export function withPlaces(operations, asked, state) {
  const { players: { flights }, form } = asked;
  if (!form.withFlights || flightsThere(state, form.side).length) return operations;
  const added = i => operations.findIndex(({ op, input }) => op === 'add_flight' && input.meta?.slot === `flight${i + 1}`);
  const noted = (card, i) => {
    const place = flights[i].groupId ?? added(i);
    return place === -1 ? card : { ...card, placed: flights[i].groupId ?? `$${place}.groupId` };
  };
  const order = { ...asked, form: { ...form, flights: form.flights.map(noted) } };
  return operations.map(one => (one.op === 'set_generator' ? { ...one, input: { ...one.input, order } } : one));
}

/** With a mission open, its year says the period, and its last draw the rest; before the first one, the flights of players say the side. */
export function orderFor(state, order) {
  const sides = ['blue', 'red'].filter(side => flightsThere(state, side).length);
  return { ...order, side: order.side ?? (sides.length === 1 ? sides[0] : null), ...(lastForm(state) ?? formFrom(state)),
    period: periodOf(state) };
}

/** Of a training, that keeps no form: what can be seen in it, with the flights that are there, the main one first. */
function formFrom(state) {
  const { generator } = state.meta, { order } = generator ?? {};
  if (!order?.genre) return null;
  const cards = groups(state).filter(group => isDrawn(group) && group.meta.role === 'flight').map(group => {
    const { role } = partIn(generator, group) ?? {}, { players, units } = group;
    return { type: units[0].type, count: units.length, airfieldId: null, ...(role && { role, ...(!players && { crew: 'ai' }) }) };
  });
  const main = mainOf(cards), { genre, side, sessionMin, difficulty } = order;
  return { genre, side, sessionMin, difficulty, ...(main && { flights: [main, ...cards.filter(card => card !== main)] }) };
}

const periodOf = state => (Number(clock(state).date.slice(0, 4)) >= MODERN_FROM ? 'modern' : 'coldWar');

/** The day of the mission, unless another period is asked for: the year chooses the equipment. */
export const dateFor = (state, period) => (periodOf(state) === period ? clock(state).date : USUAL_DATES[period]);

/** The year of the mission to come: it chooses the equipment, and what a flight can be asked for. @param {Object} [state] */
export const yearFor = (state, period) => Number((state ? dateFor(state, period) : USUAL_DATES[period]).slice(0, 4));

/** What the aircraft are cast for. @returns {import('./presets.js').Setting} */
export const settingOf = (state, { genre, side, period, seed }) => ({ genre, side, year: yearFor(state, period), seed });

export const isDrawn = ({ meta }) => meta?.source === 'generated';

/**
 * What the next draw takes away: a site of the last one that nobody touched or locked. A site stays whole as soon as one of its groups was.
 * @returns {(group: import('../../core/views.js').GroupView) => boolean}
 */
export function redrawnIn(state) {
  const held = heldSites(state);
  return group => isDrawn(group) && !held.has(siteOf(group));
}

/** The flights of players that the user put in the mission himself: the draw is made for them. */
export const flightsThere = (state, side) => groups(state).filter(group => group.players > 0 && group.side === side && !isDrawn(group));

/** The flights of the last draw that somebody equipped, named or locked: they stay, each in the place of the card that it came from. */
function flightsKept(state, side) {
  const isRedrawn = redrawnIn(state);
  return groups(state).filter(group => isDrawn(group) && group.meta.role === 'flight' && group.side === side && !isRedrawn(group));
}

/** What is asked for each card, or the flight that was kept from it; then those that no card has any more. */
function flightsOf(form, state) {
  const kept = flightsKept(state, form.side), year = yearFor(state, form.period);
  const isNoted = ({ id }) => form.flights.some(({ placed }) => placed === id);
  // by the group that the card became; an older mission only says its place in the list
  const ofCard = ({ type, placed }, i) => kept.find(group => group.units[0]?.type === type
    && (placed === undefined ? !isNoted(group) && group.meta.slot === `flight${i + 1}` : group.id === placed));
  const cards = form.withFlights ? form.flights.map((flight, i) => ofCard(flight, i) ?? flight) : [];
  return [...cards, ...kept.filter(group => !cards.includes(group))]
    .map(one => (kept.includes(one) ? { groupId: one.id } : askedOf(one, year)));
}

/** What the user made the objective. That of a draw is the business of the generator, which keeps it if its site stays. */
export function chosenObjective(state) {
  const objective = objectiveOf(state);
  if (!objective) return null;
  const { kind, id } = objective.ref, { meta } = kind === 'group' ? groupById(state, id) : {};
  const isOfDraw = kind === 'group' ? meta?.source === 'generated' && meta.slot === 'objective'
    : state.meta.targets.find(target => target.id === id).source === 'generated';
  return isOfDraw ? null : objective;
}

// ---- a forward pad, or a base that was chosen: the helicopters leave from one of them

/** The helicopter flights whose base the user chose, by their place in the list: a pad would then serve nobody. */
export const basedRotors = flights => flights.map(({ type, airfieldId }, index) => ({ type, airfieldId, index }))
  .filter(({ type, airfieldId }) => airfieldId && loadTables().aircraft.types[type]?.helicopter);

/** Is a pad asked for? A mission that was drawn before the two excluded each other may hold both: the base goes first. */
export const wantsPad = ({ farp, flights }) => Boolean(farp) && !basedRotors(flights).length;

/** The order for another map: its places and its bases are not there. */
export const withoutPlaces = order => ({ ...order, near: null, flights: order.flights.map(flight => ({ ...flight, airfieldId: null })) });

/** The order with a pad: the helicopters give their base back to the draw. */
export function withPad(order) {
  const based = basedRotors(order.flights).map(({ index }) => index);
  const flights = order.flights.map((flight, i) => (based.includes(i) ? { ...flight, airfieldId: null } : flight));
  return { ...order, farp: true, flights };
}

/** A flight as the generator reads it: what nobody chose is left to it. */
function askedOf(flight, year) {
  const { type, count, airfieldId, crew } = flight, role = flightRole(flight, year, loadTables());
  return { type, count, ...(airfieldId && { airfieldId }), ...(role && { role }), ...(crew === 'ai' && { crew }) };
}

/**
 * The order of ARCHITECTURE.md, section 8. `form` goes along: the notes of the draw keep it for the next one, with the aircraft that were
 * left to the draw.
 */
export function engineOrder(asked, state) {
  const { startS } = clock(state), chosen = chosenObjective(state);
  const there = flightsThere(state, asked.side).map(({ id }) => ({ groupId: id })), isAsked = asked.withFlights && !there.length;
  const form = isAsked ? { ...asked, flights: withAircraft(asked.flights, settingOf(state, asked), loadTables()) } : asked;
  return {
    genre: form.genre, lang: language(), period: form.period, date: dateFor(state, form.period), startS, side: form.side,
    sessionMin: form.sessionMin, difficulty: form.difficulty, seed: form.seed,
    players: { flights: there.length ? there : flightsOf(form, state), expected: form.expected, kind: form.kind,
      ...(wantsPad(form) && { farp: true }) },
    objective: chosen ? { [`${chosen.ref.kind}Id`]: chosen.ref.id } : { kind: form.objective, ...(form.near && { near: form.near }),
      ...(form.objective === 'samSite' && form.mediumRange && { sam: 'medium' }) },
    // in close support, our troops are the matter itself
    extras: { fighters: form.fighters, patrols: form.patrols, friendly: form.friendly && form.genre !== 'support' },
    // what each card becomes is noted once it is drawn: `withPlaces`
    form: { ...form, flights: form.flights.map(({ placed, ...card }) => card) },
  };
}
