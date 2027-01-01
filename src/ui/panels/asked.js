/** What is asked of the generator: what the form holds, and the order that the generator reads. */
import { heldSites, siteOf } from '../../engine/clean.js';
import { MINUTES_BEFORE } from '../../engine/order.js';
import { seedFrom } from '../../engine/random.js';
import { partIn } from '../../engine/tuning.js';
import { loadTables } from '../../core/tables.js';
import { lifeOf } from '../../core/life.js';
import { withMeta } from '../../core/state.js';
import { clock, groupById, groups } from '../../core/views.js';
import { language } from '../i18n.js';
import { objectiveOf } from '../titles.js';
import { SUPPORTS, isPiloted, isSupport, onlyThose } from './cards.js';
import { chosenRole, roleFor, supportsFor, withAircraft } from './cast.js';

const MODERN_FROM = 1992;
/** The first year in which both sides have an aircraft in our tables: before it, the aircraft of the cards are cast among those of it. */
export const CAST_FROM = 1944;
export const DIFFICULTIES = ['easy', 'normal', 'hard'];
export const SESSIONS = [60, 90, 120];
export const USUAL_DATES = { coldWar: '1986-05-12', modern: '2008-05-12' };
/** The maps that show their country as it was in another time. */
export const YEAR_OF_MAP = { MarianaIslandsWWII: 1944, Normandy: 1944 };

/** Of a force whose size is left to the draw. */
export const ANY_SIZE = 'any';
const USUAL_START = 'onArrival';

/** A seed that can be read aloud. */
export const newSeed = () => seedFrom(Math.random);

/**
 * An order of which nothing has been said. What is null comes from the device: `withUsual`. A flight without a type is left to the draw,
 * and what helicopters can reach is within the reach of everybody. `crews`: in a transport, how many aircraft have one; null, all of them.
 */
export function freshOrder() {
  return { genre: null, period: null, sessionMin: null, side: null,
    flights: [{ type: null, count: 2, airfieldId: null }], expected: 6, crews: null,
    kind: 'helicopter', objective: 'any', near: null, mediumRange: false, difficulty: 'normal',
    fighters: false, patrols: true, friendly: false, theirSize: ANY_SIZE, ourSize: ANY_SIZE,
    fightStart: USUAL_START, fightMinutes: MINUTES_BEFORE.usual, seed: newSeed() };
}

/** What the form held at the last draw of a mission, or null. The first missions knew no other genre than the strike. */
export function lastForm(state) {
  const form = state.meta.generator?.order?.form;
  if (!form) return null;
  const { life, ...today } = ofToday(state, { genre: 'strike', ...form });
  return { ...today, ...lifeThere(state), flights: cardsLeft(state, today.flights).map(card => asItIs(state, card)) };
}

/** The life of the bases is asked as it is in the mission, whoever put it there. */
const lifeThere = state => (lifeOf(state) ? { life: lifeOf(state).asked } : {});

/** Is it an order of before the 0.6.0? One flight was the main one, all the others came with it, and a box said whether there were any. */
const isOfBefore = form => 'withFlights' in form || 'preset' in form;

/**
 * The same order as one of today: the main flight is one of players like another, those of the AI that can help it are its support, and the
 * others serve nobody.
 */
function ofToday(state, form) {
  if (!isOfBefore(form)) return form;
  const { withFlights = true, preset, flights: all = [], ...rest } = form, main = all.findIndex(isPiloted);
  if (!withFlights) return { ...rest, flights: [] };
  const setting = settingOf(state, form), tables = loadTables();
  // what the kind of mission had asked of an aircraft of the draw is no choice of anybody
  const flights = all.map(({ role, ...card }) => (role && !(card.cast && isPiloted(card) && role === roleFor(card, setting, tables))
    ? { ...card, role } : card));
  const helped = main < 0 ? [] : [...supportsFor(flights[main], setting, tables),
    ...(isLed(flights[main], setting, tables) ? ['escort'] : [])];
  const isFirst = (card, i) => flights.findIndex(other => !isPiloted(other) && other.role === card.role) === i;
  return { ...rest, flights: flights.map((card, i) => (!isPiloted(card) && helped.includes(card.role) && isFirst(card, i)
    ? { ...card, for: main } : card)) };
}

