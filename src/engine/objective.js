/** Where the mission happens: the base of the players, and the objective the enemy holds. */

import { distance, headingTo } from '../core/geo.js';
import { airfieldDefencePoints, runwayOf } from './airfield.js';
import { bestLevel, chooseAirfieldLevel, objectiveGroups } from './force.js';
import { isInSession } from './bases.js';
import { travel } from './geometry.js';
import { placeUnits } from './ground.js';
import { OBJECTIVE_KINDS } from './kinds.js';
import { BASE_MARGIN_M, FAR_FROM_ASKED_M } from '../core/limits.js';
import { siteAt, viewScore } from './place.js';
import { between, pick } from './random.js';
import { findTemplate } from './templates.js';
import { circleOf, covers, isLongArm } from '../core/threats.js';

const POINT_TRIES = 4000;
const SITE_TRIES = 500;
const SITES_TO_COMPARE = { usual: 8, forAView: 30 };
const ROAD_WITHIN_M = 1500;
/** A plant stands beside a road, as long as there is such a place. */
const ROAD_TO_BUILDINGS_M = 400;
const TOWN_CLEARANCE_M = 1500;
const TOWN_NEAR_M = 6000;
const SEARCH_RINGS_M = [FAR_FROM_ASKED_M, 6000, 12000, 20000];
/** How much further than the session allows, when a base has nothing of the enemy within reach. */
const FURTHER_M = 150000;
const TOWN_RADIUS_M = 1800;
const BUILDING = { minLengthM: 30, maxLengthM: 160, minWidthM: 14 };
const BASE_CLEARANCE_M = 6000;
/** These want to see far: a height is worth more to them than a road or a town. */
const WANT_A_VIEW = new Set(['earlyWarning', 'radioRelay']);
const VIEW_WORTH_M = 20;
/** The decks that were measured are 15 or 16 m wide. */
const DECK_WIDTH_M = 16;

/**
 * @typedef {object} Scene
 * @property {string} kind one of the thirteen, or 'given' for what the user chose
 * @property {object} base { x, y, airfield }
 * @property {object} objective { x, y, radiusM } and what makes it: { template, units }, { target } or { airfield, runway, level }
 */

/**
 * Tries the kinds in turn, each from the likeliest bases, and keeps the first place that holds.
 * A failure is told as the likeliest base met it.
 * @returns {Scene|{ code: string, params?: object }}
 */
export function chooseScene(world, random, bases) {
  const { kind: wanted, near } = world.order.objective;
  const kinds = wanted === 'any' ? shuffle(random, OBJECTIVE_KINDS) : [wanted];
  if (!bases.length) return { code: 'NO_BASE' };
  // the best bases first, with every kind
  const tiers = [...new Set(bases.map(({ tier }) => tier))].map((tier) => bases.filter((base) => base.tier === tier));
  const mayReach = (base) => !near || isInSession(world, travel(near, headingTo(near, base), SEARCH_RINGS_M.at(-1)), base);
  const tryAll = (asked, isWorth) => {
    let failure = null;
    for (const tier of tiers) {
      const scene = tryKinds(asked, random, kinds, tier.filter(isWorth));
      if (scene && !scene.code) return scene;
      failure = failure || scene;
    }
    return failure || { code: 'NO_PLACE' };
  };
  const scene = tryAll(world, mayReach);
  // a base that no session joins with the place that was asked, or with the side of the enemy: the mission is made, and that is said
  const isAsked = near || world.players.flights.some((f) => f.base);
  return scene.code && isAsked ? tryAll({ ...world, isTooFar: true }, () => true) : scene;
}

function tryKinds(world, random, kinds, bases) {
  let failure = null;
  for (const kind of kinds) {
    const search = SEARCHES[kind] || searchSite;
    for (const base of bases) {
      const objective = search(world, random, kind, base);
      if (!objective.code) return { kind, base, objective };
      failure = failure || objective;
    }
  }
  return failure;
}

function searchSite(world, random, kind, base) {
  const { canSuppress } = world.players;
  const { groups, code } = objectiveGroups(kind, world.budget, world.means, { canSuppress, sam: world.order.objective.sam });
  if (code) return { code, ...(code === 'NOT_IN_SERVICE' && { params: { year: world.means.year } }) };
  let failure = null;
  for (const group of groups) {
    const found = searchPlace(world, random, kind, group, base);
    if (!found.code) return found;
    failure = failure || found;
  }
  return failure;
}

