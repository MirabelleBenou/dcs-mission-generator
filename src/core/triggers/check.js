/**
 * What the user must know of the triggers of the mission: what they name and is gone, what no longer fits, what DCS does with them.
 * A condition that names something gone never comes true in the game. In the DCS editor it is worse: it drops the condition when it saves,
 * and a trigger left without any goes off at once.
 */
import { get, list } from '../lua.js';
import { mission } from '../edit.js';
import { brokenCitations } from '../references.js';
import { groupById, groups, zones } from '../views.js';
import { sentencesOf } from './ours.js';
import { placeOf, refsOfValues, zoneOfValues } from './recipes.js';
import { SCRIPTS } from './sentences.js';
import { scriptsOf, warningsOfScript } from './user-scripts.js';

const NEAR_ENOUGH_M = 1;
const AIRCRAFT = ['plane', 'helicopter'];
const distanceOf = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * What must be said of one of our sentences: `[{ code, params, refs }]`.
 * REFERENCE_GONE, ZONE_APART and FLIGHT_CHANGED: the mission changed since; writing the sentence again puts the last two right.
 * ALREADY_THERE: it comes true as soon as the mission starts. NO_ROUTE: the convoy has nowhere to go. The others: what DCS does, or what
 * nobody has measured in it.
 */
export function problemsOf(state, sentence) {
  if (sentence.recipe === SCRIPTS) return [];
  const { values } = sentence,
    gone = refsOfValues(values).filter((ref) => !exists(state, ref));
  if (gone.length) return gone.map(({ field, kind, id }) => ({ code: 'REFERENCE_GONE', params: { field }, refs: [{ kind, id }] }));
  return [...outOfStep(state, sentence), ...ofZone(state, sentence), ...ofGroups(state, sentence)];
}

function exists(state, { kind, id }) {
  if (kind === 'group') return groupById(state, id) !== undefined;
  return kind === 'target' ? state.meta.targets.some((t) => t.id === id) : zones(state).some((zone) => zone.id === id);
}

function outOfStep(state, { values, made, recipe }) {
  const found = [],
    units = recipe === 'flightLanded' ? groupById(state, values.flightId).units.map((unit) => unit.id) : null;
  if (units && String(units) !== String(made.unitIds))
    found.push({ code: 'FLIGHT_CHANGED', params: {}, refs: [{ kind: 'group', id: values.flightId }] });
  const zone = made.zoneId && zones(state).find(({ id }) => id === made.zoneId),
    wanted = zone && zoneOfValues(state, values);
  if (zone && (distanceOf(zone, wanted) > NEAR_ENOUGH_M || Math.abs(zone.radiusM - wanted.radius) > NEAR_ENOUGH_M))
    found.push({ code: 'ZONE_APART', params: { distanceM: distanceOf(zone, wanted) }, refs: [{ kind: 'zone', id: zone.id }] });
  return found;
}

/** Who is in the zone from the start? A group that waits for a trigger is not there. */
function ofZone(state, { values: { flightId, side, distanceM, around, groupId } }) {
  if (!distanceM) return [];
  const middle = placeOf(state, around ?? { kind: 'group', id: groupId });
  const watched = flightId ? [groupById(state, flightId)] : groups(state).filter((g) => g.side === side && AIRCRAFT.includes(g.category));
  const there = watched.filter((g) => !g.lateActivation && g.units.some((unit) => distanceOf(unit, middle) < distanceM));
  return there.length ? [{ code: 'ALREADY_THERE', params: {}, refs: there.map(({ id }) => ({ kind: 'group', id })) }] : [];
}

function ofGroups(state, { recipe, values: { target, groupId, spawnId } }) {
  const say = (code, id, kind = 'group') => ({ code, params: {}, refs: [{ kind, id }] }),
    found = [];
  if (target?.kind === 'target') found.push(say('MAP_OBJECT_UNPROVEN', target.id, 'target'));
  const watched = target?.kind === 'group' ? target.id : recipe === 'reactToLosses' ? groupId : null;
  if (watched && groupById(state, watched).lateActivation) found.push(say('APPEARS_LATER', watched));
  if (watched && groupById(state, watched).players) found.push(say('PLAYERS_COUNT_AS_DEAD', watched));
  if (spawnId && groupById(state, spawnId).players) found.push(say('PLAYERS_APPEAR_LATER', spawnId));
  if (recipe === 'convoyLeaves' && groupById(state, groupId).route.length < 2) found.push(say('NO_ROUTE', groupId));
  return found;
}

/**
 * What the triggers of the file name and that went away since it was opened: `[{ field, kind, id, index }]`. What was broken before stays
 * quiet.
 */
function brokenSince(state, tables) {
  const ours = new Set(sentencesOf(state, tables).flatMap(({ places }) => places)),
    keyOf = ({ kind, id, field }) => `${kind} ${id} ${field}`;
  const ofTriggers = (of) => brokenCitations(of).filter(({ by }) => by.kind === 'trigger');
  const before = new Set(state.archive ? ofTriggers({ ...state, docs: state.archive.docs }).map(keyOf) : []);
  return ofTriggers(state)
    .filter((citation) => !ours.has(citation.by.id) && !before.has(keyOf(citation)))
    .map(({ kind, id, field, by }) => ({ field, kind, id, index: by.id }));
}

/**
 * The checks of the triggers and of the scripts, in the form of `checks.js`; none for what the mission has not got.
 * @param {import('../state.js').State} state
 * @param {{ tables: object }} ctx
 * @returns {{ code: string, ok: boolean, params: object, refs: { kind: string, id: number }[] }[]}
 */
export function checkTriggers(state, { tables }) {
  const sentences = sentencesOf(state, tables).filter(({ recipe }) => recipe !== SCRIPTS),
    scripts = scriptsOf(state, tables);
  const problems = sentences.flatMap((sentence) => problemsOf(state, sentence).map((problem) => ({ triggerId: sentence.id, ...problem }))),
    gone = brokenSince(state, tables),
    ofScripts = scripts.flatMap((script) => warningsOfScript(state, script));
  const checks = [];
  if (sentences.length) checks.push({ code: 'SENTENCES', ok: !problems.length, params: { problems }, refs: refsIn(problems) });
  if (list(get(mission(state), 'trigrules')).length > sentences.flatMap(({ places }) => places).length)
    checks.push({ code: 'FILE_TRIGGERS', ok: !gone.length, params: { gone }, refs: gone.map(({ kind, id }) => ({ kind, id })) });
  if (scripts.length) checks.push({ code: 'SCRIPTS', ok: !ofScripts.length, params: { problems: ofScripts }, refs: [] });
  return checks;
}

function refsIn(problems) {
  return problems.flatMap(({ refs }) => refs);
}

/**
 * The sentences that name these things without the file saying so: « within 8 km of » leaves only a zone in the file. They go on working
 * when the thing goes away, but they no longer say something true. In the form of `referencesTo`.
 */
export function sentencesNaming(state, tables, refs) {
  const wanted = new Set(refs.map(({ kind, id }) => `${kind} ${id}`));
  return sentencesOf(state, tables)
    .filter(({ recipe }) => recipe !== SCRIPTS)
    .flatMap(({ values, places, name }) =>
      ['around', 'at']
        .filter((field) => values[field] && wanted.has(`${values[field].kind} ${values[field].id}`))
        .map((field) => ({ by: { kind: 'trigger', id: places[0], name }, field, breaks: false })),
    );
}
