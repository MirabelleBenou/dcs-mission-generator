/** Who takes men somewhere in a mission of transport: how many each aircraft carries, and how many times it has to go. */

import { aircraftFacts } from '../core/budget.js';
import { assignment, fuelFor, takeOffMass } from '../core/loadouts.js';
import { get, list } from '../core/lua.js';
import { SQUAD } from '../core/ops/transport.js';
import { CARRIES } from '../core/roles.js';
import { longestWayM } from '../core/session.js';
import { typeInfo } from '../core/tables.js';
import { LEAST_SQUAD, massLeft, menFor, stopOfAi, takesSquad } from '../core/transport.js';
import { indexOf } from '../core/walk.js';

/** What a flight keeps in its tanks: this much more than its longest way, and never less than a third. */
const SPARE = { ways: 1.4, least: 1 / 3 };
/** One aircraft alone goes twice when the session has the time for it: one squad is no mission. */
const ALONE = 2;
/** What a stop takes players, from the last metres of the way in to the first ones out: a choice of ours. */
export const STOP_S = 3 * 60;
/** Of the groups that one sentence takes, the share that makes a success; below three groups, all of them. */
const SHARE = { enough: 0.75, from: 3 };
/** All the flights together take about so many men, for the server has to move them: with many aircraft, the squads are smaller. */
const MOST_MEN = { all: 80, leastEach: 4 };
/** The most groups that one sentence takes. */
export const MOST_GROUPS = 12;

/**
 * @typedef {object} Lift
 * @property {number} men in each group: never more than an aircraft takes
 * @property {number} groups one for each aircraft, or two for an aircraft alone
 * @property {number} trips how many times the crews who come have to go for all of them
 * @property {number} come how many aircraft of the flight have a crew
 * @property {number} [fuelShare] of its tanks, when full ones are too heavy with the men aboard
 */

/** What a new flight of this type can still take once it is loaded for a transport, and the fuel that it has. */
function asNew(tables, { type, category }, year) {
  const info = typeInfo(tables, category, type), { loadout } = assignment(tables, { category, type, role: CARRIES, year });
  const fuelKg = fuelFor(info, loadout?.fuelShare ?? 1);
  const mass = takeOffMass(tables, type, { pylons: loadout?.pylons ?? {}, fuelKg, gunPct: 100 });
  return mass && { leftKg: mass.maxKg - mass.massKg, fuelKg, tankKg: info.fuelKg };
}

/** The same for one that is there: its weapons and its fuel are those of its author. */
function asItIs(tables, state, { group }) {
  const { table } = indexOf(state.docs.mission.root).groups.get(group.id);
  const left = list(get(table, 'units')).map((unit) => massLeft(tables, unit)?.leftKg ?? null);
  return left.includes(null) ? null : { leftKg: Math.min(...left) };
}

/**
 * How many men go in each aircraft of a flight, and with how much fuel; null when a squad has no room in it, or when it is too heavy.
 * Where no table has its mass, a squad goes in.
 * @returns {{ men: number, fuelShare?: number } | null}
 */
export function squadOf({ tables, state }, flight, { year, longestM = 0 }) {
  const { type, category, group } = flight;
  if (category !== 'helicopter' || !takesSquad(tables, type)) return null;
  const most = menFor(tables, type, SQUAD), { manKg } = tables.transports;
  const load = group ? asItIs(tables, state, flight) : asNew(tables, flight, year);
  if (!load || load.leftKg >= most * manKg) return { men: most };
  const fits = (kg) => Math.min(most, Math.floor(kg / manKg));
  const shareFor = (men) => Math.floor((load.fuelKg - (men * manKg - load.leftKg)) / load.tankKg * 100) / 100;
  const needs = Math.max(SPARE.least, SPARE.ways * longestM / 1000 / (aircraftFacts(type, tables, category).rangeKm ?? Infinity));
  // nobody takes fuel out of a flight that is somebody's
  const men = load.tankKg ? Array.from({ length: most }, (_, i) => most - i).find((n) => shareFor(n) >= needs) ?? fits(load.leftKg)
    : fits(load.leftKg);
  if (men < LEAST_SQUAD) return null; // too heavily loaded to take anybody
  return { men, ...(men * manKg > load.leftKg && { fuelShare: shareFor(men) }) };
}

/**
 * The flights that carry, each with what it takes: one group for each aircraft, and as many trips as it takes the crews who come.
 * @param {object[]} flights those who carry
 * @param {{ players: { expected?: number }, date: string, sessionMin: number }} order
 */
export function withLift(world, flights, order) {
  const seats = flights.filter((f) => f.crew !== 'ai').reduce((sum, f) => sum + f.count, 0);
  const share = Math.min(1, (order.players.expected ?? seats) / (seats || 1)), year = Number(order.date.slice(0, 4));
  const squads = flights.map((flight) => squadOf(world, flight, { year, longestM: longestWayM(flight, order.sessionMin) }));
  const aircraft = flights.reduce((sum, { count }, i) => sum + (squads[i] ? count : 0), 0);
  const most = Math.max(MOST_MEN.leastEach, Math.floor(MOST_MEN.all / aircraft));
  return flights.map((flight, i) => {
    const squad = squads[i] && { ...squads[i], men: Math.min(squads[i].men, most) };
    if (!squad) return flight;
    const { count, crew } = flight, isAi = crew === 'ai';
    const come = isAi ? count : Math.max(1, Math.round(count * share));
    const groups = Math.min(MOST_GROUPS, count === 1 && !isAi ? ALONE : count);
    return { ...flight, lift: { ...squad, groups, come, trips: Math.ceil(groups / come) } };
  });
}

/** What the two stops of a flight take: with the AI, what it was seen to take with so many men, its approach included. */
export function stopsOf({ crew, lift: { men, groups } }) {
  if (crew !== 'ai') return { PICK: STOP_S, OBJ: STOP_S };
  const [PICK, OBJ] = ['pickUp', 'dropOff'].map((job) => stopOfAi(job, men * groups)).map(({ approachS, groundS }) => approachS + groundS);
  return { PICK, OBJ };
}

/** With fewer trips, fewer men: what the crews who come can take in so many. */
export const inTrips = ({ lift, ...flight }, most) => (!lift || lift.trips <= most ? { ...flight, ...(lift && { lift }) }
  : { ...flight, lift: { ...lift, trips: most, groups: Math.min(lift.groups, lift.come * most) } });

/** How many groups have to be on the ground in time: three in four, and all of them when they are only one or two. */
export const enoughOf = (groups) => (groups < SHARE.from ? groups : Math.ceil(groups * SHARE.enough));
