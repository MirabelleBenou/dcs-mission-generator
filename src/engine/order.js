/** Reads the order: every field has a value to start from, and what makes no sense is named. */

import { FLIGHT_ROLES, TEAM_ROLES } from '../core/roles.js';
import { problemWith } from '../core/schema.js';
import { FORCE_SIZES } from './force_size.js';
import { LIFE_ORDER } from '../core/life.js';
import { GENRES } from './genres.js';
import { LEVELS } from './templates.js';

const ONE_OF = {
  period: ['coldWar', 'modern'],
  side: ['blue', 'red'],
  difficulty: LEVELS,
  lang: ['fr', 'en'],
};
/** Below, nobody would have the time to come back. */
export const SESSION_MIN = { least: 45, most: 360, usual: 120 };
/** From this year on, each genre has an enemy to compose, for both sides: before, the templates have hardly anything in service. */
export const FIRST_YEAR = 1961;
const PERIODS = {
  coldWar: { from: 1960, to: 1991, usual: '1985-06-15' },
  modern: { from: 1992, to: Infinity, usual: '2008-05-12' },
};
const FLIGHT_SIZE = 4;
const CREWS = ['players', 'ai'];
const MOST_PLAYERS = 100;
/** When two forces of a close support begin to fight: as the flights arrive, so many minutes before, or as the mission starts. */
export const FIGHT_STARTS = ['onArrival', 'before', 'atOnce'];
export const MINUTES_BEFORE = { least: 1, most: 10, usual: 3 };

/**
 * @param {object} order as the screen gives it; see ARCHITECTURE.md, section 8
 * @param {{ date: string, startS: number }} clock those of the mission: they hold when the order says nothing and the period agrees
 * @returns {{ order: object }|{ problem: { code: string, params?: object } }}
 */
export function readOrder(order, clock) {
  const wrong = Object.keys(ONE_OF).find((field) => order[field] !== undefined && !ONE_OF[field].includes(order[field]));
  if (wrong) return bad(wrong);
  const { genre = 'strike', lang = 'fr' } = order;
  if (!Object.hasOwn(GENRES, genre)) return { problem: { code: 'GENRE_NOT_YET', params: { genre } } };
  const { period = 'coldWar', side = 'blue', difficulty = 'normal', sessionMin = SESSION_MIN.usual, seed = '', extras = {} } = order;
  const objective = { kind: 'any', ...order.objective };
  const players = { flights: [], ...order.players };
  const date = order.date || usualDate(period, clock.date);
  const { startS = clock.startS } = order;
  if (!isInCalendar(date)) return bad('date');
  if (!(sessionMin >= SESSION_MIN.least && sessionMin <= SESSION_MIN.most)) return bad('sessionMin');
  if (objective.kind !== 'any' && !GENRES[genre].kinds.includes(objective.kind)) return bad('objective.kind');
  if (objective.near && !(Number.isFinite(objective.near.x) && Number.isFinite(objective.near.y))) return bad('objective.near');
  const { behindM } = objective;
  if (behindM && !(objective.near && behindM.length === 2 && behindM[0] <= behindM[1])) return bad('objective.behindM');
  if (!['short', 'medium', undefined].includes(objective.sam)) return bad('objective.sam');
  const isFlight = (f) => f.groupId !== undefined || (f.type && Number.isInteger(f.count) && f.count >= 1 && f.count <= FLIGHT_SIZE);
  if (!players.flights.every(isFlight)) return bad('players.flights');
  const roles = genre === 'transport' ? TEAM_ROLES : FLIGHT_ROLES;
  if (!players.flights.every((f) => isOneOf(f.role, roles))) return bad('players.flights.role');
  if (!players.flights.every((f) => isOneOf(f.crew, CREWS))) return bad('players.flights.crew');
  if (!players.flights.every((f, i) => isServed(f.for, i, players.flights))) return bad('players.flights.for');
  if (!players.flights.every(({ ship }) => ship === undefined || typeof ship?.template === 'string')) return bad('players.flights.ship');
  const sizes = Object.keys(FORCE_SIZES), { forces } = order;
  const wrongForce = ['enemy', 'friends'].find((who) => !isOneOf(forces?.[who], sizes));
  if (wrongForce) return bad(`forces.${wrongForce}`);
  const fight = order.fight && { starts: 'onArrival', ...order.fight };
  if (fight && !FIGHT_STARTS.includes(fight.starts)) return bad('fight.starts');
  if (fight?.starts === 'before') {
    fight.minutes ??= MINUTES_BEFORE.usual;
    if (!(fight.minutes >= MINUTES_BEFORE.least && fight.minutes <= MINUTES_BEFORE.most)) return bad('fight.minutes');
  }
  if (order.life && problemWith(LIFE_ORDER, order.life)) return bad('life');
  const { expected } = players;
  if (expected !== undefined && !(Number.isInteger(expected) && expected >= 1 && expected <= MOST_PLAYERS)) return bad('players.expected');
  return {
    order: { genre, lang, period, side, difficulty, sessionMin, date, startS, seed: String(seed), objective, players,
      ...(forces && { forces }), ...(fight && { fight }), extras: { fighters: false, patrols: false, friendly: false, ...extras } },
  };
}

/** Is the year one of the period that chooses the equipment? */
export function isInPeriod(date, period) {
  const year = Number(date.slice(0, 4));
  return year >= PERIODS[period].from && year <= PERIODS[period].to;
}

const usualDate = (period, ofMission) => (isInPeriod(ofMission, period) ? ofMission : PERIODS[period].usual);

/** A day that exists: a date moves the 30th of February to March, and no longer reads the same. */
function isInCalendar(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return false;
  const day = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date);
}

/** Whoever serves a flight says its place in the list; that one serves nobody itself. */
const isServed = (place, own, flights) => place === undefined || place === null
  || (Number.isInteger(place) && place !== own && Boolean(flights[place]) && (flights[place].for ?? null) === null);

/** Nothing said is an answer too. */
const isOneOf = (value, list) => value === undefined || value === null || list.includes(value);

const bad = (field) => ({ problem: { code: 'BAD_ORDER', params: { field } } });