/** An escort was given to helicopters too: over them, it kept the sky. */
const isLed = (card, setting, tables) => ['strike', 'support'].includes(roleFor(card, setting, tables));

/** A card whose flight was given another aircraft, or was made larger, asks for what stands there. */
function asItIs(state, card) {
  if (card.placed === undefined || isOffMap(state, card)) return card;
  const { units } = groupById(state, card.placed), [{ type }] = units;
  if (card.type === type) return card.count === units.length ? card : { ...card, count: units.length };
  const { cast, ...rest } = card;
  return { ...rest, type, count: units.length };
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
  if (!Array.isArray(form?.flights) || form.withFlights === false || form.flights.some(({ placed }) => placed !== undefined)) return state;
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

/** Was this card placed, and its flight taken away since? A mission drawn before the cards were noted says nothing of it. */
function isOffMap(state, { placed }) {
  const group = placed === undefined ? null : groupById(state, placed);
  return placed !== undefined && !(isDrawn(group ?? {}) && group.meta.role === 'flight');
}

/**
 * The cards whose flight still stands, or never did; whoever served one that is gone goes with it. An order keeps somebody to fly: the
 * first of its pilots, else its first flight.
 */
function cardsLeft(state, cards) {
  const stands = cards.map(card => !isOffMap(state, card)), left = onlyThose(cards, (_, i) => stands[i]);
  if (!cards.length || left.some(isPiloted) || (left.length && !cards.some(isPiloted))) return left;
  const last = Math.max(0, cards.findIndex(isPiloted));
  return onlyThose(cards, (_, i) => i === last || stands[i]);
}

/**
 * What a change of the mission did to the order, for the flights that it took off the map.
 * @returns {{ again: Object | null, withIt: number } | null}  null when the order asked for none of them; `again`: the card that it keeps
 *   all the same, when it was the last one; `withIt`: how many served one of them, and go out of the order with it
 */
export function outOfOrder(before, after) {
  const form = after.meta.generator?.order?.form;
  if (!form || flightsThere(after, form.side).length) return null;
  const { flights } = ofToday(after, form), gone = flights.filter(card => isOffMap(after, card) && !isOffMap(before, card));
  if (!gone.length) return null;
  const againIn = state => cardsLeft(state, flights).find(card => isOffMap(state, card)) ?? null, again = againIn(after);
  const standing = flights.filter(card => !isOffMap(after, card)).length;
  const withIt = Math.max(0, standing - cardsLeft(after, flights).filter(card => !isOffMap(after, card)).length);
  return { again: again === againIn(before) ? null : again, withIt };
}

/** The operations of a draw, whose notes say which group each card became. @param {Object} asked  as `engineOrder` gives it */
export function withPlaces(operations, asked, state) {
  const { players: { flights }, form } = asked;
  if (flightsThere(state, form.side).length) return operations;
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
  const last = lastForm(state) ?? { ...formFrom(state), ...lifeThere(state) };
  return { ...order, side: order.side ?? (sides.length === 1 ? sides[0] : null), ...last,
    period: periodOf(state) };
}

/** Of a training, that keeps no form: what can be seen in it, with the flights that are there, those of players first. */
function formFrom(state) {
  const { generator } = state.meta, { order } = generator ?? {};
  if (!order?.genre) return null;
  const cards = groups(state).filter(group => isDrawn(group) && group.meta.role === 'flight').map(group => {
    const { role, forId } = partIn(generator, group) ?? {}, { id, players, units } = group;
    return { id, forId, card: { type: units[0].type, count: units.length, airfieldId: null, ...(role && { role,
      ...(!players && { crew: 'ai' }) }) } };
  });
  const { genre, side, sessionMin, difficulty, forces, fight } = order, all = [...cards.filter(({ card }) => isPiloted(card)),
    ...cards.filter(({ card }) => !isPiloted(card))];
  const flights = all.map(({ forId, card }) => {
    const served = all.findIndex(({ id }) => id === forId);
    return served >= 0 && SUPPORTS.includes(card.role) ? { ...card, for: served } : card;
  });
  return { genre, side, sessionMin, difficulty, ...(flights.length && { flights }),
    ...(forces && { theirSize: forces.enemy ?? ANY_SIZE, ourSize: forces.friends ?? ANY_SIZE }),
    ...(fight && { fightStart: fight.starts, ...(fight.minutes && { fightMinutes: fight.minutes }) }) };
}

export const periodOfDate = date => (Number(date.slice(0, 4)) >= MODERN_FROM ? 'modern' : 'coldWar');
const periodOf = state => periodOfDate(clock(state).date);

/**
 * The day of the mission, unless another period is asked for: the year chooses the equipment. Before there is a mission, `wanted` is the
 * day that the order gives.
 */
export const dateFor = (state, period, wanted) => {
  const own = state ? clock(state).date : wanted;
  return own && periodOfDate(own) === period ? own : USUAL_DATES[period];
};

/** The year of the mission to come: it chooses the equipment, and what a flight can be asked for. @param {Object} [state] */
export const yearFor = (state, period, wanted) => Number(dateFor(state, period, wanted).slice(0, 4));

/** What the aircraft are cast for. @returns {import('./presets.js').Setting} */
export const settingOf = (state, { genre, side, period, seed, date }) =>
  ({ genre, side, year: Math.max(CAST_FROM, yearFor(state, period, date)), seed });

export const isDrawn = ({ meta }) => meta?.source === 'generated';

/**
 * What the next draw takes away: a site of the last one that nobody touched or locked. A site stays whole as soon as one of its groups was.
 * @returns {(group: import('../../core/views.js').GroupView) => boolean}
 */
export function redrawnIn(state) {
  const held = heldSites(state, loadTables());
  return group => isDrawn(group) && !held.has(siteOf(group));
}

/** The flights of players that the user put in the mission himself: the draw is made for them. */
export const flightsThere = (state, side) => groups(state).filter(group => group.players > 0 && group.side === side && !isDrawn(group));

/** The flights of the last draw that somebody equipped, named or locked: they stay, each in the place of the card that it came from. */
function flightsKept(state, side) {
  const isRedrawn = redrawnIn(state);
  return groups(state).filter(group => isDrawn(group) && group.meta.role === 'flight' && group.side === side && !isRedrawn(group));
}

/**
 * The flight that was kept from each card: the next draw leaves it as it is, whatever the card says. Undefined for the others.
 * @param {Object} form @param {import('../../core/state.js').State} state
 * @returns {(import('../../core/views.js').GroupView | undefined)[]}
 */
export function heldCards(form, state) {
  const kept = flightsKept(state, form.side), isNoted = ({ id }) => form.flights.some(({ placed }) => placed === id);
  // by the group that the card became; an older mission only says its place in the list
  const ofCard = ({ type, placed }, i) => kept.find(group => group.units[0]?.type === type
    && (placed === undefined ? !isNoted(group) && group.meta.slot === `flight${i + 1}` : group.id === placed));
  return form.flights.map(ofCard);
}

/** What is asked for each card, or the flight that was kept from it; then those that no card has any more. */
function flightsOf(form, state) {
  const kept = flightsKept(state, form.side), roleIn = rolesAsked(form.flights, settingOf(state, form)), groupsOf = heldCards(form, state);
  const askedAs = (card, group) => (group ? { groupId: group.id, ...(card.ship && { ship: card.ship }) } : askedOf(card, roleIn(card)));
  return [...form.flights.map((card, i) => ({ ...askedAs(card, groupsOf[i]),
    ...(isSupport(card) && { for: card.for }) })),
    ...kept.filter(group => !groupsOf.includes(group)).map(({ id }) => ({ groupId: id }))];
}

/** Do these flights work together? Several of one kind that nobody told apart go side by side, each to the objective. */
export const worksTogether = cards => cards.length > 1 && (cards.some(({ role, crew }) => role || crew === 'ai')
  || new Set(cards.map(({ type }) => Boolean(loadTables().aircraft.types[type]?.helicopter))).size > 1);

/**
 * What the generator is told of the role of a card. A flight alone, of an aircraft that somebody chose, does what the generator gives it,
 * as it always did; as soon as they work together, the one of which nothing was said does what its card says that it does.
 */
function rolesAsked(cards, setting) {
  const tables = loadTables(), isTold = worksTogether(cards);
  return card => {
    const can = chosenRole(card, setting, tables);
    return can ?? (isPiloted(card) && (card.cast || isTold) ? roleFor(card, setting, tables) : null);
  };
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
export const basedRotors = flights => flights.map(({ type, airfieldId, padId, ship }, index) => ({ type, airfieldId, padId, ship, index }))
  .filter(({ type, airfieldId, padId, ship }) => (airfieldId || padId || ship) && loadTables().aircraft.types[type]?.helicopter);

/** A card without the base that somebody chose. */
const withoutBase = ({ padId: _, ship: __, ...flight }) => ({ ...flight, airfieldId: null });

/** Is a pad asked for? A mission that was drawn before the two excluded each other may hold both: the base goes first. */
export const wantsPad = ({ farp, flights }) => Boolean(farp) && !basedRotors(flights).length;

/** The order for another map: its places and its bases are not there. */
export const withoutPlaces = order => ({ ...order, near: null, flights: order.flights.map(withoutBase) });

/** The order with a pad: the helicopters give their base back to the draw. */
export function withPad(order) {
  const based = basedRotors(order.flights).map(({ index }) => index);
  const flights = order.flights.map((flight, i) => (based.includes(i) ? withoutBase(flight) : flight));
  return { ...order, farp: true, flights };
}

/** A flight as the generator reads it: what nobody chose is left to it. */
function askedOf({ type, count, airfieldId, padId, ship, crew }, role) {
  const base = { ...(airfieldId && { airfieldId }), ...(padId && { padId }), ...(ship && { ship }) };
  return { type, count, ...base, ...(role && { role }), ...(crew === 'ai' && { crew }) };
}

/** How many the order is for. Of a transport, how many aircraft have a crew: all of them, unless somebody said less. */
const comingIn = ({ genre, flights, expected, crews }, there) => (genre === 'transport' && (flights.length || there.length)
  ? crews ?? undefined : expected);

/** What was chosen of the fight of a close support. An enemy that is there already keeps its size. */
function fightOf({ genre, theirSize, ourSize, fightStart = USUAL_START, fightMinutes }, chosen) {
  if (genre !== 'support') return {};
  const isSaid = size => Boolean(size) && size !== ANY_SIZE;
  const forces = { ...(!chosen && isSaid(theirSize) && { enemy: theirSize }), ...(isSaid(ourSize) && { friends: ourSize }) };
  return { ...(Object.keys(forces).length && { forces }), ...(fightStart !== USUAL_START && {
    fight: { starts: fightStart, ...(fightStart === 'before' && { minutes: fightMinutes }) } }) };
}

/**
 * The order of ARCHITECTURE.md, section 8. `form` goes along: the notes of the draw keep it for the next one, with the aircraft that were
 * left to the draw.
 */
export function engineOrder(asked, state) {
  const { startS } = clock(state), chosen = chosenObjective(state);
  const there = flightsThere(state, asked.side).map(({ id }) => ({ groupId: id })), isAsked = !there.length;
  const { awacs, tanker, life, ...rest } = asked, posts = { ...(awacs && { awacs }), ...(tanker && { tanker }) };
  const form = { ...rest, ...posts, ...(life && { life }),
    ...(isAsked && { flights: withAircraft(asked.flights, settingOf(state, asked), loadTables()) }) };
  return {
    genre: form.genre, lang: language(), period: form.period, date: dateFor(state, form.period), startS, side: form.side,
    sessionMin: form.sessionMin, difficulty: form.difficulty, seed: form.seed,
    players: { flights: there.length ? there : flightsOf(form, state), expected: comingIn(form, there), kind: form.kind,
      ...(wantsPad(form) && { farp: true, ...(form.farpTrucks && { farpTrucks: form.farpTrucks }) }) },
    objective: chosen ? { [`${chosen.ref.kind}Id`]: chosen.ref.id } : { kind: form.objective, ...(form.near && { near: form.near }),
      ...(form.objective === 'samSite' && form.mediumRange && { sam: 'medium' }) },
    // in close support, our troops are the matter itself
    extras: { fighters: form.fighters, patrols: form.patrols, friendly: form.friendly && form.genre !== 'support', ...posts },
    ...fightOf(form, chosen),
    // without a word of it, the draw gives back the life that the mission had
    ...(life ? { life } : lifeOf(state) && { life: null }),
    // what each card becomes is noted once it is drawn: `withPlaces`
    form: { ...form, flights: form.flights.map(({ placed, ...card }) => card) },
  };
}