/** Compares a few places where this group would stand, and keeps the likeliest. */
function searchPlace(world, random, kind, group, base) {
  const { means, terrain } = world;
  const layout = random() < 0.5 && findTemplate(group.templateId, means.tables).layouts.length > 1 ? 'B' : 'A';
  const template = means.resolve(group.templateId, group.level, layout);
  const reachesBase = (p) => isLongArm(template.rangeM) && covers(circleOf({ ...template, ...p }), base, BASE_MARGIN_M);
  const accept = (p) => isAllowed(world, p, base) && !reachesBase(p);
  const rules = { side: world.enemy, face: base, roadWithinM: template.family === 'any' ? ROAD_TO_BUILDINGS_M : ROAD_WITHIN_M, accept };
  const wanted = WANT_A_VIEW.has(kind) && terrain.altitudeM ? SITES_TO_COMPARE.forAView : SITES_TO_COMPARE.usual;
  let best = null;
  let seen = 0;
  let tried = 0;
  for (let i = 0; i < POINT_TRIES && tried < SITE_TRIES && seen < wanted; i++) {
    const point = drawPoint(random, Math.max(i / POINT_TRIES, tried / SITE_TRIES), world, base);
    if (!isPossible(world, point, base)) continue;
    if (terrain.ground(point) !== 'free' || ringTouches(terrain, point, TOWN_CLEARANCE_M, 'town')) continue;
    if (++tried > SITE_TRIES / 2 && !best) rules.roadWithinM = ROAD_WITHIN_M;
    const site = siteAt(world, template, point, rules);
    if (!site) continue;
    seen++;
    const score = random() + (ringTouches(terrain, point, TOWN_NEAR_M, 'town') ? 1 : 0) + (site.roadM < 700 ? 0.6 : 0)
      + (terrain.roads.coverage(point) === 'fine' ? 1.5 : 0)
      + (WANT_A_VIEW.has(kind) ? viewScore(terrain, point, base) / VIEW_WORTH_M : 0);
    if (!best || score > best.score) best = { score, site };
  }
  return best ? withinBudget(world, template, best.site) : { code: 'NO_PLACE' };
}

/** Levels are nested, so a lower one stands where the higher one did. */
function withinBudget(world, template, site) {
  const left = world.budgetAt(site);
  if (template.threatPoints <= left) return { ...site, template };
  const group = bestLevel(template.id, left, world.means);
  if (!group) return { code: 'BUDGET_SPENT' };
  const lighter = world.means.resolve(group.templateId, group.level, template.layout);
  return { ...site, units: placeUnits(lighter.units, site, site.headingDeg), radiusM: lighter.radiusM, template: lighter };
}

/** Near a place, the nearest bridge. Anywhere, one whose deck was measured if there is one: a zone drawn around another may miss it. */
function searchBridge(world, random, kind, base) {
  const { bridges } = world.terrain;
  const best = world.order.objective.near ? bridges : bridges.filter((b) => b.measured);
  const found = pickOnMap(world, random, base, best) || pickOnMap(world, random, base, bridges);
  if (!found) return { code: 'NO_BRIDGE' };
  const { x, y, headingDeg, lengthM, measured } = found;
  return { x, y, radiusM: lengthM / 2, target: { kind, x, y, headingDeg, lengthM, ...(measured && { widthM: DECK_WIDTH_M }) } };
}

/** Large buildings are only known where the map was read closely: look around the towns there. */
function searchBuilding(world, random, kind, base) {
  const { terrain } = world;
  const { near } = world.order.objective;
  const isRead = (town) => inReach(world, town, base) && terrain.roads.coverage(town) === 'fine';
  const centres = near ? [near] : shuffle(random, terrain.towns.filter(isRead));
  for (const centre of centres.slice(0, 12)) {
    for (const radius of near ? SEARCH_RINGS_M : [TOWN_RADIUS_M]) {
      const large = terrain.buildings.near(centre, radius).filter((b) => b.lengthM >= BUILDING.minLengthM
        && b.lengthM <= BUILDING.maxLengthM && b.widthM >= BUILDING.minWidthM && isAllowed(world, b, base));
      if (!large.length) continue;
      const b = near ? large[0] : pick(random, large);
      return {
        x: b.x, y: b.y, radiusM: b.lengthM / 2,
        target: { kind, x: b.x, y: b.y, headingDeg: b.headingDeg, lengthM: b.lengthM, widthM: b.widthM },
      };
    }
  }
  return { code: 'NO_BUILDING' };
}

