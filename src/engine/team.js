/** Who does what when several flights work together: the part of each, and what does not go together, which is said and stops nobody. */

import { CARRIES, isShut, roleOptions, tooRecent } from '../core/roles.js';
import { takesSquad } from '../core/transport.js';
import { assignment } from '../core/loadouts.js';
import { roleOf } from '../core/tasks.js';
import { GENRES } from './genres.js';
import { isUnarmed } from './tasks.js';

/** What `add_flight` calls each role of an order. */
const CORE_ROLES = { strike: 'strike', support: 'cas', sead: 'sead', cap: 'cap', escort: 'escort' };
const AS_ASKED = Object.fromEntries(Object.entries(CORE_ROLES).map(([asked, core]) => [core, asked]));
const STRIKERS = new Set(['strike', 'support']);
const coreRoleOf = (role) => (role === CARRIES ? CARRIES : CORE_ROLES[role]);
/** What the planes without a role are given, one after the other: what is still missing comes first. */
const MISSING_FIRST = { airDefence: ['sead', 'strike', 'cap'], transport: ['support', 'cap', 'sead', 'strike'] };
const missingFirst = (genre) => MISSING_FIRST[genre] ?? [strikeIn(genre), 'cap', 'sead'];
/** In a mission of transport, a helicopter that takes nobody goes along with those that do. */
const BESIDE_THE_MEN = ['escort', 'support', 'strike'];
/** Against vehicles that fight or drive, the weapons of close support. */
const strikeIn = (genre) => (GENRES[genre].roles.includes('cas') ? 'support' : 'strike');

/**
 * @typedef {'main'|'attack'|'sead'|'cap'|'escort'} Part `main`: over the objective at H, the helicopters when there are some, and those who
 *   hunt radars when nobody else strikes; in a mission of transport, those who carry the men, and they alone; `attack`: the planes that
 *   open the way for the helicopters
 */

/**
 * Do these flights work together, each at its own hour? Those that nobody told apart, all helicopters or all planes, go to the objective
 * side by side, as a flight alone does. The order only names a flight that is there: the mission says who flies it, and what the last draw
 * had made of it with the others.
 */
const isTeam = (flights) => flights.some((f) => f.asked.role || crewIn(f) === 'ai' || isCover(roleInMission(f))
  || f.lastRole === 'sead' || (f.lastRole && flights.length > 1)) || new Set(flights.map((f) => f.category)).size > 1;

/** A helicopter that goes for radars goes over them: only a plane fires from afar. */
const strikes = ({ category, teamRole }) => STRIKERS.has(teamRole) || (teamRole === 'sead' && category === 'helicopter');
const carries = ({ teamRole }) => teamRole === CARRIES;
/** Those that an escort goes with. */
const isLed = (flight) => strikes(flight) || carries(flight);
/** In a mission of transport, can this one take a squad? */
const mayCarry = (order, { type, category, serves }, tables) => order.genre === 'transport' && category === 'helicopter' && !serves
  && takesSquad(tables, type);
/** Of its own pace, what an escort can fly at to stay beside the others. */
const PACE = { least: 0.6, most: 1.15 };
/** Can this flight go beside that one all the way? */
export const canFollow = (escort, led) => escort.category === led.category
  && led.kmh >= PACE.least * escort.kmh && led.kmh <= PACE.most * escort.kmh;
const isCover = (role) => role === 'cap' || role === 'escort';
/** What a flight that was there is for: what the last draw made of it, or the task that it has. */
const roleInMission = ({ group, lastRole }) => lastRole ?? (group ? AS_ASKED[roleOf(group.task)] : undefined);

/**
 * @param {object} order a read order
 * @param {object[]} flights as `readFlights` gives them, with `asked`: { role, crew }
 * @returns {{ isTeam: boolean, flights: object[], refused: object[] }} the flights with `part`, `rank` among those of the same part,
 *   `teamRole`, that of the order, `role`, that of the core, and `crew`
 */
