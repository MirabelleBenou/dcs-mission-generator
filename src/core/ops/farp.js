/** A place for helicopters outside of the airfields: the pad, its radio, its stock, and the trucks without which it gives nothing. */
import { setIn } from '../lua.js';
import { withRoot } from '../state.js';
import { findGroup } from '../edit.js';
import { PAD_SERVICES, trucksOfPad, usualTruck } from '../pad-trucks.js';
import { requireVehicle } from '../fitness.js';
import { forSearch } from '../ground.js';
import { distance, headingTo, offset } from '../geo.js';
import { clock, groupById, groups } from '../views.js';
import { Refusal } from '../refusal.js';
import { DEGREES, ID, META, NAME, POINT, REFUSALS, SIDE, YES_NO, defineOp, fields, runChecked } from './define.js';
import { addOneStatic, addVehicles } from './add.js';
import { deleteObjects } from './remove.js';
import { addUnit, setUnit } from './units.js';

const PADS = { farp: 'FARP', singlePad: 'FARP_SINGLE_01', invisible: 'Invisible FARP' };
/** What a pad answers to on the radio, by the number that DCS gives it. */
const CALLSIGNS = ['London', 'Dallas', 'Paris', 'Moscow', 'Berlin', 'Rome', 'Madrid', 'Warsaw', 'Dublin', 'Perth'];
const FROM_PAD_M = 80, // DCS looks for the trucks up to 150 m, and a rotor is wide
  BETWEEN_M = 15,
  ENEMY_M = 3000; // the first ground group that comes this close takes the pad

/** The trucks that this country has, in a year when the table of the years knows them. */
export const trucksIn = (tables, country, year) =>
  Object.keys(PAD_SERVICES).map((role) => ({ role, type: usualTruck(tables, role, country, year) }));

/** The choices that somebody made must be trucks of their role. Refused: BAD_VALUE. */
function requireRoles(trucks) {
  const wrong = Object.entries(trucks).find(([role, type]) => type !== null && !PAD_SERVICES[role].includes(type));
  if (wrong) throw new Refusal('BAD_VALUE', { field: `trucks.${wrong[0]}`, allowed: PAD_SERVICES[wrong[0]] });
}

/** The trucks of a new pad, by role: what was asked, else the first that this country has in the year of the mission. */
function trucksOf({ state, tables }, country, asked = {}) {
  requireRoles(asked);
  const year = Number(clock(state).date.slice(0, 4));
  return Object.keys(PAD_SERVICES).map((role) =>
    ({ role, type: asked[role] === undefined ? usualTruck(tables, role, country, year) : asked[role] }));
}

const TRUCKS_INPUT = fields(Object.fromEntries(Object.keys(PAD_SERVICES)
  .map((role) => [`${role}?`, { type: ['string', 'null'] }])));

/**
 * Where the trucks stand: in a row beside the pad, on the first side where the ground takes them all; by hand, on a side without fault
 * first. Refused: BAD_GROUND.
 */
function besidePad(ctx, { pos, headingDeg, country }, types) {
  const row = (bearing) =>
    types.map((_, i) => offset(offset(pos, bearing, FROM_PAD_M), bearing + 90, (i - (types.length - 1) / 2) * BETWEEN_M));
  const tries = Array.from({ length: 8 }, (_, i) => row(headingDeg + 180 + i * 45));
  const stands = (by, places) => places.forEach((place, i) => requireVehicle(by, { type: types[i], country }, place));
  const takes = (by) => (places) => {
    try {
      stands(by, places);
      return true;
    } catch (error) {
      if (error instanceof Refusal) return false;
      throw error;
    }
  };
  const free = tries.find(takes(forSearch(ctx))) ?? tries.find(takes(ctx));
  if (!free) stands(ctx, tries[0]);
  return free;
}

/**
 * The nearest of these groups that is on the ground, of another side and too close to a pad: DCS gives a pad to who is beside it.
 * @param {{ id?: number, category: string, side: string, units: { x: number, y: number }[] }[]} all
 */
export const foeBeside = (all, side, pos) => all
  .filter((group) => group.category === 'vehicle' && group.side !== side && group.side !== 'neutrals')
  .map((group) => ({ groupId: group.id, distanceM: Math.round(Math.min(...group.units.map((unit) => distance(unit, pos)))) }))
  .filter(({ distanceM }) => distanceM < ENEMY_M)
  .sort((a, b) => a.distanceM - b.distanceM)[0];

function requireAlone(state, side, pos) {
  const near = foeBeside(groups(state), side, pos);
  if (near) throw new Refusal('ENEMY_TOO_CLOSE', { ...near, minimumM: ENEMY_M });
}

