/** Radar aircraft and tankers: put in their circuit in one go, and changed there; the fighters that protect them. */
import { fromJS, get, list, relist, setIn } from '../lua.js';
import { asUntouched, findGroup, freeName, saveGroup, usedNames } from '../edit.js';
import { command, deedOf, entriesOf, withEntries, withParams } from '../entries.js';
import { distance, headingTo, offset } from '../geo.js';
import { loadoutsOf } from '../loadouts.js';
import { isShut, roleOptions } from '../roles.js';
import { circuitOf, commandAt, hasTacan, indicatedKt, postOf, supportKind, supportOf } from '../support.js';
import { USUAL_LENGTH_M, freeMhz, freeTacan, otherEnd, usualLevel } from '../support-place.js';
import { countryHas, countryInfo, typeInfo } from '../tables.js';
import { PATROL_TYPES } from '../patrols.js';
import { freeLink } from '../tasks.js';
import { clock, countriesOfSides, groupById, tasksAt } from '../views.js';
import { Refusal } from '../refusal.js';
import { FORMS } from './job-forms.js';
import { DEGREES, ID, META, METRES, NAME, POINT, REFUSALS, SECONDS, SIDE, YES_NO, defineOp, fields } from './define.js';
import { LANDS } from '../route.js';
import { addFlight } from './flight.js';
import { setGroup } from './groups.js';
import { addTask, changeTask } from './jobs.js';
import { setStart } from './start.js';
import { setFlightType } from './units.js';
import { addWaypoint, moveWaypoint, setWaypoint } from './waypoints.js';

/** It starts this far before its circuit, on its axis: it is there as the mission starts, and turns no corner. */
const LEAD_M = 5000;
const SHORTEST_M = 5000,
  LONGEST_M = 400000;
const STARTS = ['air', 'parkingCold', 'parkingHot', 'runway'];
const LENGTH = { type: 'number', minimum: SHORTEST_M, maximum: LONGEST_M };
const SPEED = { type: 'number', minimum: 100, maximum: 1500 };
const TACAN = { ...FORMS.tacan.params, type: ['object', 'null'] };
const NOT_SUPPORT = { code: 'NOT_A_SUPPORT', 
  when: 'the flight is neither a radar aircraft nor a tanker; for a type, `types` gives those that are' };
const NO_TACAN = { code: 'NO_BEACON', when: 'the aircraft has no beacon for others to find it' };
const CLOSE_ENDS = { code: 'ENDS_TOO_CLOSE', when: 'the two ends of the circuit are closer than `minimumM`' };

/** Runs operations one after the other, each on what the one before made, and keeps what they say. */
function chain(ctx) {
  const said = { state: ctx.state, warnings: [] };
  return {
    said,
    does(op, input) {
      const result = op.run({ ...ctx, state: said.state }, input);
      said.state = result.state;
      said.warnings.push(...(result.warnings ?? []));
      return result;
    },
  };
}

function requireEnds(from, to) {
  if (distance(from, to) < SHORTEST_M) throw new Refusal('ENDS_TOO_CLOSE', { minimumM: SHORTEST_M });
}

/** Before the first end, or a little way past it where the map stops. */
function leadOf({ terrain }, from, to) {
  const heading = headingTo(from, to),
    before = offset(from, heading + 180, LEAD_M);
  return terrain?.ground(before) === 'outside' ? offset(from, heading, LEAD_M / 2) : before;
}

/** « TEX » for « Texaco11 »: what a crew reads beside the channel. Where a callsign is a number, that of the DCS editor. */
function sigleOf(group) {
  const letters = /^[A-Za-z]{3}/.exec(group.units[0].callsign ?? '')?.[0];
  return letters ? letters.toUpperCase() : 'TKR';
}

// ---------------------------------------------------------------- the commands

/** The state with another list of entries at a point of a flight. */
function savedEntries(state, groupId, index, change) {
  const placement = findGroup(state, groupId),
    way = ['route', 'points'],
    points = list(get(placement.table, ...way)),
    point = withEntries(points[index], change(entriesOf(points[index])), groupId);
  return saveGroup(state, placement, setIn(placement.table, way, relist(get(placement.table, ...way), points.with(index, point))));
}

