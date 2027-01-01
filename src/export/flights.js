/**
 * The flights of the players: the only aircraft that go to Mission Plan. HQ makes a seat for a player of each unit it receives, so what
 * the AI flies stays here.
 *
 * @typedef {{ name: string, x: number, y: number, altM: number, altRef: 'MSL' | 'AGL', speedKmh: number, etaS: number,
 *   baseId: number | null, leavesId?: number, isTimed: boolean, isPaced: boolean, isTarget?: boolean, isKey?: boolean }} RoutePoint
 *   `baseId`: it lands there; `leavesId`, of the first one: the airfield that it leaves from; `isTimed`: the mission holds its hour;
 *   `isPaced`: it holds its speed; `isKey`: see tellRoutes()
 * @typedef {{ number: number, name: string, x: number, y: number }} Stand
 * @typedef {{ name: string, type: string, model: string, known: boolean, onboard: string, livery: string, callsign: string,
 *   rawCallsign: unknown, radios: Record<string, Record<string, number>>, payload: object | null, properties: object | null,
 *   stand: Stand | null }} FlightUnit
 * @typedef {{ id: number, name: string, side: string, task: string | null, frequencyMhz: number | null, modulation: 'AM' | 'FM',
 *   start: 'parking' | 'parkingHot' | 'runway' | 'ground' | 'groundHot' | 'air', onPad: boolean, pad: string | null,
 *   base: { id: number, name: string | null } | null, landsAt: { id: number, name: string | null } | null, units: FlightUnit[],
 *   deck: 'catapult' | 'deck' | null, landsOnPad: string | null, route: RoutePoint[], lengthM: number, attacks: boolean,
 *   ownChannels: { radio: string, fm: number[], named: number[] }[], sets: { type: string, model: string,
 *   radios: { name: string, channels: { shown: number, mhz: number, modulation: 'AM' | 'FM', isUsual: boolean,
 *   name?: string }[] }[] }[] }} Flight
 *   `ownChannels`: see channelsOf(); `sets`: the radios of each of its types, as the first aircraft of that type has them,
 *   `isUsual` for what DCS puts there by itself; `attacks`: false for one
 *   that has no weapon, or that is there for something else; `route` begins where the flight starts; `pad`, `landsOnPad`: the name of the
 *   one that it leaves, on it or beside it, and of the one where it ends; a base has no name when nothing here knows it; `known`: DCS lets
 *   a player fly this type, and Mission Plan knows it; `model` is its usual name
 */
import { modulationsAt, radiosOf as knownRadios } from '../core/equipment.js';
import { asListed } from '../core/letters.js';
import { radiosOfFlight } from '../core/radios.js';
import { lengthOf } from './legs.js';
import { shipInfo } from '../core/hulls.js';
import { groupOfUnit, rawGroup } from '../core/views.js';
import { roleOf } from '../core/tasks.js';
import { isAircraft, modelOf } from './things.js';

/** The most units that DCS and Mission Plan put in a flight. */
const MAX_UNITS = 4;
const STARTS = {
  parkingCold: 'parking',
  parkingHot: 'parkingHot',
  runway: 'runway',
  groundCold: 'ground',
  groundHot: 'groundHot',
};

/** What is said of a flight without a task is what is said of one that attacks. */
const ATTACKERS = ['strike', 'cas', 'sead', null];

/** Does it start with its wheels down? */
export const isOnGround = ({ route: [first] }) => first?.type in STARTS;

/**
 * @param {import('../core/state.js').State} state
 * @param {import('../core/views.js').GroupView[]} groups  of the side of the players
 * @param {{ tables: object, nameOfBase: (id: number) => string | null, padAt: ReturnType<typeof import('./pads.js').padsOf> }} names
 * @returns {{ flights: Flight[], warnings: object[] }}
 */
export function playerFlights(state, groups, names) {
  const warnings = [],
    seated = asListed(groups.filter((g) => isAircraft(g) && g.players > 0).sort((a, b) => a.id - b.id)), // the order of their letters
    flights = seated.map((group) => flightOf(state, group, names, warnings));
  return { flights, warnings };
}

function flightOf(state, group, { tables, nameOfBase, padAt }, warnings) {
  const raw = rawGroup(state, group.id),
    [first] = group.route,
    refs = [{ kind: 'group', id: group.id }];
  const seats = group.units.map((unit, i) => [unit, raw.units[i]]).filter(([unit]) => unit.player);
  if (seats.length < group.units.length)
    warnings.push({ code: 'AI_IN_FLIGHT', params: { flight: group.name, left: group.units.length - seats.length }, refs });
  if (seats.length > MAX_UNITS)
    warnings.push({ code: 'TOO_MANY_UNITS', params: { flight: group.name, kept: MAX_UNITS, left: seats.length - MAX_UNITS }, refs });
  const route = routeOf(group, nameOfBase),
    deck = deckUnder(state, tables, group),
    base = (id) => (id === null ? null : { id, name: nameOfBase(id) });
  return {
    id: group.id,
    name: group.name,
    side: group.side,
    task: group.task,
    attacks: ATTACKERS.includes(roleOf(group.task)) && !group.units.every(({ type }) => tables.loadouts.unarmed.includes(type)),
    frequencyMhz: group.frequencyMhz,
    modulation: raw.modulation === 1 ? 'FM' : 'AM',
    start: STARTS[first?.type] ?? 'air',
    onPad: Boolean(first?.padUnitId),
    pad: isOnGround(group) ? padAt(group, first) : null,
    deck,
    base: base(first?.airbaseId ?? null),
    landsAt: base(route.at(-1)?.baseId ?? null),
    landsOnPad: route.length > 1 ? padAt(group, group.route.at(-1)) : null,
    // on a deck no number of the file holds: DCS puts the aircraft in the order of the file
    units: seats.slice(0, MAX_UNITS).map(([unit, table]) => unitOf(unit, table, tables, Boolean(deck))),
    ownChannels: channelsOf(state, tables, group.id),
    sets: setsOf(state, tables, group.id),
    route,
    lengthM: lengthOf(route),
  };
}