function searchRunway(world, random, kind, base) {
  const { mission, means, enemy } = world;
  const homes = [base, ...world.players.flights.map((f) => f.base)].map((b) => b && b.airfield && b.airfield.id);
  const theirs = mission.airfields.filter((a) => a.runways.length && !homes.includes(a.id)
    && a.side === (hasSide(mission, enemy) ? enemy : null));
  const airfield = pickOnMap(world, random, base, theirs, true);
  if (!airfield) return { code: 'NO_AIRFIELD' };
  return runwayObjective(world, airfield, runwayOf(airfield));
}

/** An airfield to strike: the runway is the target, and its defence takes what it can of the budget. */
export function runwayObjective({ means, budgetAt }, airfield, runway) {
  const level = chooseAirfieldLevel((l) => airfieldDefencePoints(l, means), budgetAt(runway), means.difficulty);
  return { x: runway.x, y: runway.y, radiusM: runway.lengthM / 2, airfield, runway, level };
}

const hasSide = ({ airfields }, side) => airfields.some((a) => a.side === side);

const SEARCHES = { bridge: searchBridge, building: searchBuilding, runway: searchRunway };

/** One of the objects DCS already drew: the nearest to the wanted place, or any the players can reach. */
function pickOnMap(world, random, base, list, isAirfield = false) {
  const { near } = world.order.objective;
  if (near) {
    const sorted = list.map((o) => ({ o, d: distance(o, near) }))
      .filter((e) => e.d <= SEARCH_RINGS_M.at(-1) && isPossible(world, e.o, base)).sort((a, b) => a.d - b.d);
    return sorted.length ? sorted[0].o : null;
  }
  const inRange = list.filter((o) => inReach(world, o, base) && (isAirfield || isOnEnemySide(world, o, base)));
  const covered = inRange.filter((o) => world.terrain.roads.coverage(o) === 'fine');
  if (world.isTooFar) return inRange.toSorted((a, b) => distance(a, base) - distance(b, base))[0] ?? null;
  return inRange.length ? pick(random, covered.length ? covered : inRange) : null;
}

const inReach = (world, p, base) => {
  const d = distance(p, base);
  const { minM, maxM } = world.players.reach;
  return d >= minM * 0.7 && d <= maxM + (world.isTooFar ? FURTHER_M : 0) && isPossible(world, p, base);
};

/** A place that the players reach in the session, unless they asked for one that they do not. */
const isPossible = (world, p, base) => world.isTooFar || isInSession(world, p, base);
const isAllowed = (world, p, base) => isPossible(world, p, base) && isOnEnemySide(world, p, base);

/** Closer to an enemy airfield than to one of ours, when the mission says whose they are. */
function isOnEnemySide(world, point, base) {
  const { mission, order, enemy } = world;
  if (distance(point, base) < BASE_CLEARANCE_M) return false;
  if (order.objective.near || !hasSide(mission, enemy)) return true;
  const nearestM = (side) => Math.min(...mission.airfields.filter((a) => a.side === side).map((a) => distance(a, point)));
  return nearestM(enemy) < nearestM(order.side);
}

/** Around the wanted place, wider and wider; or anywhere the players can reach, and further and further when there is nothing there. */
function drawPoint(random, progress, { order, players: { reach }, isTooFar }, base) {
  const { near } = order.objective;
  if (near) return travel(near, random() * 360, random() * SEARCH_RINGS_M[Math.floor(progress * SEARCH_RINGS_M.length)]);
  return travel(base, random() * 360, between(random, reach.minM, reach.maxM + (isTooFar ? progress * FURTHER_M : 0)));
}

function ringTouches(terrain, point, radiusM, ground) {
  for (let d = Math.min(500, radiusM); d <= radiusM; d += 500) {
    for (let a = 0; a < 360; a += 45) if (terrain.ground(travel(point, a, d)) === ground) return true;
  }
  return false;
}

function shuffle(random, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
