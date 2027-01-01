/**
 * What the user must know of the triggers of the mission: what they name and is gone, what no longer fits, what DCS does with them.
 * A condition that names something gone never comes true in the game. In the DCS editor it is worse: it drops the condition when it saves,
 * and a trigger left without any goes off at once.
 */
import { get } from '../lua.js';
import { carriages } from '../carriage.js';
import { distance } from '../geo.js';
import { atClock, enoughDownAtS, membersOf } from '../lift-hour.js';
import { entriesOf } from '../entries.js';
import { jobOf } from '../jobs.js';
import { mentions } from '../mentions.js';
import { pointsOf } from '../route.js';
import { Refusal } from '../refusal.js';
import { loadTables } from '../tables.js';
import { isInfantry, toShed } from '../transport.js';
import { groupById, groups, zones } from '../views.js';
import { indexOf } from '../walk.js';
import { arrivalsInStep } from './arrivals.js';
import { ofFight } from './fight-check.js';
import { sentencesOf } from './ours.js';
import { fromZoneOfValues, middleOf, placeOf, refsOfValues, rolls, shortOf, zoneOfValues } from './recipes.js';
import { SCRIPTS } from './sentences.js';
import { scriptsOf, warningsOfScript } from './user-scripts.js';

const NEAR_ENOUGH_M = 1;
const AIRCRAFT = ['plane', 'helicopter'];
const OTHER = { blue: 'red', red: 'blue' };
const refOf = ({ id }) => ({ kind: 'group', id });
const ONLY_NOTED = ['around', 'at']; // the blanks that leave no more than a zone in the file
/** Of whom each is about an enemy of those it speaks to, by the name of the blank. */
const ABOUT_AN_ENEMY = { ambush: 'groupId', threatSwitchedOff: 'groupId', endMission: 'target' };

/**
 * What must be said of one of our sentences: `[{ code, params, refs }]`.
 * REFERENCE_GONE, ZONE_APART and FLIGHT_CHANGED: the mission changed since; writing the sentence again puts the last two right.
 * ZONE_STAYS_BEHIND: what it is about has a way to go, and its zone does not go with it; writing it again puts that right too.
 * ROLLS_LATER: the same, for a group that comes later; nothing can be done. SHIP_UNDER_WAY: a ship goes on with whoever landed on it, and
 * DCS does not see him stop.
 * NOBODY_BRINGS_THEM, NOT_WHERE_IT_COMES and ARRIVES_ELSEWHERE: of men whose arrival is counted, those whom no flight of the AI takes, or
 * who are not where it comes for them, or whom it puts down elsewhere. DOWN_TOO_LATE: by the routes, enough of them are only there after
 * the time limit. ROUTE_MISSES_MEN and ROUTE_MISSES_DROP: the way of the flight does not go by there. NOBODY_IN_THE_TEAM: no transport
 * counts for the sentence of a team.
 * ALREADY_THERE: it comes true as soon as the mission starts, for somebody who is `distanceM` away; at less than `fitsM` it would wait.
 * NO_ROUTE: the convoy has nowhere to go. THERE_AT_ONCE: the group that it makes appear no longer waits for it. FLIGHT_OF_OTHER_SIDE and
 * OWN_SIDE: a group has changed sides since; the message goes to the enemy of the flight, or an ambush waits for its own side; `side` is
 * the one to give the sentence. NAME_TOLD: it names to the players what they must not know. Of « Carry troops »: MEN_CHANGED, its own
 * groups are no longer those that get off, and writing it again puts that right; CARRIED_TWICE, another sentence takes the same men;
 * TOO_HEAVY_WITH_MEN, what must come off: `fuelPct`, the fuel with which it would do; `barePct`, the same without its weapons; `most`, the
 * men that it could take when neither is enough. Those of a fight that waits are in `fight-check.js`. The others: what DCS
 * does, or what nobody has measured in it.
 * @param {object} state
 * @param {import('./sentences.js').Sentence} sentence
 * @param {Untold | null} [untold]
 * @typedef {{ side: 'blue' | 'red', names: string[] }} Untold  the names that the players, who are of this side, must not read
 */