/** A start on the deck of a ship: from its catapults, for a plane on a ship that has some, or from the deck itself; null on land. */
function deckUnder(state, tables, { category, route: [first] }) {
  const ship = isOnGround({ route: [first] }) && first.padUnitId !== null ? groupOfUnit(state, first.padUnitId) : null;
  if (ship?.category !== 'ship') return null;
  const { type } = ship.units.find(({ id }) => id === first.padUnitId);
  return category === 'plane' && shipInfo(tables, type)?.deck === 'catapult' ? 'catapult' : 'deck';
}

/**
 * The channels that the mission sets to FM, or gives a name: the files of Mission Plan have no key for either. By radio, whoever of the
 * flight has them, by the number that the cockpit shows.
 */
function channelsOf(state, tables, id) {
  const radios = radiosOfFlight(state, tables, id).aircraft.flatMap((unit) => unit.radios ?? []),
    numbers = (radio, keep) => [
      ...new Set(radios.filter((one) => one.radio === radio).flatMap(({ channels }) => channels.filter(keep).map(({ shown }) => shown))),
    ].sort((a, b) => a - b);
  return [...new Map(radios.map(({ radio, name }) => [radio, name ?? String(radio)]))]
    .map(([radio, name]) => ({
      radio: name,
      fm: numbers(radio, (one) => one.modulation === 'FM'),
      named: numbers(radio, (one) => one.name),
    }))
    .filter(({ fm, named }) => fm.length || named.length);
}

function setsOf(state, tables, id) {
  const seated = radiosOfFlight(state, tables, id).aircraft.filter(({ player, radios }) => player && radios?.length),
    firsts = new Map(seated.toReversed().map((unit) => [unit.type, unit]));
  return [...firsts.values()].reverse().map(({ type, radios }) => {
    const usual = Object.fromEntries(knownRadios(tables, type).map(({ radio, channels }) => [radio, channels]));
    const channelOf = (radio, { channel, shown, mhz, modulation, name }) => ({
      ...{ shown, mhz, modulation: modulation ?? modulationsAt(radio, mhz)[0] ?? 'AM', isUsual: usual[radio.radio]?.[channel] === mhz },
      ...(name && { name }),
    });
    const sets = radios.map((radio) => ({
      name: radio.name ?? String(radio.radio),
      channels: radio.channels.map((channel) => channelOf(radio, channel)),
    }));
    return { type, model: modelOf(tables, type), radios: sets };
  });
}

function unitOf(unit, raw, tables, isOnDeck) {
  const number = Number((isOnDeck ? null : raw.parking) ?? NaN);
  return {
    name: unit.name,
    type: unit.type,
    model: modelOf(tables, unit.type),
    known: Boolean(tables.aircraft.types[unit.type]?.name),
    onboard: unit.onboard ?? '',
    livery: unit.livery ?? '',
    callsign: unit.callsign ?? '',
    rawCallsign: raw.callsign ?? null,
    radios: radiosOf(raw.Radio),
    payload: raw.payload ? payloadOf(raw.payload) : null,
    properties: raw.AddPropAircraft ?? null,
    stand: Number.isInteger(number) ? { number, name: unit.stand ?? String(number), x: unit.x, y: unit.y } : null,
  };
}

/** A list whose keys go from 1 to n comes out of the mission as an array: back to numbered entries. */
function numbered(list) {
  if (!list) return {};
  return Array.isArray(list) ? Object.fromEntries(list.map((value, i) => [i + 1, value])) : list;
}

function radiosOf(radios) {
  return Object.fromEntries(Object.entries(numbered(radios)).map(([radio, { channels }]) => [radio, numbered(channels)]));
}

function payloadOf({ pylons, fuel, flare, chaff, gun }) {
  return { pylons: numbered(pylons), fuel: Number(fuel) || 0, flare: flare ?? 0, chaff: chaff ?? 0, gun: gun ?? 100 };
}

/** What a point of a base is called in both languages when nobody knows the name of that base. */
const BASE_POINT = 'BASE';

/** @param {import('../core/views.js').GroupView} group @returns {RoutePoint[]} the route as the mission has it */
export const routeOf = ({ route }, nameOfBase) => route.map((point, i) => pointOf(point, i, nameOfBase));

/** The first point has the name of its base when it has none of its own; the others are WP1, WP2… as in Mission Plan. */
function pointOf(point, i, nameOfBase) {
  const { x, y, altM, altRef, speedKmh, etaS, timeLocked, speedLocked, airbaseId } = point,
    lands = i > 0 && airbaseId !== null ? airbaseId : null,
    from = i === 0 && airbaseId !== null ? { leavesId: airbaseId } : {},
    usual = airbaseId === null ? `WP${i}` : (nameOfBase(airbaseId) ?? BASE_POINT);
  return { name: point.name.trim() || usual, x, y, altM, altRef, speedKmh, etaS, isTimed: timeLocked, isPaced: speedLocked,
    baseId: lands, ...from };
}
