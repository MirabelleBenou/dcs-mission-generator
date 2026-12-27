/** Reads the order: every field has a value to start from, and what makes no sense is named. */

import { OBJECTIVE_KINDS } from './kinds.js';
import { LEVELS } from './templates.js';

const ONE_OF = {
  period: ['coldWar', 'modern'],
  side: ['blue', 'red'],
  difficulty: LEVELS,
};
const SESSION_MIN = { least: 30, most: 360, usual: 120 };
const YEAR_OF = { coldWar: '1985-06-15', modern: '2008-05-12' };
const FLIGHT_SIZE = 4;

/**
 * @param {object} order as the screen gives it; see ARCHITECTURE.md, section 8
 * @returns {{ order: object }|{ problem: { code: string, params?: object } }}
 */
export function readOrder(order) {
  const wrong = Object.keys(ONE_OF).find((field) => order[field] !== undefined && !ONE_OF[field].includes(order[field]));
  if (wrong) return bad(wrong);
  if (order.genre !== undefined && order.genre !== 'strike') return { problem: { code: 'GENRE_NOT_YET', params: { genre: order.genre } } };
  const { period = 'coldWar', side = 'blue', difficulty = 'normal', sessionMin = SESSION_MIN.usual, seed = '', extras = {} } = order;
  const objective = { kind: 'any', ...order.objective };
  const players = { flights: [], ...order.players };
  const date = order.date || YEAR_OF[period];
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return bad('date');
  if (!(sessionMin >= SESSION_MIN.least && sessionMin <= SESSION_MIN.most)) return bad('sessionMin');
  if (objective.kind !== 'any' && !OBJECTIVE_KINDS.includes(objective.kind)) return bad('objective.kind');
  if (objective.near && !(Number.isFinite(objective.near.x) && Number.isFinite(objective.near.y))) return bad('objective.near');
  const isFlight = (f) => f.groupId !== undefined || (f.type && f.count >= 1 && f.count <= FLIGHT_SIZE);
  if (!players.flights.every(isFlight)) return bad('players.flights');
  return {
    order: { genre: 'strike', period, side, difficulty, sessionMin, date, startS: order.startS, seed: String(seed), objective, players,
      extras: { fighters: false, patrols: false, friendly: false, ...extras } },
  };
}

const bad = (field) => ({ problem: { code: 'BAD_ORDER', params: { field } } });
