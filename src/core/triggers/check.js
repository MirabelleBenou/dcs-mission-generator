/**
 * What the user must know of the triggers of the mission: what they name and is gone, what no longer fits, what DCS does with them.
 * A condition that names something gone never comes true in the game. In the DCS editor it is worse: it drops the condition when it saves,
 * and a trigger left without any goes off at once.
 */
import { distance } from '../geo.js';
import { mentions } from '../mentions.js';
import { groupById, groups, zones } from '../views.js';
import { sentencesOf } from './ours.js';
import { middleOf, placeOf, refsOfValues, rolls, shortOf, zoneOfValues } from './recipes.js';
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
 * ROLLS_LATER: the same, for a group that comes later; nothing can be done.
 * ALREADY_THERE: it comes true as soon as the mission starts, for somebody who is `distanceM` away; at less than `fitsM` it would wait.
 * NO_ROUTE: the convoy has nowhere to go. THERE_AT_ONCE: the group that it makes appear no longer waits for it. FLIGHT_OF_OTHER_SIDE and
 * OWN_SIDE: a group has changed sides since; the message goes to the enemy of the flight, or an ambush waits for its own side; `side` is
 * the one to give the sentence. NAME_TOLD: it names to the players what they must not know. The others: what DCS does, or what nobody has
 * measured in it.
 * @param {object} state
 * @param {import('./sentences.js').Sentence} sentence
 * @param {Untold | null} [untold]
 * @typedef {{ side: 'blue' | 'red', names: string[] }} Untold  the names that the players, who are of this side, must not read
 */
export function problemsOf(state, sentence, untold = null) {
  if (sentence.recipe === SCRIPTS) return [];
  const { values } = sentence,
    gone = refsOfValues(values).filter((ref) => !exists(state, ref));
  if (gone.length) return gone.map(({ field, kind, id }) => ({ code: 'REFERENCE_GONE', params: { field }, refs: [{ kind, id }] }));
  return [
    ...outOfStep(state, sentence),
    ...ofSides(state, sentence),
    ...ofZone(state, sentence),
    ...ofGroups(state, sentence),
    ...ofNames(sentence, untold),
  ];
}

function exists(state, { kind, id }) {
  if (kind === 'group') return groupById(state, id) !== undefined;
  return kind === 'target' ? state.meta.targets.some((t) => t.id === id) : zones(state).some((zone) => zone.id === id);
}

function outOfStep(state, sentence) {
  const { values, made, recipe } = sentence,
    found = [],
    units = recipe === 'flightLanded' ? groupById(state, values.flightId).units.map((unit) => unit.id) : null;
  if (units && String(units) !== String(made.unitIds))
    found.push({ code: 'FLIGHT_CHANGED', params: {}, refs: [{ kind: 'group', id: values.flightId }] });
  const zone = made.zoneId && zones(state).find(({ id }) => id === made.zoneId),
    wanted = zone && zoneOfValues(state, sentence);
  if (zone && wanted.carrier && wanted.carrier.id !== zone.linkedTo)
    found.push({ code: 'ZONE_STAYS_BEHIND', params: {}, refs: [{ kind: 'zone', id: zone.id }] });
  else if (zone && (distance(zone, wanted) > NEAR_ENOUGH_M || Math.abs(zone.radiusM - wanted.radiusM) > NEAR_ENOUGH_M))
    found.push({ code: 'ZONE_APART', params: { distanceM: distance(zone, wanted) }, refs: [{ kind: 'zone', id: zone.id }] });
  return found;
}

/** A group that changes sides takes no sentence with it. */
function ofSides(state, { recipe, values }) {
  const { side, flightId } = values,
    named = values[ABOUT_AN_ENEMY[recipe]],
    enemyId = named?.kind ? named.kind === 'group' && named.id : named;
  const flight = recipe === 'flightLanded' && groupById(state, flightId),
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
function ofZone(state, { values: { flightId, aircraft, side, distanceM, around, groupId } }) {
  if (!distanceM) return [];
  const middle = placeOf(state, around ?? { kind: 'group', id: groupId });
  const kinds = aircraft ? [aircraft] : AIRCRAFT,
    watched = flightId ? [groupById(state, flightId)] : groups(state).filter((g) => g.side === side && kinds.includes(g.category));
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

function ofGroups(state, { recipe, values }) {
  const { target, groupId, spawnId } = values;
  const say = (code, id) => ({ code, params: {}, refs: [refOf({ id })] }),
    found = [];
  const losses = recipe === 'reactToLosses' ? groupId : null,
    watched = target?.kind === 'group' ? target.id : losses;
  if (losses && groupById(state, losses).lateActivation) found.push(say('APPEARS_LATER', losses));
  if (watched && groupById(state, watched).players) found.push(say('PLAYERS_COUNT_AS_DEAD', watched));
  if (spawnId && !groupById(state, spawnId).lateActivation) found.push(say('THERE_AT_ONCE', spawnId));
  if (spawnId && groupById(state, spawnId).players) found.push(say('PLAYERS_APPEAR_LATER', spawnId));
  if (isLeftLater(state, values)) found.push(say('ROLLS_LATER', middleOf(values).id));
  if (recipe === 'convoyLeaves' && groupById(state, groupId).route.length < 2) found.push(say('NO_ROUTE', groupId));
  return found;
}

/**
 * What is to be looked at in our sentences, in the form of the checks of the core: `[{ params: { sentenceId, code, … }, refs }]`. What a
 * trigger names and is gone is already among them (NAMED_BUT_GONE); here come only the names that the file does not say.
 * @param {{ state: import('../state.js').State, tables: object, untold?: Untold | null }} ctx
 */
export function sentenceProblems({ state, tables, untold }) {
  const isNew = ({ code, params }) => code !== 'REFERENCE_GONE' || ONLY_NOTED.includes(params.field);
  return sentencesOf(state, tables).flatMap((sentence) =>
    problemsOf(state, sentence, untold)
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