/** The beacon, as the DCS editor has it: where it is already, else at the start; null puts it out. */
function withTacan(ctx, groupId, said) {
  const placement = findGroup(ctx.state, groupId),
    type = get(placement.table, 'units', 1, 'type'),
    found = commandAt(ctx.state, groupId, 'ActivateBeacon');
  if (said === null) return found ? savedEntries(ctx.state, groupId, found.index, (entries) => entries.toSpliced(found.at, 1)) : ctx.state;
  if (!hasTacan(ctx.tables, type)) throw new Refusal('NO_BEACON', { type });
  const old = found && deedOf(entriesOf(get(placement.table, 'route', 'points', found.index + 1))[found.at]).params,
    callsign = said.callsign ?? get(old, 'callsign') ?? sigleOf(groupById(ctx.state, groupId)),
    params = FORMS.tacan.make({ ctx, placement }, { ...said, callsign });
  const made = fromJS({ number: 1, auto: false, enabled: true, ...command('ActivateBeacon', params) });
  return savedEntries(ctx.state, groupId, found?.index ?? 0, (entries) =>
    (found ? entries.with(found.at, withParams(entries[found.at], params)) : [...entries, made]));
}

/** The data link: switched on or off where it is told, else told at the start. */
function withLink({ state }, groupId, on) {
  const found = commandAt(state, groupId, 'EPLRS');
  const switched = (entries) => entries.with(found.at, withParams(entries[found.at], { value: on }));
  if (found) return savedEntries(state, groupId, found.index, switched);
  if (!on) return state;
  const made = command('EPLRS', { value: true, groupId: freeLink(state, true, groupId) });
  return savedEntries(state, groupId, 0, (entries) => [...entries, fromJS({ number: 1, auto: false, enabled: true, ...made })]);
}

// ---------------------------------------------------------------- one more

export const addSupport = defineOp({
  name: 'add_support',
  summary:
    'Puts a radar aircraft or a tanker in its circuit between two places: there as the mission starts, or on its way from an airfield. ' +
    'What is not given is the usual of its type; its frequency and its TACAN are free ones.',
  input: fields({
    side: SIDE,
    country: NAME,
    type: NAME,
    from: POINT,
    'to?': POINT,
    'altM?': METRES,
    'speedKmh?': SPEED,
    'start?': { enum: STARTS },
    'airbaseId?': ID,
    'startS?': SECONDS,
    'name?': NAME,
    'callsign?': NAME,
    'frequencyMhz?': { type: 'number', minimum: 0.1, maximum: 1000 },
    'modulation?': { enum: ['AM', 'FM'] },
    'tacan?': TACAN,
    'meta?': META,
  }),
  refuses: [
    REFUSALS.unknownType,
    REFUSALS.unknownCountry,
    REFUSALS.notInCountry,
    REFUSALS.otherSide,
    REFUSALS.nameTaken,
    REFUSALS.outside,
    REFUSALS.notFound,
    NOT_SUPPORT,
    NO_TACAN,
    CLOSE_ENDS,
    { code: 'NEED_AIRBASE', when: 'a start on the ground without an airfield' },
    { code: 'NO_STAND', when: 'the airfield has no stand left that is large enough' },
    { code: 'NO_TERRAIN_DATA', when: 'an airfield, and nobody knows where its stands are' },
    { code: 'AIRBASE_NOT_FRIENDLY', when: 'the airfield belongs to the other side' },
    { code: 'BAD_CALLSIGN', when: 'the flights of this country do not have such a callsign' },
  ],
  returns: { groupId: 'id of the flight', support: 'what it is now, as `supportOf` reads it' },
  run(ctx, { side, country, type, from, to = otherEnd(ctx, { side, from }), altM, speedKmh, start = 'air', airbaseId, frequencyMhz,
    modulation = 'AM', tacan, ...more }) {
    const { tables } = ctx,
      post = postOf(tables, type);
    if (!post) {
      if (!typeInfo(tables, 'plane', type)) throw new Refusal('UNKNOWN_TYPE', { type });
      throw new Refusal('NOT_A_SUPPORT', { type, types: Object.keys(tables.airSupport.posts) });
    }
    requireEnds(from, to);
    if (start !== 'air' && airbaseId === undefined) throw new Refusal('NEED_AIRBASE', { start });
    if (tacan && !hasTacan(tables, type)) throw new Refusal('NO_BEACON', { type });
    const usual = usualLevel(tables, type),
      level = { altM: altM ?? usual.altM, speedKmh: speedKmh ?? usual.speedKmh },
      where = start === 'air' ? { pos: leadOf(ctx, from, to) } : { airbaseId };
    const mhz = frequencyMhz ?? freeMhz(ctx),
      channel = tacan === undefined && hasTacan(tables, type) ? freeTacan(ctx) : (tacan ?? null);
    const run = chain(ctx);
    const { groupId, changed } = run.does(addFlight, { side, country, type, count: 1, player: false, start, ...where, role: post.role,
      route: [from, to].map((pos) => ({ pos, ...level, altRef: 'MSL' })), ...more });
    run.does(addTask, { groupId, index: 1, task: 'orbit', params: { pattern: 'raceTrack', ...level } });
    run.does(setGroup, { groupId, frequencyMhz: mhz, modulation });
    const named = channel && { callsign: sigleOf(groupById(run.said.state, groupId)), ...channel },
      made = withTacan({ ...ctx, state: run.said.state }, groupId, named),
      // what it took to make it is no hand on it: the next draw takes that of a draw away
      state = more.meta?.source === 'generated' ? asUntouched(ctx.state, made) : made;
    return { state, changed, warnings: run.said.warnings, groupId, support: supportOf({ state, tables }, groupById(state, groupId)) };
  },
});

