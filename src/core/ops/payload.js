/** What the aircraft of a flight carry, and the task that the flight is given. */
import { assign, fromJS, get, isTable, keys, list } from '../lua.js';
import { findGroup, findUnit, mapUnits, saveGroup } from '../edit.js';
import { fuelFor, loadoutsOf, newPayload, requireDecoys, requirePylons, takeOffMass } from '../loadouts.js';
import { roleOf, withTask } from '../tasks.js';
import { typeInfo } from '../tables.js';
import { Refusal } from '../refusal.js';
import { ID, NAME, REFUSALS, YES_NO, defineOp, fields } from './define.js';

const LEAST_FUEL = 0.05; // an aircraft without fuel falls
const COUNT = { type: 'integer', minimum: 0 };
const WEIGH = ['loadout', 'pylons', 'fuelShare', 'gun']; // DCS counts no mass for the flares

/** What the tables say of the type of a flight. Refused: NOT_FOR_CATEGORY, and KEPT_AS_IS for the aircraft of a mod. */
function flown(tables, { id, category }, type, field) {
  if (category !== 'plane' && category !== 'helicopter') throw new Refusal('NOT_FOR_CATEGORY', { field, category });
  const info = typeInfo(tables, category, type);
  if (!info) throw new Refusal('KEPT_AS_IS', { kind: 'group', id, why: 'type' });
  return info;
}

/** The flights to load, the ids of their aircraft that are, and the one type of these. */
function flightsOf({ state, tables }, { groupId, unitIds }) {
  if ((groupId === undefined) === (unitIds === undefined)) throw new Refusal('GROUP_OR_UNITS');
  const placements = groupId === undefined ? [...new Set(unitIds.map((id) => findUnit(state, id)))] : [findGroup(state, groupId)],
    units = placements.flatMap(({ table }) => list(get(table, 'units'))),
    wanted = new Set(unitIds ?? units.map((unit) => get(unit, 'unitId'))),
    types = [...new Set(units.filter((unit) => wanted.has(get(unit, 'unitId'))).map((unit) => get(unit, 'type')))];
  for (const placement of placements) flown(tables, placement, get(placement.table, 'units', 1, 'type'), 'payload');
  if (types.length > 1) throw new Refusal('MIXED_TYPES', { types });
  return { placements, wanted, category: placements[0].category, type: types[0] };
}

/** The loadout of the table, or the weapons that are given, as `{ pylons, fuelShare }`; nothing when only the rest changes. */
function weaponsOf(tables, type, { loadout, pylons, fuelShare }) {
  if (loadout !== undefined && pylons !== undefined) throw new Refusal('LOADOUT_OR_PYLONS');
  if (loadout === undefined) return { pylons, fuelShare };
  const known = loadoutsOf(tables, type),
    found = known.find(({ id }) => id === loadout);
  if (!found) throw new Refusal('UNKNOWN_LOADOUT', { type, loadout, known: known.map(({ id }) => id) });
  return { pylons: found.pylons, fuelShare: fuelShare ?? found.fuelShare ?? 1 };
}

const numberOf = (table, key) => Number(get(table, key)); // DCS writes the fuel of some types as a text
const weaponAt = (pylons, station) => get(pylons, Number(station), 'CLSID');
const pylonsIn = (payload) => {
  const pylons = get(payload, 'pylons');
  return isTable(pylons) ? Object.fromEntries(keys(pylons).map((station) => [station, weaponAt(pylons, station)])) : {};
};

/** The table of the pylons: a station that keeps its weapon keeps its settings with it (a fuse, a laser code). */
function pylonTable(before, pylons) {
  const now = Object.entries(pylons);
  if (isTable(before) && keys(before).length === now.length && now.every(([n, clsid]) => weaponAt(before, n) === clsid)) return before;
  return fromJS(Object.fromEntries(now.map(([n, CLSID]) => [n, weaponAt(before, n) === CLSID ? get(before, Number(n)) : { CLSID }])));
}

/** What is wrong with a take-off that is too heavy, or null: `fuelShare` is the most fuel that would do, null when none would. */
function tooHeavy(tables, { category, type }, { mass, fuelKg }) {
  if (!mass || mass.massKg <= mass.maxKg) return null;
  const full = typeInfo(tables, category, type).fuelKg,
    share = Math.floor(((mass.maxKg - mass.massKg + fuelKg) / full) * 100) / 100;
  return { type, ...mass, fuelShare: share >= LEAST_FUEL ? share : null };
}

/** The payload of one aircraft with what was asked, its fuel, and its mass at take-off. */
function loaded(tables, { category, type, there }, unit, { pylons, fuelShare, ...counts }) {
  const has = get(unit, 'payload'),
    payload = isTable(has) ? has : fromJS(newPayload(tables, category, type)),
    given = Object.fromEntries(Object.entries(counts).filter(([, value]) => value !== undefined));
  if (pylons) requirePylons(tables, type, pylons, there);
  if (given.flare !== undefined || given.chaff !== undefined)
    requireDecoys(tables, category, type, { flare: numberOf(payload, 'flare'), chaff: numberOf(payload, 'chaff'), ...given });
  const fuelKg = fuelShare === undefined ? numberOf(payload, 'fuel') : fuelFor(typeInfo(tables, category, type), fuelShare),
    armed = pylons && pylonTable(get(payload, 'pylons'), pylons);
  return {
    fuelKg,
    mass: takeOffMass(tables, type, { pylons: pylons ?? pylonsIn(payload), fuelKg, gunPct: given.gun ?? numberOf(payload, 'gun') }),
    // what the editor worked out for the former weapons (`restricted`) is wrong for the new ones
    payload: assign(payload, {
      ...given,
      ...(fuelShare !== undefined && { fuel: fuelKg }),
      ...(armed && armed !== get(payload, 'pylons') && { pylons: armed, restricted: undefined }),
    }),
  };
}

