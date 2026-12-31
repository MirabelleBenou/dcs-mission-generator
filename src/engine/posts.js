/**
 * The radar aircraft and the tankers that a draw puts on our side: at home, far from all that we know of the enemy and out of its reach,
 * each going round along the front as the mission starts. Which ones, the year and the country say; which tanker, those who fly.
 */

import { distance, headingTo, lengthInCircle } from '../core/geo.js';
import { castTankers, fitOf, isRefuelled, levelFor } from '../core/refuelling.js';
import { circuitOf, supports, typesNearest } from '../core/support.js';
import { LONG_WAY_FROM_ENEMY_M, SAFE_MARGIN_M } from '../core/limits.js';
import { distanceToPath, samplesOf, travel } from './geometry.js';
import { kindOfSlot } from './names.js';
import { between } from './random.js';

const KINDS = ['awacs', 'tanker'];
/** How far from the objective one looks, and how far to the side of our base: further only when there is nothing nearer. */
const STAGES = [{ awayM: [90000, 160000], spreadDeg: 70 }, { awayM: [90000, 230000], spreadDeg: 110 },
  { awayM: [90000, 300000], spreadDeg: 180 }];
/** The usual length of a circuit, then shorter ones where the map or our ground has no room for it. */
const LENGTHS_M = [60000, 40000, 25000];
const TRIES = 60;
const PLACES_TO_COMPARE = 10;
/** Two of them do not share the same sky. */
const APART_M = 25000;
const LOOK_EVERY_M = 5000;
/** It comes to its circuit from so far before it: see `add_support`. */
const LEAD_M = 5000;
const OVER_GROUND_M = 1500;

/**
 * @typedef {object} Post
 * @property {string} slot `awacs`, `tanker`, or `tanker2` when nobody gives fuel to everybody
 * @property {import('../core/support.js').SupportKind} kind
 * @property {string} type @property {string} country
 * @property {{ x: number, y: number }} from @property {{ x: number, y: number }} to
 * @property {{ altM?: number, speedKmh?: number }} level when those who take fuel there cannot follow it at its usual one
 * @property {number} distanceM to the nearest place where somebody of the enemy stands or passes
 */

/**
 * @param {(slot: string, retry: number) => () => number} random
 * @param {object} need { scene, forces, flights, circles, tries }: what the enemy fields, who flies, every range of the enemy, and how
 *   many times each slot was asked again
 * @returns {{ posts: Post[], refused: object[] }}
 */
export function placePosts(random, world, need) {
  const { order: { side, extras }, mission, state } = world, { tries } = need;
  if (!KINDS.some((kind) => extras[kind])) return { posts: [], refused: [] };
  const kept = mission.groups.filter((g) => g.meta?.source === 'generated' && g.meta.role === 'support' && !g.dead);
  const casts = KINDS.filter((kind) => extras[kind]).map((kind) => castOf(world, need.flights, kind, kept));
  const there = supports(state, side).map((group) => circuitOf(state, group)).filter(Boolean).map(({ from, to }) => [from, to ?? from]);
  const wanted = casts.flatMap((cast) => cast.wanted), placed = new Map(), isFree = freeSky(world, need);
  const place = (one, retry) => {
    const others = [...placed].filter(([slot, circuit]) => circuit && slot !== one.slot).map(([, { from, to }]) => [from, to]);
    placed.set(one.slot, placeCircuit(random(one.slot, retry), world, need, { ...one, isFree, skies: [...there, ...others] }));
  };
  wanted.forEach((one) => place(one, 0));
  // the one that is asked again comes last, around the others: that is what keeps the others still
  wanted.filter(({ slot }) => tries[slot]).forEach((one) => place(one, tries[one.slot]));
  const lost = wanted.filter(({ slot }) => !placed.get(slot));
  return {
    posts: wanted.filter((one) => !lost.includes(one)).map((one) => ({ ...one, ...placed.get(one.slot) })),
    refused: [...casts.flatMap((cast) => cast.refused),
      ...lost.map(({ kind }) => ({ role: kind, code: 'NO_SAFE_CIRCUIT', params: { distanceM: LONG_WAY_FROM_ENEMY_M } }))],
  };
}

/** Which aircraft for this; the one that stays from an earlier draw is counted, whoever changed it. */
function castOf({ state, tables, order: { side, date } }, flights, kind, kept) {
  const mine = kept.filter((g) => kindOfSlot(g.meta.slot) === kind);
  const year = Number(date.slice(0, 4)), { types, lacks, years } = typesNearest({ state, tables }, { side, kind, year });
  const said = (why, params) => ({ role: kind, code: why, ...(params && { params }) });
  // one of another time is there because its box was ticked, and it is said
  const strange = (some) => (years ? some.map(({ type }) => said('OF_OTHER_YEARS', { type, from: years[0], until: years[1], year })) : []);
  if (kind === 'awacs') {
    const first = mine.length ? [] : types.slice(0, 1);
    return { wanted: first.map((one) => ({ slot: kind, kind, ...one, level: {} })),
      refused: lacks && !mine.length ? [said(lacks)] : strange(first) };
  }
  const flown = [...new Set(flights.toSorted((a, b) => (a.crew === 'ai') - (b.crew === 'ai')).map(({ type }) => type))];
  const unserved = flown.filter((type) => isRefuelled(tables, type) && !mine.some((g) => fitOf(tables, g.units[0].type, type).can));
  if (mine.length && !unserved.length) return { wanted: [], refused: [] };
  if (lacks) return { wanted: [], refused: [said(lacks)] };
  const { casts, without } = castTankers(tables, types, unserved);
  const taken = new Set(mine.map((g) => g.meta.slot)), slots = [kind, `${kind}2`, `${kind}3`].filter((slot) => !taken.has(slot));
  return {
    wanted: casts.map(({ clients, ...one }, i) => ({ slot: slots[i], kind, ...one, level: levelFor(tables, one.type, clients) })),
    refused: [...strange(casts), ...without.map((type) => said('NO_TANKER_FOR', { type })),
      ...(flown.length && !flown.some((type) => isRefuelled(tables, type)) ? [said('NOBODY_REFUELS')] : [])],
  };
}