export function problemsOf(state, sentence, untold = null, tables = loadTables()) {
  if (sentence.recipe === SCRIPTS) return [];
  const { values } = sentence,
    gone = refsOfValues(values).filter((ref) => !exists(state, ref));
  if (gone.length) return gone.map(({ field, kind, id }) => ({ code: 'REFERENCE_GONE', params: { field }, refs: [{ kind, id }] }));
  return [
    ...outOfStep(state, sentence),
    ...ofSides(state, sentence),
    ...ofZone(state, sentence),
    ...ofGroups(state, sentence, tables),
    ...ofFight(state, sentence, tables),
    ...ofTroops(state, sentence, tables),
    ...ofArrivals(state, sentence, tables),
    ...ofLimit(state, sentence, tables),
    ...ofWay(state, sentence),
    ...ofLoad(state, sentence),
    ...ofNames(sentence, untold),
  ];
}

function exists(state, { kind, id }) {
  if (kind === 'group') return groupById(state, id) !== undefined;
  return kind === 'target' ? state.meta.targets.some((t) => t.id === id) : zones(state).some((zone) => zone.id === id);
}

const apart = (zone, wanted) => ({
  code: 'ZONE_APART',
  params: { distanceM: distance(zone, wanted) },
  refs: [{ kind: 'zone', id: zone.id }],
});

function outOfStep(state, sentence) {
  const { values, made, recipe } = sentence,
    found = [],
    isListed = ['flightLanded', 'troopsCarried'].includes(recipe) && made.unitIds,
    units = isListed ? groupById(state, values.flightId).units.map((unit) => unit.id) : null;
  if (units && String(units) !== String(made.unitIds))
    found.push({ code: 'FLIGHT_CHANGED', params: {}, refs: [{ kind: 'group', id: values.flightId }] });
  const zone = made.zoneId && zones(state).find(({ id }) => id === made.zoneId),
    wanted = zone && zoneOfValues(state, sentence);
  if (zone && wanted.carrier && wanted.carrier.id !== zone.linkedTo)
    found.push({ code: 'ZONE_STAYS_BEHIND', params: {}, refs: [{ kind: 'zone', id: zone.id }] });
  else if (zone && (distance(zone, wanted) > NEAR_ENOUGH_M || Math.abs(zone.radiusM - wanted.radiusM) > NEAR_ENOUGH_M))
    found.push(apart(zone, wanted));
  const from = made.fromZoneId && zones(state).find(({ id }) => id === made.fromZoneId),
    waits = from && fromZoneOfValues(state, values, made);
  if (from && distance(from, waits) > NEAR_ENOUGH_M) found.push(apart(from, waits));
  return found;
}

/** A group that changes sides takes no sentence with it. */
function ofSides(state, { recipe, values }) {
  const { side, flightId, loadId } = values,
    named = values[ABOUT_AN_ENEMY[recipe]],
    enemyId = named?.kind ? named.kind === 'group' && named.id : named;
  const flight = ['flightLanded', 'troopsCarried', 'loadDelivered'].includes(recipe) && groupById(state, flightId ?? loadId),
    enemy = enemyId && groupById(state, enemyId);
  if (flight && flight.side !== side) return [{ code: 'FLIGHT_OF_OTHER_SIDE', params: { side: flight.side }, refs: [refOf(flight)] }];
  return enemy && enemy.side === side ? [{ code: 'OWN_SIDE', params: { side: OTHER[side] }, refs: [refOf(enemy)] }] : [];
}

/** The blank whose text is read as soon as the mission starts: a menu, the first message. The others show once it has happened. */
const readAtOnce = ({ recipe, values }) => (values.menuText ? 'menuText' : recipe === 'messageAtStart' ? 'text' : null);

/** Is there a text that `untold` would be compared with? On a big mission the names take a while to gather. */
export const hasTextReadAtOnce = ({ state, tables }) => sentencesOf(state, tables).some(readAtOnce);

function ofNames(sentence, untold) {
  const field = readAtOnce(sentence),
    { [field]: text, side } = sentence.values;
  if (!field || side !== untold?.side) return [];
  const name = untold.names.find((one) => mentions(text, one));
  return name ? [{ code: 'NAME_TOLD', params: { field, name }, refs: [] }] : [];
}

