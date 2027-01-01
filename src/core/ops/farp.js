/** A place for helicopters outside of the airfields: the pad, its radio, its stock, and the trucks without which it gives nothing. */
import { setIn } from '../lua.js';
import { withRoot } from '../state.js';
import { findGroup } from '../edit.js';
import { requireVehicle } from '../fitness.js';
import { distance, headingTo, offset } from '../geo.js';
import { countryHas } from '../tables.js';
import { clock, groups } from '../views.js';
import { Refusal } from '../refusal.js';
import { DEGREES, META, NAME, POINT, REFUSALS, SIDE, YES_NO, defineOp, fields } from './define.js';
import { addOneStatic, addVehicles } from './add.js';

const PADS = { farp: 'FARP', singlePad: 'FARP_SINGLE_01', invisible: 'Invisible FARP' };
/** What a pad answers to on the radio, by the number that DCS gives it. */
const CALLSIGNS = ['London', 'Dallas', 'Paris', 'Moscow', 'Berlin', 'Rome', 'Madrid', 'Warsaw', 'Dublin', 'Perth'];
/** What a pad needs beside it, and the trucks that bring it, those of the East first. */
const SERVICES = {
  fuel: ['ATMZ-5', 'ATZ-10', 'M978 HEMTT Tanker', 'r11_volvo_drivable'],
  ammunition: ['Ural-375', 'Ural-4320T', 'M 818', 'Bedford_MWD'],
  power: ['ZiL-131 APA-80', 'Ural-4320 APA-5D'],
  command: ['SKP-11', 'ZIL-131 KUNG', 'Hummer', 'Land_Rover_109_S3', 'UAZ-469'],
};
const FROM_PAD_M = 80, // DCS looks for the trucks up to 150 m, and a rotor is wide
  BETWEEN_M = 15,
  ENEMY_M = 3000; // the first ground group that comes this close takes the pad

/** Is this one of the trucks without which a pad gives nothing? */
export const isServiceTruck = (type) => Object.values(SERVICES).some((types) => types.includes(type));

const trucksOf = ({ state, tables }, country) => trucksIn(tables, country, Number(clock(state).date.slice(0, 4)));

/** The trucks that this country has, in a year when the table of the years knows them. */
export function trucksIn(tables, country, year) {
  const years = tables.serviceYears?.vehicles ?? {},
    fits = (type) => countryHas(tables, country, 'vehicle', type) && (years[type]?.[0] ?? 0) <= year;
  return Object.entries(SERVICES).map(([role, types]) => ({ role, type: types.find(fits) ?? null }));
}

/** Where the trucks stand: in a row beside the pad, on the first side where the ground takes them all. Refused: BAD_GROUND. */
function besidePad(ctx, { pos, headingDeg, country }, types) {
  const row = (bearing) =>
    types.map((_, i) => offset(offset(pos, bearing, FROM_PAD_M), bearing + 90, (i - (types.length - 1) / 2) * BETWEEN_M));
  const tries = Array.from({ length: 8 }, (_, i) => row(headingDeg + 180 + i * 45));
  const stands = (places) => places.forEach((place, i) => requireVehicle(ctx, { type: types[i], country }, place));
  const free = tries.find((places) => {
    try {
      stands(places);
      return true;
    } catch (error) {
      if (error instanceof Refusal) return false;
      throw error;
    }
  });
  if (!free) stands(tries[0]);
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
    const trucks = trucksOf(ctx, country),
      types = trucks.filter(({ type }) => type).map(({ type }) => type),
      // few countries have a generator truck: that one is not said
      missing = trucks.filter(({ role, type }) => !type && role !== 'power').map(({ role }) => role);
    const warnings = missing.length ? [{ code: 'SERVICE_MISSING', params: { country, missing }, refs: changed }] : [];
    if (!types.length) return { state: farp, groupId, unitId, serviceGroupId: null, changed, warnings };
    const places = besidePad({ ...ctx, state: farp }, { pos, headingDeg, country }, types),
      units = types.map((type, i) => ({ type, pos: places[i], headingDeg: headingTo(places[i], pos) }));
    const row = addVehicles(ctx, farp, { side, country, pos: places[0], units, meta: { ...meta, set: groupId } });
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

/** A group that was just put stays new: nothing is there to be put back as it was. */
function saveNew(state, { path }, table) {
  return withRoot(state, 'mission', setIn(state.docs.mission.root, path, table));
}
