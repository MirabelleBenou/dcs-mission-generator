/**
 * The mission as a model reads it: short, in plain JSON, every thing with the number that an operation takes and the place where it is.
 * What the mission holds was written by somebody, maybe a stranger: it goes out as data, and says so. No DOM.
 */
import { check } from '../../core/checks.js';
import { heldGroups } from '../../core/locks.js';
import { runOperation } from '../../core/ops/registry.js';
import { briefing, clock, groupOfUnit, groups, weather } from '../../core/views.js';
import { lastForm } from '../panels/asked.js';
import { kindOfSlot } from '../../engine/names.js';
import { objectiveOf } from '../titles.js';
import { hourOf } from './order.js';
import { whereabouts } from './places.js';

const MOST_GROUPS = 60;
const MOST_TEXT = 600;

/** « 4 × T-55, 1 × Ural-375 », by the types of DCS: those that an operation takes. */
function makeUp({ units }) {
  const count = new Map();
  units.forEach(({ type }) => count.set(type, (count.get(type) ?? 0) + 1));
  return [...count].map(([type, n]) => `${n} x ${type}`).join(', ');
}

/** Where a group comes from: the draw, the hand of the user, or the file that he opened. */
export const sourceOf = ({ meta }) => ({ generated: 'draw', placed: 'user' }[meta?.source] ?? 'file');

/** One group in a line. @param {{ state: object, terrain: object | null, held?: Set<number> }} where */
export function groupLine({ state, terrain, held = heldGroups(state) }, group) {
  const { id, name, side, category, players, lateActivation, meta, route } = group;
  return { id, name, side, category, units: makeUp(group), where: whereabouts(terrain, group), from: sourceOf(group),
    ...(players && { players }), ...(lateActivation && { lateActivation }), ...(held.has(id) && { locked: true }),
    ...(meta?.slot && { part: kindOfSlot(meta.slot) }), ...(meta?.template && { template: meta.template }),
    ...(route?.length > 1 && { waypoints: route.length - 1 }) };
}

/** Where a flight starts from: an airfield, or the ship or the pad that it stands on. Undefined in the air, and in the open. */
export function baseNameOf(state, { theatres: { theatres } }, { route }) {
  const [start = {}] = route, pad = start.padUnitId && groupOfUnit(state, start.padUnitId);
  return pad ? pad.name : theatres[state.theatre]?.airports?.[start.airbaseId];
}

/** What the last draw was asked, in the words of `draw_mission`. */
function lastOrder(state) {
  const form = lastForm(state);
  if (!form) return undefined;
  const { genre, side, sessionMin, difficulty, objective, near, flights, patrols, fighters, friendly } = form;
  const { kind = objective } = state.meta.generator.summary ?? {};
  return { genre, side, session_min: sessionMin, difficulty, objective: { kind, ...(near && { near }) },
    patrols, fighters, friendly, flights: flights.map(({ type, count, role, crew, for: serves }) => ({ aircraft: type, count,
      ...(role && { role }), ...(crew && { crew }), ...(serves !== undefined && { serves }) })) };
}

/**
 * The mission in some forty lines. Groups are listed while there are few of them; the rest is for `list_objects` to give.
 * @param {{ state: object, terrain: object | null, tables: object }} where @param {{ isFresh?: boolean }} [known]
 */
export function missionSummary({ state, terrain, tables }, { isFresh = false } = {}) {
  const { mission, kept, warnings } = runOperation({ state, terrain, tables }, 'describe_mission', {});
  const all = groups(state), held = heldGroups(state), objective = objectiveOf(state), { date, startS } = clock(state);
  const { title, situation } = briefing(state), { preset, temperatureC, winds, dynamic, fog } = weather(state);
  return {
    map: state.theatre, ground: terrain ? (terrain.isBare ? 'only the airfields of this map are known' : 'known') : 'not loaded',
    ...(isFresh && { empty: 'no mission is open: what is proposed will start one' }),
    date, start: hourOf(startS), title, ...(situation && { situation: short(situation) }),
    weather: { dynamic, preset, temperatureC, groundWind: winds?.[0], ...(fog && { fog }) },
    count: mission.groups, objective: objective && { ...objective.ref, where: whereabouts(terrain, objective) },
    lastDraw: lastOrder(state), sentences: mission.sentences,
    groups: all.length <= MOST_GROUPS ? all.map((group) => groupLine({ state, terrain, held }, group))
      : `${all.length} groups: ask list_objects for those you need`,
    ...(kept.length && { keptAsIs: kept }), ...(warnings.length && { toKnow: warnings.map(({ code }) => code) }),
    checks: findings({ state, terrain, tables }).map(({ code }) => code),
  };
}

const short = (text) => (text.length > MOST_TEXT ? `${text.slice(0, MOST_TEXT)}…` : text);

/** What the checks have against a mission. */
export const findings = ({ state, terrain, tables }) => check(state, { terrain, tables }).filter((one) => one.state === 'toSee');

/** What they have against the draft and had not against the mission: each with what was found, without what was there before. */
export function newFindings(before, after) {
  const was = new Map(findings(before).map((one) => [one.code, new Set((one.params.found ?? [one.params]).map(keyOf))]));
  return findings(after).flatMap((one) => {
    const old = was.get(one.code), found = (one.params.found ?? [one.params]).filter((each) => !old?.has(keyOf(each)));
    return found.length ? [{ ...one, params: { ...one.params, ...(one.params.found && { found }) } }] : [];
  });
}

const keyOf = (value) => JSON.stringify(value);

/** Plain JSON for a model: metres without decimals, nothing that is not there, and no more than it can read. */
export function written(value, most = Infinity) {
  const text = JSON.stringify(value, (key, item) => (item === null || item === undefined ? undefined
    : typeof item === 'number' && Math.abs(item) >= 1000 ? Math.round(item) : item));
  return text.length <= most ? text : `${text.slice(0, most)}… [cut: ${text.length - most} characters more; ask for less at a time]`;
}
