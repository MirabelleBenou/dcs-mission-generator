/** The group that DCS writes for some ships, with their beacons. */
import { get, list } from './lua.js';
import { command, deedOf, entriesOf } from './entries.js';
import { headingFields, newPoint } from './route.js';
import { shipInfo } from './hulls.js';
import { KMH } from './kinds.js';
import { indexOf } from './walk.js';

/** Between two ships that nobody spaced, in metres. */
export const USUAL_SHIP_SPACING_M = 1000;
/** km/h, twenty knots: what a ship does when nobody says. */
export const USUAL_SHIP_KMH = 37;
/** What the DCS editor writes for a ship that has no frequency of its own. */
const USUAL_MHZ = 127.5;
const MHZ = 1e6;

/** A unit of a group of ships. The DCS editor gives it a skill only when somebody chose one. */
export function shipUnit(tables, { id, name, type, skill, livery, x, y, headingDeg }) {
  const frequency = Math.round((shipInfo(tables, type)?.frequencyMhz ?? USUAL_MHZ) * MHZ);
  const crewed = { ...(skill && { skill }), ...(livery && { livery_id: livery }) };
  return { unitId: id, name, type, ...crewed, x, y, ...headingFields('ship', headingDeg), frequency, modulation: 0 };
}

/** A group of ships at its first unit; `tasks` is what it is told there. */
export function shipGroup(tables, { id, name, units, speedKmh = USUAL_SHIP_KMH, tasks = [], lateActivation = false }) {
  const { x, y } = units[0],
    numbered = tasks.map((task, i) => ({ enabled: true, auto: false, number: i + 1, ...task })),
    task = { id: 'ComboTask', params: { tasks: numbered } };
  return {
    visible: false,
    lateActivation,
    tasks: {},
    uncontrollable: false,
    route: { points: [newPoint({ x, y, ETA_locked: true, speed: speedKmh / KMH, task })] },
    groupId: id,
    hidden: false,
    units: units.map((unit) => shipUnit(tables, unit)),
    x,
    y,
    name,
    start_time: 0,
  };
}

// ---------------------------------------------------------------- the beacons

/** The frequency of a TACAN station, as DCS works it out from its channel. */
export function tacanMhz(channel, band) {
  if (band === 'X') return channel < 64 ? 961 + channel : 1087 + channel;
  return channel < 64 ? 1087 + channel : 961 + channel;
}

const ICLS = 131584; // the type that DCS gives to this beacon
const ON_A_SHIP = 3; // the system of a TACAN that is not in the air

/** The commands of DCS that light the beacons of a ship, by their name here. `unitId` is the ship: a group may have several. */
export const BEACONS = {
  tacan: ({ channel, band = 'X', callsign = 'CVN' }, unitId) => command('ActivateBeacon', {
    type: 4,
    AA: false,
    callsign,
    modeChannel: band,
    channel,
    system: ON_A_SHIP,
    unitId,
    bearing: true,
    frequency: tacanMhz(channel, band) * MHZ,
  }),
  icls: ({ channel, callsign }, unitId) => command('ActivateICLS', { type: ICLS, channel, unitId, ...(callsign && { name: callsign }) }),
  link4: ({ mhz }, unitId) => command('ActivateLink4', { unitId, frequency: Math.round(mhz * MHZ) }),
  acls: (_, unitId) => command('ActivateACLS', { unitId }),
};
export const BEACON_IDS = { tacan: 'ActivateBeacon', icls: 'ActivateICLS', link4: 'ActivateLink4', acls: 'ActivateACLS' };

/** What the beacons of a type are usually set on: `{ tacan, icls, link4, acls }`, without those that it has not. */
export function usualBeacons(tables, type) {
  const { tacan, icls, link4Mhz, acls } = shipInfo(tables, type)?.beacons ?? {};
  return {
    ...(tacan && { tacan: { channel: tacan[0], band: tacan[1], callsign: tacan[2] } }),
    ...(icls && { icls: { channel: icls, ...(tacan && { callsign: tacan[2] }) } }),
    ...(link4Mhz && { link4: { mhz: link4Mhz } }),
    ...(acls && { acls: {} }),
  };
}

/** What each beacon is set on, from the first to the last: channels, and megahertz for the data link. */
export const TUNED = { tacan: { by: 'channel', first: 1, last: 126 }, icls: { by: 'channel', first: 1, last: 20 },
  link4: { by: 'mhz', first: 225, last: 399 } };

/**
 * The beacons of a new ship, on channels that no other of the mission has: two carriers of one class would answer on the same one.
 * @param {{ tacan: number[], icls: number[], link4: number[] }} taken
 */
export function freeBeacons(beacons, taken) {
  const free = (kind, wanted) => {
    const { first, last } = TUNED[kind], count = last - first + 1;
    const isFree = (value) => !taken[kind].some((other) => Math.abs(other - value) < 1);
    // after the last one comes the first
    const others = Array.from({ length: count - 1 }, (_, i) => first + (wanted - first + i + 1) % count);
    return [wanted, ...others].find(isFree) ?? wanted;
  };
  const set = ([kind, { by }]) => [kind, { ...beacons[kind], [by]: free(kind, beacons[kind][by]) }];
  return { ...beacons, ...Object.fromEntries(Object.entries(TUNED).filter(([kind]) => beacons[kind]).map(set)) };
}

/**
 * The radio of a ship of the mission: `{ towerMhz, tacan, icls, link4, acls }`, without the beacons that are out. Its frequency is that
 * of its unit, not of its group.
 */
export function shipRadio(state, unitId) {
  const { table } = indexOf(state.docs.mission.root).units.get(unitId),
    units = list(get(table, 'units')),
    hertz = get(units.find((unit) => get(unit, 'unitId') === unitId), 'frequency');
  const isFirst = get(units[0], 'unitId') === unitId;
  return { towerMhz: typeof hertz === 'number' ? hertz / MHZ : null, ...beaconsAt(get(table, 'route', 'points', 1), unitId, isFirst) };
}

/** The beacons that a ship lights at the start of its route: `{ tacan, icls, link4, acls }`, in the words of `set_ship`. */
export function beaconsAt(start, unitId, isFirst) {
  const found = {};
  for (const entry of entriesOf(start)) {
    const { id, params } = deedOf(entry),
      kind = Object.keys(BEACON_IDS).find((name) => BEACON_IDS[name] === id);
    if (!kind || get(entry, 'enabled') === false || !(get(params, 'unitId') === unitId || (isFirst && !get(params, 'unitId')))) continue;
    const said = {
      tacan: { channel: get(params, 'channel'), band: get(params, 'modeChannel'), callsign: get(params, 'callsign') },
      icls: { channel: get(params, 'channel'), ...(get(params, 'name') !== undefined && { callsign: get(params, 'name') }) },
      link4: { mhz: get(params, 'frequency') / MHZ },
      acls: {},
    };
    found[kind] = said[kind];
  }
  return found;
}