/** Who is in the zone from the start? A group that waits for a trigger is not there. */
function ofZone(state, { values: { flightId, flights, aircraft, side, distanceM, around, groupId, loadId, troops } }) {
  if (!distanceM || loadId || troops) return [];
  const middle = placeOf(state, around ?? { kind: 'group', id: groupId });
  const kinds = aircraft ? [aircraft] : AIRCRAFT,
    named = flightId ? [flightId] : flights,
    watched = named ? named.map((id) => groupById(state, id)) : groups(state).filter((g) => g.side === side && kinds.includes(g.category));
  const nearest = (g) => Math.min(...g.units.map((unit) => distance(unit, middle))),
    there = watched.filter((g) => !g.lateActivation && nearest(g) < distanceM);
  if (!there.length) return [];
  const nearestM = Math.min(...there.map(nearest));
  return [{ code: 'ALREADY_THERE', params: { distanceM: nearestM, fitsM: shortOf(nearestM) }, refs: there.map(refOf) }];
}

/** Is it about a group that comes later, and then leaves the place where it came? */
function isLeftLater(state, values) {
  const middle = middleOf(values),
    group = middle?.kind === 'group' && middle.id !== values.spawnId && groupById(state, middle.id);
  return group && group.lateActivation && rolls(group);
}

/** Is somebody to land on a ship that goes somewhere? */
function onShipUnderWay(state, { recipe, values }) {
  const group = recipe === 'flightLanded' && values.around?.kind === 'group' && groupById(state, values.around.id);
  return group && group.category === 'ship' && rolls(group);
}

function ofGroups(state, { recipe, values }, tables) {
  const { groupId, spawnId } = values;
  const say = (code, id) => ({ code, params: {}, refs: [refOf({ id })] }),
    found = [];
  const losses = recipe === 'reactToLosses' ? groupId : null,
    watched = watchedBy({ recipe, values });
  if (losses && groupById(state, losses).lateActivation) found.push(say('APPEARS_LATER', losses));
  if (watched && groupById(state, watched).players) found.push(say('PLAYERS_COUNT_AS_DEAD', watched));
  if (spawnId && !groupById(state, spawnId).lateActivation) found.push(say('THERE_AT_ONCE', spawnId));
  if (spawnId && groupById(state, spawnId).players) found.push(say('PLAYERS_APPEAR_LATER', spawnId));
  if (isLeftLater(state, values)) found.push(say('ROLLS_LATER', middleOf(values).id));
  if (watched && carriersOf(state, tables, watched).length) found.push(say('CARRIED_COUNTS_AS_DEAD', watched));
  if (onShipUnderWay(state, { recipe, values })) found.push(say('SHIP_UNDER_WAY', values.around.id));
  if (recipe === 'convoyLeaves' && groupById(state, groupId).route.length < 2) found.push(say('NO_ROUTE', groupId));
  return found;
}

/** The group whose end a sentence waits for, or undefined. */
function watchedBy({ recipe, values }) {
  if (recipe === 'reactToLosses') return values.groupId;
  return values.target?.kind === 'group' ? values.target.id : undefined;
}

/** The sentences that take this group away as it climbs aboard, and those that wait for its end, without the one of this id. */
const carriersOf = (state, tables, id, but) =>
  sentencesOf(state, tables).filter((one) => one.id !== but && one.recipe === 'troopsCarried' && one.values.troops.includes(id));
const watchersOf = (state, tables, id, but) => sentencesOf(state, tables).filter((one) => one.id !== but && watchedBy(one) === id);

/** How far the crate of a sentence already is from where it is to be delivered, when that is near enough for DCS; else null. */
function deliveredAtM(state, { recipe, values: { loadId, to, distanceM } }) {
  const load = recipe === 'loadDelivered' && groupById(state, loadId),
    farM = load ? distance(load, to) : Infinity;
  return farM < distanceM ? farM : null;
}

/** The groups that this sentence and another one would take for two things: taken aboard by one, destroyed for the other. */
function mistaken({ state, tables }, sentence) {
  const { id, recipe, values } = sentence,
    watched = watchedBy(sentence);
  if (recipe === 'troopsCarried')
    return values.troops.flatMap((group) => watchersOf(state, tables, group, id).map(({ name }) => ({ group, name, why: 'watched' })));
  return watched === undefined ? [] : carriersOf(state, tables, watched, id).map(({ name }) => ({ group: watched, name, why: 'carried' }));
}

/**
 * Refuses what DCS would take for done long before it is: LOAD_ALREADY_THERE, for a crate that stands where it is to be delivered, and
 * CARRIED_COUNTS_AS_DEAD, for a group that one sentence takes aboard while another waits for its end. What a file already says so stays,
 * and can be changed in all the rest: `problemsOf` tells it.
 * @param {import('./sentences.js').Sentence} sentence  as it would be written
 * @param {import('./sentences.js').Sentence | null} old  as it is
 */
