/**
 * The operations, by name: the only way to change a mission. The screen, the generator and, later, a language model all come through here.
 */
import { problemWith } from '../schema.js';
import { asUntouched } from '../edit.js';
import { followObjective } from '../follow.js';
import { followPads } from '../landings.js';
import { followShips } from '../decks.js';
import { followRescues } from '../rescue.js';
import { followLinks } from '../datalink.js';
import { keepInStep } from '../triggers/in_step.js';
import { requireHeld } from '../locks.js';
import { holdHours, withRoom } from '../team-hours.js';
import { requireWritable } from '../foreign.js';
import { airbaseSides, groupById } from '../views.js';
import { indexOf } from '../walk.js';
import { Refusal } from '../refusal.js';
import { inTheWayOf, strangersOfLife } from '../life.js';
import { inTheWayAboard } from '../life-aboard.js';
import { NAME, YES_NO, defineOp, fields } from './define.js';
import { addGroup, addShips, addStatic, placeTemplate } from './add.js';
import { setRescue, setShip, turnIntoWind } from './ships.js';
import { addFlight } from './flight.js';
import { setPayload, setTask } from './payload.js';
import { addTask, changeTask, moveTask, removeTask, setAiOption } from './jobs.js';
import { listEquipment, setAircraftOptions, setRadio } from './equipment.js';
import { addEscort, addSupport, setSupport } from './support.js';
import { setRefuelling } from './refuel.js';
import { setStart } from './start.js';
import { addFarp, setPadTrucks } from './farp.js';
import { placeEnsemble } from './ensembles.js';
import { setAirbase } from './airbases.js';
import { duplicateObjects } from './copy.js';
import { moveObjects } from './place.js';
import { arrangeUnits, rotateObjects } from './turn.js';
import { deleteObjects } from './remove.js';
import { lockGroups, setGroup } from './groups.js';
import { copySettings } from './settings.js';
import { changeSide, changeSides } from './sides.js';
import { addUnit, setFlightType, setGroupType, setUnit } from './units.js';
import { addWaypoint, deleteWaypoint, moveWaypoint, setRoadMode, setRoute, setWaypoint } from './waypoints.js';
import { addTarget, addZone, setObjective, setTarget, setZone } from './zones.js';
import { setDrawings, showDrawings, writeDrawings } from './drawings.js';
import { setBriefingMaps } from './maps.js';
import { newMission, setBriefing, setBriefingLine, setCountrySide, setDateTime, setEvent, setGenerator } from './frame.js';
import { setLifeWith } from './life.js';
import { setWeather } from './weather.js';
import { restoreGroup } from './restore.js';
import { checkMission, describeMission, findReferences, getObject, listAirbases, listObjects, listStands, listTypes } from './read.js';
import { setTeamHour } from './team.js';
import { TRANSPORT_OPS } from './transport.js';
import { TRIGGER_OPS } from './triggers.js';

const RE_EARLIER = /^\$(\d+)\.([\w.]+)$/;

const applyBatch = defineOp({
  name: 'apply_batch',
  summary: 'Runs a list of operations: all of them, or none. One step of undo.',
  input: fields({ label: NAME, operations: { type: 'array', items: fields({ op: NAME, input: { type: 'object' } }) }, 'dryRun?': YES_NO }),
  refuses: [
    { code: 'OPERATION_FAILED', when: 'an operation refuses: `index`, `op`, and its own `code` and `params`; nothing is changed' },
    { code: 'NESTED_BATCH', when: 'a batch inside a batch' },
    { code: 'NOT_IN_A_BATCH', when: 'an operation that takes another mission' },
  ],
  returns: { results: 'what each operation returned', diff: 'the ids of the groups added, changed and removed' },
  run(ctx, { operations, dryRun = false }) {
    const { state, changed, warnings, results } = runAll(ctx, operations);
    return {
      state: dryRun ? ctx.state : state,
      changed: dryRun ? [] : distinct(changed),
      warnings,
      results,
      diff: diffOf(ctx.state, state),
    };
  },
});

/**
 * Operations one after the other, each on what the last one gave. `$0` in an input is the first of them. `put` runs some of them its own
 * way: it gives what the operation does, or null for the others.
 */
function runAll(ctx, operations, put = () => null) {
  const results = [],
    changed = [],
    warnings = [];
  let { state } = ctx;
  operations.forEach(({ op, input }, index) => {
    if (op === 'apply_batch') throw new Refusal('NESTED_BATCH', { index });
    if (registry.get(op)?.kind === 'file') throw new Refusal('NOT_IN_A_BATCH', { index, op });
    const now = { ...ctx, state };
    const done = attempt(() => {
      // the pieces of a life count from the first of them, not from that of the batch
      const ready = op === 'set_life' ? input : withEarlier(input, results);
      return put(now, op, ready) ?? runOperation(now, op, ready);
    }, { index, op });
    const { state: next, changed: refs, warnings: said = [], ...returned } = done;
    state = next;
    changed.push(...refs);
    warnings.push(...said);
    results.push(returned);
  });
  return { state, changed, warnings, results };
}