// ---------------------------------------------------------------- another circuit

/** The ends that are wanted: those that are given, else the same middle with another axis or another length. */
function endsOf(ctx, side, circuit, { from, to, headingDeg, lengthM }) {
  const start = from ?? circuit.from,
    isTurned = headingDeg !== undefined || lengthM !== undefined;
  if (!isTurned || from || to) return { from: start, to: to ?? circuit.to };
  if (!circuit.to) return { from: start, to: headingDeg === undefined ? otherEnd(ctx, { side, from: start, lengthM })
    : offset(start, headingDeg, lengthM ?? USUAL_LENGTH_M) };
  const half = (lengthM ?? circuit.lengthM) / 2,
    middle = offset(circuit.from, circuit.headingDeg, circuit.lengthM / 2),
    heading = headingDeg ?? circuit.headingDeg;
  return { from: offset(middle, heading + 180, half), to: offset(middle, heading, half) };
}

const isAt = (point, place) => distance(point, place) < 1;

/** A flight that only passes goes round the last point that it does not land at. */
function goRound(run, { id, route }) {
  const index = Math.max(0, route.findLastIndex(({ type }) => !LANDS.includes(type)));
  run.does(addTask, { groupId: id, index, task: 'orbit', params: { pattern: 'circle', altM: Math.max(route[index].altM, 1) } });
}

/** Moves the points of the circuit; the start of a flight that is put in the air just before it goes along. */
function moveCircuit(run, groupId, before, ends) {
  const { index } = before,
    { from, to } = ends;
  const route = () => groupById(run.said.state, groupId).route,
    [start] = route(),
    isInAir = start.type === 'turningPoint',
    leads = isInAir && index === 1 && distance(start, before.from) <= 2 * LEAD_M,
    put = (at, place) => !isAt(route()[at], place) && run.does(moveWaypoint, { groupId, index: at, to: place });
  if (index > 0) put(index, from);
  else if (!isAt(start, from)) {
    // the start of a flight takes its whole route along, but when it is told to start elsewhere
    if (isInAir && route().length > 1) run.does(setStart, { groupId, start: 'air', pos: from });
    else run.does(moveWaypoint, { groupId, index: 0, to: from });
  }
  if (to && before.to) put(index + 1, to);
  if (to && !before.to) {
    const { altM, speedKmh } = before;
    run.does(addWaypoint, { groupId, afterIndex: index, point: { pos: to, altM, altRef: 'MSL', speedKmh } });
  }
  if (leads && to) run.does(setStart, { groupId, start: 'air', pos: run.leadOf(from, to) });
}

const orbitAt = (state, groupId, index) => tasksAt(state, groupId, index).findIndex(({ task, enabled }) => task === 'orbit' && enabled);