export function requireNotDoneYet(ctx, sentence, old) {
  const { state } = ctx;
  const distanceM = deliveredAtM(state, sentence),
    stands = sentence.values.loadId;
  if (distanceM !== null && !(old?.values.loadId === stands && deliveredAtM(state, old) !== null))
    throw new Refusal('LOAD_ALREADY_THERE', { id: stands, distanceM });
  const were = old ? mistaken(ctx, old).map(({ group }) => group) : [],
    wrong = mistaken(ctx, sentence).find(({ group }) => !were.includes(group));
  if (!wrong) return;
  const { group: id, name, why } = wrong;
  throw new Refusal('CARRIED_COUNTS_AS_DEAD', { why, id, group: groupById(state, id).name, sentence: name });
}

const FAR_FROM_PICKUP_M = 500;
const startsDown = (table) => String(get(pointsOf(table)[0], 'type')).startsWith('TakeOff');
const tableOf = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;

/** Does the AI have orders to take this group aboard? */
function waitsForAi(state, id) {
  return pointsOf(tableOf(state, id)).some((point) => entriesOf(point).some((entry) => jobOf(entry, 'vehicle') === 'waitForTransport'));
}

/** The men that a flight carries: where they wait, who they are, what they weigh. */
function ofTroops(state, { recipe, values, made }, tables) {
  if (recipe !== 'troopsCarried') return [];
  const { troops, to, radiusM, manKg, flightId } = values,
    from = fromZoneOfValues(state, values, made),
    flight = groupById(state, flightId),
    all = troops.map((id) => groupById(state, id)),
    found = [];
  const say = (code, refs, params = {}) => found.push({ code, params, refs: refs.map(refOf) });
  const far = all.filter((group) => distance(group, from) > FAR_FROM_PICKUP_M + radiusM),
    strangers = all.filter(({ side }) => side !== flight.side),
    told = all.filter(({ id }) => waitsForAi(state, id)),
    twice = all.filter(({ id }) => carriersOf(state, tables, id).length > 1),
    late = all.filter(({ lateActivation }) => lateActivation),
    riders = all.filter((group) => !isInfantry(tables, group));
  const apartM = distance(from, to),
    men = Math.max(...all.map(({ units }) => units.length));
  if (apartM < 2 * radiusM) say('ZONES_TOUCH', [], { distanceM: apartM });
  if (strangers.length) say('TROOPS_OF_OTHER_SIDE', strangers);
  if (far.length) say('TROOPS_FAR', far, { distanceM: Math.max(...far.map((group) => distance(group, from))) });
  if (told.length) say('WAITS_FOR_AI', told);
  if (twice.length) say('CARRIED_TWICE', twice);
  if (late.length) say('TROOPS_LATER', late);
  if (riders.length) say('NOT_ALL_ON_FOOT', riders);
  if (new Set(all.map(({ units }) => units.length)).size > 1) say('SQUADS_DIFFER', [], { men });
  if (startsDown(tableOf(state, flightId)) && distance(flight, from) < radiusM) say('PARKED_IN_PICKUP', [flight]);
  const heavy = toShed(tables, flight.category, tableOf(state, flightId), men * manKg);
  if (heavy) {
    const { type, overKg, weaponsKg, fuelShare, bareShare, mostKg } = heavy,
      pct = (share) => Math.round(share * 100);
    // the fuel first, which costs nothing; then the weapons with it; and when that is not enough, how many men it would take
    const way =
      fuelShare !== null
        ? { fuelPct: pct(fuelShare) }
        : bareShare !== null
          ? { barePct: pct(bareShare) }
          : { most: Math.max(0, Math.floor(mostKg / manKg)) };
    say('TOO_HEAVY_WITH_MEN', [flight], { type, overKg, weaponsKg, ...way });
  }
  if (made.groupIds && !arrivalsInStep(state, { values, made })) say('MEN_CHANGED', []);
  return found;
}