const setLife = setLifeWith(runAll);

function attempt(run, where) {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof Refusal) || error.code === 'NESTED_BATCH') throw error;
    throw new Refusal('OPERATION_FAILED', { ...where, code: error.code, params: error.params });
  }
}

/**
 * The input with every text `$0.groupId` replaced by what the first operation returned under that name; `$0.unitIds.1` is the second of a
 * list.
 */
export function withEarlier(value, results) {
  if (Array.isArray(value)) return value.map((item) => withEarlier(item, results));
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withEarlier(v, results)]));
  const [, index, path] = (typeof value === 'string' && RE_EARLIER.exec(value)) || [];
  if (index === undefined) return value;
  const found = path
    .split('.')
    .reduce((from, key) => (from !== null && typeof from === 'object' && Object.hasOwn(from, key) ? from[key] : undefined), results[index]);
  if (found === undefined) throw new Refusal('BAD_VALUE', { field: value, allowed: Object.keys(results[index] ?? {}) });
  return found;
}

function distinct(refs) {
  return [...new Map(refs.map((ref) => [`${ref.kind} ${ref.id}`, ref])).values()];
}

/** The ids of the groups that one state has and the other has not, and of those that changed in between. */
export function diffOf(before, after) {
  const [old, now] = [before, after].map((state) => indexOf(state.docs.mission.root)),
    byTable = new Map(old.all.map((placement) => [placement.table, placement]));
  const changed = ({ id, table, side, countryId }) => {
    const was = byTable.get(table);
    return was?.side !== side || was.countryId !== countryId || before.meta.groups[id] !== after.meta.groups[id];
  };
  const ids = (placements) => placements.map(({ id }) => id);
  return {
    added: ids(now.all.filter(({ id }) => !old.groups.has(id))),
    changed: ids(now.all.filter((placement) => old.groups.has(placement.id) && changed(placement))),
    removed: ids(old.all.filter(({ id }) => !now.groups.has(id))),
  };
}

const registry = new Map(
  [
    newMission,
    describeMission,
    listObjects,
    getObject,
    findReferences,
    listTypes,
    listAirbases,
    listStands,
    listEquipment,
    checkMission,
    addGroup,
    addFlight,
    addShips,
    addStatic,
    addFarp,
    setPadTrucks,
    placeTemplate,
    placeEnsemble,
    duplicateObjects,
    moveObjects,
    rotateObjects,
    arrangeUnits,
    deleteObjects,
    changeSide,
    changeSides,
    setGroup,
    lockGroups,
    copySettings,
    restoreGroup,
    addUnit,
    setUnit,
    setFlightType,
    setGroupType,
    setPayload,
    setTask,
    addTask,
    changeTask,
    moveTask,
    removeTask,
    setAiOption,
    setRadio,
    setAircraftOptions,
    setShip,
    setRescue,
    turnIntoWind,
    addSupport,
    setSupport,
    addEscort,
    setRefuelling,
    setStart,
    setRoute,
    addWaypoint,
    moveWaypoint,
    setWaypoint,
    deleteWaypoint,
    setRoadMode,
    setTeamHour,
    addZone,
    setZone,
    addTarget,
    setTarget,
    setObjective,
    setAirbase,
    setDateTime,
    setWeather,
    setCountrySide,
    setBriefing,
    setBriefingLine,
    setBriefingMaps,
    setGenerator,
    setLife,
    setEvent,
    setDrawings,
    showDrawings,
    writeDrawings,
    applyBatch,
    ...TRANSPORT_OPS,
    ...TRIGGER_OPS,
  ].map((op) => [op.name, op]),
);

const NOTHING = { changed: [], warnings: [] };

/** What goes with the pads and the ships that moved: the flights that use them, what is on a deck, the helicopter that guards it. */
function aboard(ctx, { state, changed }) {
  const onPads = followPads(ctx, state, changed);
  if (!changed) return onPads;
  const onShips = followShips(ctx, ctx.state, onPads.state),
    guards = followRescues(ctx, ctx.state, onShips.state);
  return { state: guards.state, landing: distinct([...onPads.landing, ...onShips.followed, ...guards.followed]) };
}