export const addFarp = defineOp({
  name: 'add_farp',
  summary: 'Puts a pad for helicopters with its radio, its stock, and the trucks that refuel and arm them.',
  input: fields({
    side: SIDE,
    country: NAME,
    pos: POINT,
    kind: { enum: Object.keys(PADS) },
    'headingDeg?': DEGREES,
    'name?': NAME,
    'callsign?': { enum: CALLSIGNS },
    'frequencyMhz?': { type: 'number', minimum: 30, maximum: 400 },
    'services?': YES_NO,
    'trucks?': TRUCKS_INPUT,
    'evenIfEnemyNear?': YES_NO,
    'meta?': META,
  }),
  refuses: [
    REFUSALS.unknownCountry,
    REFUSALS.otherSide,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.nameTaken,
    { code: 'ENEMY_TOO_CLOSE', when: 'a ground group of the other side within 3 km would take it, and `evenIfEnemyNear` is not given' },
  ],
  returns: {
    groupId: 'id of the group of the pad',
    unitId: 'id of the pad itself: `padId` of `add_flight`, `set_start` and `set_airbase`',
    serviceGroupId: 'id of the group of trucks, or null',
  },
  run(ctx, input) {
    const {
      side,
      country,
      pos,
      kind,
      headingDeg = 0,
      name,
      callsign,
      frequencyMhz = 127.5,
      services = true,
      trucks: asked,
      evenIfEnemyNear,
      meta,
    } = input;
    if (!evenIfEnemyNear) requireAlone(ctx.state, side, pos);
    const {
      state: put,
      groupId,
      unitIds: [unitId],
    } = addOneStatic(ctx, ctx.state, { side, country, type: PADS[kind], pos, headingDeg, name: name ?? undefined, meta });
    const placement = findGroup(put, groupId),
      radio = { heliport_callsign_id: CALLSIGNS.indexOf(callsign ?? CALLSIGNS[0]) + 1, heliport_frequency: String(frequencyMhz) },
      told = Object.entries(radio).reduce((table, [key, value]) => setIn(table, ['units', 1, key], value), placement.table);
    const farp = saveNew(put, placement, told),
      changed = [{ kind: 'group', id: groupId }];
    if (!services) return { state: farp, groupId, unitId, serviceGroupId: null, changed };
    const trucks = trucksOf(ctx, country, asked),
      types = trucks.filter(({ type }) => type).map(({ type }) => type),
      // few countries have a generator truck: that one is not said
      // nor is one that somebody did without
      missing = trucks.filter(({ role, type }) => !type && role !== 'power' && asked?.[role] !== null).map(({ role }) => role);
    const warnings = missing.length ? [{ code: 'SERVICE_MISSING', params: { country, missing }, refs: changed }] : [];
    if (!types.length) return { state: farp, groupId, unitId, serviceGroupId: null, changed, warnings };
    const row = putTrucks(ctx, farp, { side, country, pos, headingDeg, types, meta: { ...meta, set: groupId } });
    return {
      state: row.state,
      groupId,
      unitId,
      serviceGroupId: row.groupId,
      changed: [...changed, { kind: 'group', id: row.groupId }],
      warnings,
    };
  },
});

/** A row of trucks beside the pad at `pos`, as a group. */
function putTrucks(ctx, state, { side, country, pos, headingDeg, types, meta }) {
  const places = besidePad({ ...ctx, state }, { pos, headingDeg, country }, types),
    units = types.map((type, i) => ({ type, pos: places[i], headingDeg: headingTo(places[i], pos) }));
  return addVehicles(ctx, state, { side, country, pos: places[0], units, meta });
}

/** A group that was just put stays new: nothing is there to be put back as it was. */
function saveNew(state, { path }, table) {
  return withRoot(state, 'mission', setIn(state.docs.mission.root, path, table));
}

export const setPadTrucks = defineOp({
  name: 'set_pad_trucks',
  summary: 'Chooses the trucks that serve a pad, by what they bring; `null` takes one away, and a role that is not given stays.',
  input: fields({ groupId: ID, trucks: TRUCKS_INPUT }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notInCountry,
    REFUSALS.badGround,
    { code: 'NOT_A_PAD', when: 'the group is not a pad for helicopters' },
  ],
  returns: { serviceGroupId: 'id of the group of trucks, or null' },
  run(ctx, { groupId, trucks }) {
    requireRoles(trucks);
    const pad = groupById(ctx.state, groupId),
      unit = pad?.units.find(({ kind }) => kind === 'Heliports');
    if (!pad) throw new Refusal('NOT_FOUND', { kind: 'group', id: groupId });
    if (!unit) throw new Refusal('NOT_A_PAD', { groupId });
    const had = trucksOfPad(ctx.state, pad),
      wanted = Object.entries(trucks).filter(([role, type]) => type !== (had.roles[role]?.type ?? null));
    if (!wanted.length) return { state: ctx.state, changed: [], serviceGroupId: had.group?.id ?? null };
    if (!had.group) {
      const types = wanted.map(([, type]) => type);
      const row = putTrucks(ctx, ctx.state, {
        side: pad.side, country: pad.country, pos: { x: unit.x, y: unit.y }, headingDeg: unit.headingDeg, types,
        meta: { set: groupId },
      });
      return { state: row.state, changed: [{ kind: 'group', id: row.groupId }], serviceGroupId: row.groupId };
    }
    let { state } = ctx;
    const inside = { ...ctx };
    const run = (op, input) => (state = runChecked(op, { ...inside, state }, input).state);
    // those that come first, for a group goes with its last truck
    for (const [role, type] of wanted) {
      if (!type) continue;
      const old = had.roles[role];
      if (old) run(setUnit, { unitId: old.id, type });
      else run(addUnit, { groupId: had.group.id, type, ...besideLast(ctx, groupById(state, had.group.id), type, pad.country) });
    }
    for (const [role, type] of wanted) {
      if (!type && had.roles[role]) run(deleteObjects, { refs: [{ kind: 'unit', id: had.roles[role].id }] });
    }
    const left = groupById(state, had.group.id);
    return { state, changed: [{ kind: 'group', id: had.group.id }], serviceGroupId: left ? left.id : null };
  },
});

/** One more truck stands at the side of the row, not behind it: DCS looks for them close to the pad. */
function besideLast(ctx, { units }, type, country) {
  const last = units.at(-1),
    pos = offset(last, last.headingDeg + 90, BETWEEN_M);
  try {
    requireVehicle(forSearch(ctx), { type, country }, pos);
    return { pos };
  } catch (error) {
    if (error instanceof Refusal) return {};
    throw error;
  }
}