/** The men whose arrival a sentence counts: somebody has to bring them there, or they go by themselves, and they are not there yet. */
function ofArrivals(state, { recipe, values: { troops, to, distanceM } }, tables) {
  if (recipe !== 'troopsArrived') return [];
  const lifts = carriages(state, tables).filter(({ how }) => how === 'ai');
  return troops.flatMap((id) => {
    const group = groupById(state, id),
      refs = [refOf(group)],
      farM = Math.max(...group.units.map((unit) => distance(unit, to)));
    if (farM < distanceM) return [{ code: 'ALREADY_THERE', params: { distanceM: farM, fitsM: shortOf(farM) }, refs }];
    const lift = lifts.find((one) => one.troops.includes(id));
    if (!lift?.to) return rolls(group) ? [] : [{ code: 'NOBODY_BRINGS_THEM', params: { group: group.name }, refs }];
    const awayM = distance(lift.from, group);
    if (awayM > FAR_FROM_PICKUP_M) return [{ code: 'NOT_WHERE_IT_COMES', params: { group: group.name, distanceM: awayM }, refs }];
    const apartM = distance(lift.to, to);
    return apartM < distanceM ? [] : [{ code: 'ARRIVES_ELSEWHERE', params: { group: group.name, distanceM: apartM }, refs }];
  });
}

/** The hour by which enough groups have to be down, beside that of the routes; and a team that nobody is in any more. */
function ofLimit(state, sentence, tables) {
  const { id, recipe, values } = sentence;
  if (recipe === 'troopsTogether' && !membersOf(state, tables, id).length) return [{ code: 'NOBODY_IN_THE_TEAM', params: {}, refs: [] }];
  const downS = values.beforeS ? enoughDownAtS(state, tables, sentence) : null;
  if (downS === null || downS < values.beforeS) return [];
  return [{ code: 'DOWN_TOO_LATE', params: { downS: atClock(state, downS), limitS: atClock(state, values.beforeS) }, refs: [] }];
}

/** A flight of players with a way goes by the men, and by where they get off: else the crews read two places on their map. */
function ofWay(state, { recipe, values, made }) {
  const flight = recipe === 'troopsCarried' && groupById(state, values.flightId);
  if (!flight || flight.route.length < 3) return [];
  const missed = [['ROUTE_MISSES_MEN', fromZoneOfValues(state, values, made)], ['ROUTE_MISSES_DROP', values.to]];
  return missed.flatMap(([code, place]) => {
    const distanceM = Math.min(...flight.route.map((point) => distance(point, place)));
    return distanceM < OFF_THE_WAY_M ? [] : [{ code, params: { flight: flight.name, distanceM }, refs: [refOf(flight)] }];
  });
}
/** A point of a route that is this close to a place is there for it. */
const OFF_THE_WAY_M = 1000;

/** A load that is there already: DCS counts it as delivered as soon as the mission starts, and nobody has touched it. */
function ofLoad(state, sentence) {
  const distanceM = deliveredAtM(state, sentence);
  return distanceM === null ? [] : [{ code: 'LOAD_ALREADY_THERE', params: { distanceM }, refs: [refOf({ id: sentence.values.loadId })] }];
}

/**
 * What is to be looked at in our sentences, in the form of the checks of the core: `[{ params: { sentenceId, code, … }, refs }]`. What a
 * trigger names and is gone is already among them (NAMED_BUT_GONE); here come only the names that the file does not say.
 * @param {{ state: import('../state.js').State, tables: object, untold?: Untold | null }} ctx
 */
export function sentenceProblems({ state, tables, untold }) {
  const isNew = ({ code, params }) => code !== 'REFERENCE_GONE' || ONLY_NOTED.includes(params.field);
  return sentencesOf(state, tables).flatMap((sentence) =>
    problemsOf(state, sentence, untold, tables)
      .filter(isNew)
      .map(({ code, params, refs }) => ({ params: { sentenceId: sentence.id, code, ...params }, refs })),
  );
}

/** What is to be looked at in the scripts of the user, in the same form. */
export function scriptProblems({ state, tables }) {
  return scriptsOf(state, tables)
    .flatMap((script) => warningsOfScript(state, script))
    .map(({ code, params }) => ({ params: { code, ...params }, refs: [] }));
}

/**
 * The sentences that name these things without the file saying so: « within 8 km of » leaves only a zone in the file. They go on working
 * when the thing goes away, but they no longer say something true. In the form of `referencesTo`.
 */
export function sentencesNaming(state, tables, refs) {
  const wanted = new Set(refs.map(({ kind, id }) => `${kind} ${id}`));
  return sentencesOf(state, tables).flatMap(({ values, places, name }) =>
    ONLY_NOTED.filter((field) => values[field] && wanted.has(`${values[field].kind} ${values[field].id}`)).map((field) => ({
      by: { kind: 'trigger', id: places[0], name },
      field,
      breaks: false,
    })),
  );
}