export function readTeam(order, flights, tables) {
  const isOfCarriers = order.genre === 'transport' && flights.every((f) => mayCarry(order, f, tables));
  const isApart = order.players.together === false || !isTeam(flights);
  if (isApart && (order.genre !== 'transport' || isOfCarriers)) {
    return { isTeam: false, flights: flights.map((f) => ({ ...f, part: 'main', crew: 'players' })), refused: [] };
  }
  const year = Number(order.date.slice(0, 4));
  const said = [];
  const say = (code, params) => said.push({ role: 'flight', code, ...(params && { params }) });
  const taken = new Set();
  const named = flights.map((flight) => {
    const { type, asked, group } = flight;
    const whyNot = new Map(roleOptions(type, year, tables).map(({ role, why }) => [role, why]));
    if (order.genre === 'transport') whyNot.set(CARRIES, mayCarry(order, flight, tables) ? null : { code: 'NO_ROOM', params: {} });
    // who can take men and was told nothing else does
    const wanted = asked.role ?? (mayCarry(order, flight, tables) ? CARRIES : roleInMission(flight));
    const problem = wanted && !group && isShut(whyNot.get(wanted)) ? whyNot.get(wanted) : null;
    // a type before its time still does what it was made for
    const possible = [...whyNot].filter(([, why]) => !why).map(([one]) => one);
    const made = possible.length ? possible : [...whyNot].filter(([, why]) => why.code === 'NOT_YET').map(([one]) => one);
    const role = wanted && !problem ? wanted : null;
    if (role && flight.category === 'plane') taken.add(role);
    // asked for, although its weapons come later: it is flown with the first ones
    const isEarly = Boolean(role) && whyNot.get(role)?.code === 'NOT_YET';
    return { flight: { ...flight, ...(isEarly && { isEarly }) }, role, wanted, problem, can: (one) => made.includes(one) };
  }).map(({ flight, role, wanted, problem, can }) => {
    const { type } = flight;
    const teamRole = role ?? bestRole(order, flight, { taken, can: (one) => can(one) && !(problem && one === CARRIES) });
    if (problem && teamRole !== wanted) say('ROLE_NOT_POSSIBLE', { type, wanted, why: problem.code, ...problem.params });
    sayOfItsTime({ ...flight, teamRole }, { year, tables, say });
    return { ...flight, teamRole };
  });

  // nobody follows helicopters, or planes of another age, at the speed of a fighter: he keeps the sky over them
  const roles = named.map((f) => {
    // the one that it serves, or anybody who strikes
    const led = named.filter((other) => (f.serves ? other.slot === f.serves : isLed(other)));
    if (f.teamRole !== 'escort' || led.some((other) => isLed(other) && canFollow(f, other))) return f;
    const isOverRotors = f.category === 'plane' && led.filter(isLed).every((other) => other.category === 'helicopter');
    if (led.some(isLed)) say(isOverRotors ? 'ESCORT_AS_CAP' : 'OTHER_PACE', { type: f.type });
    return { ...f, teamRole: 'cap' };
  });
  // whoever is there for another flight does not go over the objective in its place
  const free = roles.filter((f) => !f.serves);
  const strikers = free.filter(strikes);
  const rotors = strikers.filter((f) => f.category === 'helicopter');
  const main = new Set((order.genre === 'transport' ? [free.filter(carries)]
    : [rotors, strikers, free.filter((f) => f.teamRole === 'sead')]).find((some) => some.length) ?? []);
  if (!main.size) say('NOBODY_TO_COVER');
  else if (!strikers.length && !['airDefence', 'transport'].includes(order.genre)) say('NOBODY_STRIKES');
  const partOf = (f) => (main.has(f) ? 'main' : strikes(f) ? 'attack' : f.teamRole);
  const parts = roles.map((f) => ({
    ...f, part: partOf(f), role: coreRoleOf(f.teamRole), crew: crewIn(f),
  }));
  const rankOf = (f, i) => parts.slice(0, i).filter((other) => other.part === f.part).length;
  return { isTeam: true, refused: said, flights: parts.map((f, i) => ({ ...f, rank: rankOf(f, i) })) };
}

/** Those whom an escort was for may have found no room, and that is said: it keeps the sky then, as one that nobody can follow does. */
export function withSomebodyToLead({ flights, others }) {
  const isLed = (escort) => [...flights, ...others.filter(({ part }) => part === 'attack')]
    .some((led) => (!escort.serves || led.slot === escort.serves) && canFollow(escort, led));
  let rank = others.filter(({ part }) => part === 'cap').length;
  return others.map((f) => (f.part !== 'escort' || isLed(f) ? f : asCover(f, rank++)));
}

/** A flight that has nobody to go with, or nothing to strike, keeps the sky. @param {number} rank among those who do */
export const asCover = (flight, rank) => ({ ...flight, teamRole: 'cap', part: 'cap', role: CORE_ROLES.cap, rank });

/** What a new flight has that is not of that year, its model or else its weapons, and one that nothing arms. */
function sayOfItsTime({ type, category, group, teamRole, isEarly }, { year, tables, say }) {
  if (isUnarmed(tables, type) && teamRole !== CARRIES) say('UNARMED', { type });
  if (group) return;
  const model = tooRecent(type, year, tables);
  const { loadout } = assignment(tables, { category, type, role: coreRoleOf(teamRole), year, anyYear: isEarly });
  if (model) say('AIRCRAFT_TOO_RECENT', { type, year: model });
  else if (loadout?.from > year) say('WEAPONS_TOO_RECENT', { type, year: loadout.from });
}

/** Who flies it: whoever sits in it, when it is there. */
const crewIn = ({ group, asked }) => (group ? (group.players ? 'players' : 'ai') : asked.crew ?? 'players');

/** The role that suits a type best among the others: helicopters strike, and planes do what nobody does yet. */
function bestRole({ genre }, { category }, { taken, can }) {
  const strike = strikeIn(genre);
  if (genre === 'transport' && category === 'helicopter') return [CARRIES, ...BESIDE_THE_MEN].find(can) ?? 'escort';
  if (category === 'helicopter') return can(strike) || !can('cap') ? strike : 'cap';
  const wanted = missingFirst(genre);
  const role = wanted.find((one) => !taken.has(one) && can(one)) ?? wanted.find(can) ?? strike;
  taken.add(role);
  return role;
}

/** The points of the ground are for those who strike it: a flight that keeps the sky meets fighters. */
export const strikesGround = ({ part }) => !isCover(part);

/** The name of the flight that each support is there for. */
export function servedIn({ package: team }) {
  const names = new Map((team?.flights ?? []).map(({ groupId, name }) => [groupId, name]));
  return new Map((team?.flights ?? []).filter(({ forId }) => names.has(forId)).map(({ name, forId }) => [name, names.get(forId)]));
}