/** Every place where somebody of the enemy stands, and every way that he takes: what was there, and what this draw puts. */
function enemyWays({ mission, enemy }, { scene: { objective }, forces }) {
  const wayOf = ({ x, y, route = [], road = [] }) => [{ x, y }, ...route, ...road];
  const { advance } = objective, comes = advance?.from && advance.by !== 'friends' ? [[advance.from, objective]] : [];
  const drawn = forces.groups.filter(({ slot }) => slot !== 'friendly').flatMap((plan) => [plan, ...(plan.guard ?? [])]);
  return [...mission.groups.filter((g) => g.side === enemy && !g.dead).map(wayOf), wayOf(objective),
    ...[...(objective.guard ?? []), ...drawn, ...(forces.fighters ? [forces.fighters] : [])].map(wayOf), ...comes];
}

const fromWay = (p, way) => (way.length > 1 ? distanceToPath(p, way) : distance(p, way[0]));

/**
 * Whether a circuit is at home, far enough and out of reach, and how far from the enemy it is.
 * @returns {(ends: object[], altM: number) => number|null} the distance to the nearest of the enemy, or null when it will not do
 */
function freeSky(world, need) {
  const { terrain, line, enemy, order: { side }, mission: { airfields } } = world;
  const ways = enemyWays(world, need);
  const nearestM = (p, whose) => airfields.reduce((least, a) => (a.side === whose ? Math.min(least, distance(a, p)) : least), Infinity);
  // without a front line, a place is of the side that has the nearest airfield
  const isHome = line ? (p) => line.depthM(p, side) > 0 : (p) => nearestM(p, side) <= nearestM(p, enemy);
  const enemyM = (p) => ways.reduce((least, way) => Math.min(least, fromWay(p, way)), Infinity);
  return ([from, to], altM) => {
    if (![from, to].every((p) => terrain.ground(p) !== 'outside')) return null;
    const lead = travel(from, headingTo(to, from), LEAD_M), flown = samplesOf([lead, to], LOOK_EVERY_M);
    if (need.circles.some((c) => lengthInCircle(lead, to, c, c.reachM + SAFE_MARGIN_M))) return null;
    if (!flown.every(isHome) || flown.some((p) => (terrain.altitudeM?.(p) ?? 0) > altM - OVER_GROUND_M)) return null;
    const metres = Math.min(...flown.map(enemyM));
    return metres > LONG_WAY_FROM_ENEMY_M ? metres : null;
  };
}

/** The nearest of a few circuits that will do: to the objective for a radar aircraft, to the way of the players for a tanker. */
function placeCircuit(random, world, { scene: { objective, base } }, { kind, type, level, isFree, skies }) {
  const home = headingTo(objective, base), altM = level.altM ?? world.tables.airSupport.posts[type].altM;
  const costOf = (centre) => distance(centre, objective) + (kind === 'tanker' ? distance(centre, base) : 0);
  for (const { awayM, spreadDeg } of STAGES) {
    let best = null;
    for (let i = 0, seen = 0; i < TRIES && seen < PLACES_TO_COMPARE; i++) {
      const centre = travel(objective, home + between(random, -spreadDeg, spreadDeg), between(random, ...awayM));
      if (world.terrain.ground(centre) === 'outside') continue;
      const need = { centre, objective, altM, isFree, skies };
      const found = LENGTHS_M.reduce((done, lengthM) => done ?? circuitAt(world, { ...need, lengthM }), null);
      if (!found) continue;
      seen++;
      const cost = costOf(centre);
      if (!best || cost < best.cost) best = { ...found, cost };
    }
    if (best) return { from: best.from, to: best.to, distanceM: best.distanceM };
  }
  return null;
}

/** Along the front: across the way to the line, or to the objective on a map without one. */
function circuitAt({ line }, { centre, lengthM, objective, altM, isFree, skies }) {
  const acrossDeg = headingTo(centre, line?.nearestTo(centre) ?? objective) + 90;
  const [from, to] = [180, 0].map((side) => travel(centre, acrossDeg + side, lengthM / 2));
  const isShared = skies.some((sky) => samplesOf([from, to], LOOK_EVERY_M).some((p) => fromWay(p, sky) < APART_M));
  const distanceM = isShared ? null : isFree([from, to], altM);
  return distanceM === null ? null : { from, to, distanceM };
}