export const setSupport = defineOp({
  name: 'set_support',
  touches: true,
  summary:
    'Changes the circuit of a radar aircraft or of a tanker, its type, its TACAN or its data link; what is not given stays. A new axis ' +
    'or length keeps the middle of the circuit; a circle that is given a length becomes an oval.',
  input: fields({
    groupId: ID,
    'type?': NAME,
    'from?': POINT,
    'to?': POINT,
    'headingDeg?': DEGREES,
    'lengthM?': LENGTH,
    'altM?': METRES,
    'speedKmh?': SPEED,
    'tacan?': TACAN,
    'dataLink?': YES_NO,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.unknownType,
    REFUSALS.notInCountry,
    REFUSALS.outside,
    NOT_SUPPORT,
    NO_TACAN,
    CLOSE_ENDS,
    { code: 'NO_CIRCUIT', when: 'the flight goes round along more than two points: they are moved one by one' },
  ],
  returns: { support: 'what it is now, as `supportOf` reads it' },
  run(ctx, { groupId, type, tacan, dataLink, altM, speedKmh, ...where }) {
    const { tables } = ctx,
      group = groupById(ctx.state, findGroup(ctx.state, groupId).id);
    if (!supportKind(ctx.state, group)) throw new Refusal('NOT_A_SUPPORT', { groupId, type: group.units[0]?.type ?? null });
    const run = chain(ctx);
    run.leadOf = (from, to) => leadOf(ctx, from, to);
    const now = () => ({ ...ctx, state: run.said.state }),
      old = supportOf(ctx, group);
    let level = { ...(altM !== undefined && { altM }), ...(speedKmh !== undefined && { speedKmh }) };
    if (type !== undefined && type !== old.type) {
      if (typeInfo(tables, 'plane', type) && !postOf(tables, type))
        throw new Refusal('NOT_A_SUPPORT', { type, types: Object.keys(tables.airSupport.posts) });
      run.does(setFlightType, { groupId, type });
      // it keeps its channel, unless the new type has no beacon to put on it
      if (old.tacan) run.said.state = withTacan(now(), groupId, hasTacan(tables, type) ? old.tacan : null);
      if (old.circuit) level = levelHeld(tables, type, old.circuit, level);
    }
    const isMoved = Object.keys(where).length > 0,
      isLevelled = () => Object.values(level).some((value) => value !== undefined);
    if ((isMoved || isLevelled()) && !old.circuit) {
      goRound(run, group);
      const { circuit } = supportOf(now(), groupById(run.said.state, groupId));
      level = levelHeld(tables, type ?? old.type, circuit, level);
    }
    if (isMoved) {
      const circuit = old.circuit ?? circuitOf(run.said.state, groupById(run.said.state, groupId));
      if (circuit.pattern === 'loop' && !circuit.to) throw new Refusal('NO_CIRCUIT', { groupId });
      const ends = endsOf(ctx, group.side, circuit, where);
      if (ends.to) requireEnds(ends.from, ends.to);
      moveCircuit(run, groupId, circuit, ends);
      if (ends.to && circuit.pattern === 'circle')
        run.does(changeTask, { groupId, index: circuit.index, taskIndex: orbitAt(run.said.state, groupId, circuit.index),
          params: { pattern: 'raceTrack' } });
    }
    if (isLevelled()) setLevel(run, groupId, level);
    if (tacan !== undefined) run.said.state = withTacan(now(), groupId, tacan);
    if (dataLink !== undefined) run.said.state = withLink(now(), groupId, dataLink);
    const { state, warnings } = run.said,
      changed = state === ctx.state ? [] : [{ kind: 'group', id: groupId }];
    return { state, changed, warnings, support: supportOf({ state, tables }, groupById(state, groupId)) };
  },
});

/** Does this type hold the height and the speed of a circuit? */
function holds({ hold: [low, high], topM, maxKmh }, { altM, speedKmh }) {
  const knots = indicatedKt(speedKmh, altM);
  return altM <= topM && speedKmh <= maxKmh && knots >= low && knots <= high;
}

/** What is asked of its height and of its speed; what is not is the usual of the type, when it does not hold those of the circuit. */
function levelHeld(tables, type, circuit, asked) {
  const post = postOf(tables, type);
  return !post || holds(post, circuit) ? asked : { ...usualLevel(tables, type), ...asked };
}

/** The height and the speed of the orbit and of its points; a flight that is put in the air there starts with them. */
function setLevel(run, groupId, { altM, speedKmh }) {
  const group = groupById(run.said.state, groupId),
    { pattern, index, to, from } = circuitOf(run.said.state, group),
    [start] = group.route;
  const given = { ...(altM !== undefined && { altM }), ...(speedKmh !== undefined && { speedKmh }) };
  if (pattern !== 'loop')
    run.does(changeTask, { groupId, index, taskIndex: orbitAt(run.said.state, groupId, index), params: given });
  const startsThere = index > 0 && start.type === 'turningPoint' && distance(start, from) <= 2 * LEAD_M,
    ends = [startsThere && 0, index, to && index + 1].filter(Number.isInteger);
  for (const at of ends) run.does(setWaypoint, { groupId, index: at, ...given, ...(altM !== undefined && { altRef: 'MSL' }) });
}

// ---------------------------------------------------------------- its escort

const BEHIND_M = 3000,
  BESIDE_M = 1500,
  ESCORT_WITHIN_KM = 60;

/**
 * The fighters that a side can send along, those of the year: first the types that a draw puts on air patrol, of the country of the flight
 * and then of its allies, the latest model first; then the others, in the same order. `anyYear`: those that an author may name too.
 */
export function escortTypes({ state, tables }, { side, country }, { anyYear = false } = {}) {
  const year = Number(clock(state).date.slice(0, 4)),
    ids = countriesOfSides(state)[side] ?? [],
    usual = tables.countries.sides.coldWar[side] ?? [],
    rank = (name) => (usual.includes(name) ? usual.indexOf(name) : usual.length),
    others = Object.keys(tables.countries.countries)
      .filter((name) => name !== country && !name.startsWith('CJTF') && ids.includes(countryInfo(tables, name).id))
      .sort((a, b) => rank(a) - rank(b));
  const { types } = tables.aircraft,
    patrols = Object.values(PATROL_TYPES[side === 'red' ? 'east' : 'nato']).flat();
  const serves = (type) => {
    const [, model, until] = tables.serviceYears.aircraft[type] ?? [];
    return model !== undefined && (anyYear || (model <= year && (until === null || until >= year)))
      && loadoutsOf(tables, type).length > 0
      && roleOptions(type, year, tables).some(({ role, why }) => role === 'escort' && (anyYear ? !isShut(why) : !why));
  };
  const fighters = Object.keys(types).filter((type) => !types[type].helicopter && types[type].task === 'CAP' && serves(type))
    .sort((a, b) => tables.serviceYears.aircraft[b][1] - tables.serviceYears.aircraft[a][1]);
  const of = (some, names) => some.flatMap((type) =>
    names.filter((name) => countryHas(tables, name, 'plane', type)).map((name) => ({ type, country: name })));
  const found = [true, false].flatMap((isPatrol) => {
    const some = fighters.filter((type) => patrols.includes(type) === isPatrol);
    return [...of(some, [country]), ...of(some, others)];
  });
  return found.filter((one, i) => found.findIndex(({ type }) => type === one.type) === i);
}

export const addEscort = defineOp({
  name: 'add_escort',
  summary: 'Puts fighters in the air behind a radar aircraft or a tanker, told to go with it and to engage the planes that come near.',
  input: fields({ groupId: ID, 'type?': NAME, 'count?': { type: 'integer', minimum: 1, maximum: 4 }, 'name?': NAME }),
  refuses: [
    REFUSALS.notFound,
    NOT_SUPPORT,
    { code: 'NO_FIGHTER', when: 'the side has no such fighter, or none of that year and none is named; `types` gives those that it has' },
  ],
  returns: { groupId: 'id of the fighters' },
  run(ctx, { groupId, type, count = 2, name }) {
    const group = groupById(ctx.state, findGroup(ctx.state, groupId).id);
    if (!supportKind(ctx.state, group)) throw new Refusal('NOT_A_SUPPORT', { groupId, type: group.units[0]?.type ?? null });
    const usual = escortTypes(ctx, group), types = escortTypes(ctx, group, { anyYear: true }),
      chosen = type === undefined ? usual[0] : types.find((one) => one.type === type),
      isOfItsTime = usual.some((one) => one.type === chosen?.type);
    if (!chosen) throw new Refusal('NO_FIGHTER', { type: type ?? null, types: types.map((one) => one.type) });
    const [start, next] = group.route,
      { altM, speedKmh, from, to: end } = circuitOf(ctx.state, group) ?? { ...start, from: start, to: next },
      to = end ?? offset(from, 90, LEAD_M),
      lead = start.type === 'turningPoint' ? start : from,
      heading = headingTo(from, to),
      isOnMap = (place) => ctx.terrain?.ground(place) !== 'outside',
      places = [[-BEHIND_M, BESIDE_M], [-BEHIND_M, -BESIDE_M], [0, BESIDE_M], [0, -BESIDE_M]]
        .map(([ahead, right]) => offset(lead, heading, ahead, right)),
      pos = places.find(isOnMap) ?? places[0];
    const run = chain(ctx);
    const { groupId: id, changed } = run.does(addFlight, { side: group.side, country: chosen.country, type: chosen.type, count,
      player: false, start: 'air', role: 'escort', ...(!isOfItsTime && { anyYear: true }),
      pos, route: [from, to].map((place) => ({ pos: place, altM, altRef: 'MSL', speedKmh })),
      ...(name && { name: freeName(name, usedNames(ctx.state).group) }) });
    run.does(addTask, { groupId: id, index: 0, task: 'escort', params: { targetId: groupId, engageWithinKm: ESCORT_WITHIN_KM,
      targets: ['planes'], offsetM: [-BEHIND_M, 0, BESIDE_M] } });
    return { state: run.said.state, changed, warnings: run.said.warnings, groupId: id };
  },
});