export const setPayload = defineOp({
  name: 'set_payload',
  touches: true,
  summary: 'Gives aircraft of one type a loadout, or weapons by station, fuel, flares, chaff and rounds; what is not given stays.',
  input: fields({
    'groupId?': ID,
    'unitIds?': { type: 'array', minItems: 1, items: ID },
    'loadout?': NAME,
    'pylons?': { type: 'object', additionalProperties: NAME },
    'fuelShare?': { type: 'number', minimum: LEAST_FUEL, maximum: 1 },
    'flare?': COUNT,
    'chaff?': COUNT,
    'gun?': { type: 'number', minimum: 0, maximum: 100 },
    'evenIfTooHeavy?': YES_NO,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notForCategory,
    { code: 'GROUP_OR_UNITS', when: '`groupId` and `unitIds` together, or neither' },
    { code: 'MIXED_TYPES', when: 'aircraft of several types' },
    { code: 'LOADOUT_OR_PYLONS', when: '`loadout` and `pylons` together' },
    { code: 'UNKNOWN_LOADOUT', when: 'the type has no such loadout; `known` gives those it has' },
    { code: 'STATIONS_UNKNOWN', when: 'nobody knows the stations of this type' },
    { code: 'UNKNOWN_STATION', when: 'the type has no such station; `stations` gives those it has' },
    { code: 'WEAPON_REFUSED', when: 'the station does not take this weapon' },
    { code: 'STATION_CONFLICT', when: 'a weapon excludes what is on another station, or needs something there (`needs`)' },
    { code: 'TOO_MANY_DECOYS', when: 'more flares and chaff than there is room for' },
    {
      code: 'TOO_HEAVY',
      when: 'above the maximum at take-off, and `evenIfTooHeavy` is not given: DCS lets it fly; `fuelShare` is the most fuel that would do',
    },
  ],
  returns: { massKg: 'the mass of the heaviest at take-off, or null', maxKg: 'the highest that the type can have, or null' },
  run(ctx, input) {
    const { tables } = ctx,
      { placements, wanted, category, type } = flightsOf(ctx, input),
      { flare, chaff, gun, evenIfTooHeavy = false } = input,
      load = { ...weaponsOf(tables, type, input), flare, chaff, gun },
      // a weapon that our tables ignore passes from one aircraft of a flight to another, and to no other flight
      mates = placements.flatMap(({ table }) => list(get(table, 'units'))).filter((unit) => get(unit, 'type') === type),
      there = mates.map((unit) => pylonsIn(get(unit, 'payload'))),
      loads = [];
    let { state } = ctx;
    for (const placement of placements) {
      const table = mapUnits(placement.table, (unit) => {
        if (!wanted.has(get(unit, 'unitId'))) return null;
        loads.push(loaded(tables, { category, type, there }, unit, load));
        return { payload: loads.at(-1).payload };
      });
      state = saveGroup(state, placement, table);
    }
    const [heaviest] = loads.sort((a, b) => (b.mass?.massKg ?? 0) - (a.mass?.massKg ?? 0)),
      excess = tooHeavy(tables, { category, type }, heaviest),
      refs = placements.map(({ id }) => ({ kind: 'group', id }));
    if (excess && !evenIfTooHeavy && WEIGH.some((field) => input[field] !== undefined)) throw new Refusal('TOO_HEAVY', excess);
    const warnings = excess ? [{ code: 'TOO_HEAVY', params: excess, refs }] : [];
    return { state, changed: refs, warnings, massKg: heaviest.mass?.massKg ?? null, maxKg: heaviest.mass?.maxKg ?? null };
  },
});

export const setTask = defineOp({
  name: 'set_task',
  touches: true,
  summary: 'Gives a flight another task: the actions that DCS adds by itself change with it, those that somebody added stay.',
  input: fields({ groupId: ID, task: NAME }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notForCategory,
    { code: 'TASK_NOT_FOR_TYPE', when: 'DCS does not give this task to this type; `tasks` gives those it can have' },
  ],
  returns: { role: 'the role that the task stands for, to choose a loadout, or null' },
  run(ctx, { groupId, task }) {
    const placement = findGroup(ctx.state, groupId),
      type = get(placement.table, 'units', 1, 'type'),
      { tasks } = flown(ctx.tables, placement, type, 'task');
    if (!tasks.includes(task)) throw new Refusal('TASK_NOT_FOR_TYPE', { type, task, tasks });
    const state = saveGroup(ctx.state, placement, withTask(ctx, placement, task));
    return { state, changed: [{ kind: 'group', id: groupId }], role: roleOf(task) };
  },
});