/**
 * Whatever an operation did to the objective, to a pad or to a ship, the flights that were going to it follow, and the sentences that carry
 * something say what the mission has become. Each operation of a batch has its own.
 */
function withFollowers(ctx, op, result) {
  const followed = withMoves(ctx, op, result),
    { state, changed } = keepInStep(ctx, ctx.state, followLinks(ctx.state, followed.state));
  return state === followed.state ? followed : { ...followed, state, changed: distinct([...followed.changed, ...changed]) };
}

/** What gave life to a stand, or to a deck, makes way for the aircraft that uses it. */
function withRoomMade(ctx, result) {
  const { state: now, changed } = result, isSame = now === ctx.state || !changed;
  const ashore = isSame ? [] : inTheWayOf(now, changed), aboard = isSame ? [] : inTheWayAboard(ctx.state, now, changed, ctx.tables);
  const isHanded = ({ kind, id }) => kind === 'airbase' && airbaseSides(now)[id] !== airbaseSides(ctx.state)[id];
  const handed = isSame ? [] : changed.filter(isHanded);
  const strangers = handed.flatMap(({ id }) => strangersOfLife(now, ctx.terrain, id));
  const ids = [...new Set([...ashore, ...aboard, ...strangers])];
  if (!ids.length) return result;
  const refs = ids.map((id) => ({ kind: 'group', id })),
    { state } = deleteObjects.run({ ...ctx, state: result.state }, { refs, evenIfReferenced: true });
  const said = [['LIFE_MADE_WAY', ids.length - aboard.length - strangers.length], ['LIFE_LEFT_DECK', aboard.length],
    ['LIFE_CHANGED_SIDE', strangers.length]].filter(([, n]) => n > 0);
  return { ...result, state, warnings: [...result.warnings, ...said.map(([code, n]) => ({ code, params: { n }, refs: [] }))] };
}

function withMoves(ctx, op, asked) {
  const result = withRoomMade(ctx, asked);
  const { state: landed, landing } = result.state === ctx.state ? { ...result, landing: [] } : aboard(ctx, result),
    { state, followed } = followObjective(ctx, ctx.state, landed, result.changed),
    flights = followed.map(({ groupId }) => ({ kind: 'group', id: groupId }));
  if (!followed.length && !landing.length && !op.returns?.followed) return result;
  const said = followed.length || op.returns?.followed ? { followed } : {};
  return { ...result, state, changed: [...result.changed, ...landing, ...flights], ...said };
}

/** What is refused because of an hour: it may be one of ours. */
const OF_HOURS = ['UNREACHABLE_TIME', 'SPEED_AND_TIME'];

/** One operation with all that follows from it. The hours of who puts by batch are his: he counted them himself. */
function single(ctx, op, asked, touch) {
  const run = (from) => withFollowers(from, op, { ...NOTHING, state: from.state, ...op.run(from, asked) });
  const isWatched = touch && op.kind === 'write' && op !== setTeamHour;
  const settled = (result, freed = null) => {
    const state = isWatched ? holdHours(ctx, ctx.state, result.state, result.changed, { asked, freed }) : result.state;
    if (!state || state === result.state) return state && result;
    return { ...result, state, ...(result.route && { route: groupById(state, asked.groupId).route }) };
  };
  try {
    return settled(run(ctx));
  } catch (error) {
    const isLate = isWatched && error instanceof Refusal && OF_HOURS.includes(error.code),
      free = isLate ? withRoom(ctx, asked) : null,
      result = free && settled(run({ ...ctx, state: free }), asked.groupId);
    if (!result) throw error;
    return result;
  }
}

/** Every operation: `{ name, kind, summary, input, refuses, returns }`, as plain JSON. */
export function listOperations() {
  return [...registry.values()].map(({ run, ...said }) => said);
}

/**
 * Runs one operation. Its input is checked against its schema: an unknown field is refused, never ignored.
 * @param {import('./define.js').Context} ctx
 * @param {string} name
 * @param {object} input
 * @returns {{ state: object, changed: object[], warnings: object[] }}  with the other values that the operation returns
 */
export function runOperation(ctx, name, input) {
  const op = registry.get(name);
  if (!op) throw new Refusal('UNKNOWN_OPERATION', { op: name });
  const problem = problemWith(op.input, input);
  if (problem) throw new Refusal(problem.code, problem.params);
  const { touch = true, ...asked } = input,
    result = name === 'apply_batch' ? op.run(ctx, asked) : single(ctx, op, asked, touch);
  requireWritable(ctx.state, result.state, asked);
  if (op.kind === 'write' && name !== 'apply_batch') requireHeld(ctx.state, result.state);
  return touch ? result : { ...result, state: asUntouched(ctx.state, result.state) };
}
