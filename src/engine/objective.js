/** Where the mission happens: the base of the players, and the objective the enemy holds. */

import { airfieldDefencePoints } from './airfield.js';
import { bestLevel, chooseAirfieldLevel, objectiveGroups } from './force.js';
import { distance } from '../core/geo.js';
import { travel } from './geometry.js';
import { placeUnits } from './ground.js';
import { OBJECTIVE_KINDS } from './kinds.js';
import { siteAt } from './place.js';
import { between, pick } from './random.js';
import { findTemplate } from './templates.js';

const POINT_TRIES = 4000;
const SITE_TRIES = 500;
const SITES_TO_COMPARE = 8;
const ROAD_WITHIN_M = 1500;
/** A plant stands beside a road, as long as there is such a place. */
const ROAD_TO_BUILDINGS_M = 400;
const TOWN_CLEARANCE_M = 1500;
const TOWN_NEAR_M = 6000;
const SEARCH_RINGS_M = [2500, 6000, 12000, 20000];
const TOWN_RADIUS_M = 1800;
const BUILDING = { minLengthM: 30, maxLengthM: 160, minWidthM: 14 };
const BASE_CLEARANCE_M = 6000;
const BASE_MARGIN_M = 4000;
/** The decks that were measured are 15 or 16 m wide. */
const DECK_WIDTH_M = 16;

/**
 * @typedef {object} Scene
 * @property {string} kind one of the thirteen, or 'given' for what the user chose
 * @property {object} base { x, y, airfield }
 * @property {object} objective { x, y, radiusM } and what makes it: { template, units }, { target } or { airfield, level }
 */

/**
 * Tries the kinds in turn, each from the likeliest bases, and keeps the first place that holds.
 * A failure is told as the likeliest base met it.
 * @returns {Scene|{ code: string }}
 */
export function chooseScene(world, random, bases) {
  const { kind: wanted } = world.order.objective;
  const kinds = wanted === 'any' ? shuffle(random, OBJECTIVE_KINDS) : [wanted];
  let code = null;
  if (!bases.length) return { code: 'NO_BASE' };
  for (const kind of kinds) {
    const search = SEARCHES[kind] || searchSite;
    for (const base of bases) {
      const objective = search(world, random, kind, base);
      if (!objective.code) return { kind, base, objective };
      code = code || objective.code;
    }
  }
  return { code };
}

function searchSite(world, random, kind, base) {
  const groups = objectiveGroups(kind, world.budget, world.means);
  if (!groups.length) return { code: 'BUDGET_SPENT' };
  let failure = null;
  for (const group of groups) {
    const found = searchPlace(world, random, group, base);
    if (!found.code) return found;
    failure = failure || found;
  }
  return failure;
}

/** Compares a few places where this group would stand, and keeps the likeliest. */
function searchPlace(world, random, group, base) {
  const { means, order, terrain } = world;
  const layout = random() < 0.5 && findTemplate(group.templateId, means.tables).layouts.length > 1 ? 'B' : 'A';
  const template = means.resolve(group.templateId, group.level, layout);
  const reachesBase = (p) => template.rangeM > 0 && distance(p, base) <= template.rangeM + BASE_MARGIN_M;
  const accept = (p) => isOnEnemySide(world, p, base) && !reachesBase(p);
  const rules = { side: means.side, face: base, roadWithinM: template.family === 'any' ? ROAD_TO_BUILDINGS_M : ROAD_WITHIN_M, accept };
  let best = null;
  let seen = 0;
  let tried = 0;
  for (let i = 0; i < POINT_TRIES && tried < SITE_TRIES && seen < SITES_TO_COMPARE; i++) {
    const point = drawPoint(random, Math.max(i / POINT_TRIES, tried / SITE_TRIES), order.objective.near, base, world.reach);
    if (terrain.ground(point) !== 'free' || ringTouches(terrain, point, TOWN_CLEARANCE_M, 'town')) continue;
    if (++tried > SITE_TRIES / 2 && !best) rules.roadWithinM = ROAD_WITHIN_M;
    const site = siteAt(world, template, point, rules);
    if (!site) continue;
    seen++;
    const score = random() + (ringTouches(terrain, point, TOWN_NEAR_M, 'town') ? 1 : 0) + (site.roadM < 700 ? 0.6 : 0)
      + (terrain.roads.coverage(point) === 'fine' ? 1.5 : 0);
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

/** A bridge whose deck was measured, if there is one: a zone drawn around another may miss it. */
function searchBridge(world, random, kind, base) {
  const { bridges } = world.terrain;
  const found = pickOnMap(world, random, base, bridges.filter((b) => b.measured)) || pickOnMap(world, random, base, bridges);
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
        && b.lengthM <= BUILDING.maxLengthM && b.widthM >= BUILDING.minWidthM && isOnEnemySide(world, b, base));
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
  const { mission, means } = world;
  const theirs = mission.airfields.filter((a) => a.runways.length && a.id !== (base.airfield && base.airfield.id)
    && (mission.hasSide(means.side) ? a.side === means.side : a.side === null));
  const airfield = pickOnMap(world, random, base, theirs, true);
  if (!airfield) return { code: 'NO_AIRFIELD' };
  const level = chooseAirfieldLevel((l) => airfieldDefencePoints(l, means), world.budgetAt(airfield), means.difficulty);
  return { x: airfield.x, y: airfield.y, radiusM: airfield.runways[0].lengthM / 2, airfield, level };
}

const SEARCHES = { bridge: searchBridge, building: searchBuilding, runway: searchRunway };

/** One of the objects DCS already drew: the nearest to the wanted place, or any the players can reach. */
function pickOnMap(world, random, base, list, isAirfield = false) {
  const { near } = world.order.objective;
  if (near) {
    const sorted = list.map((o) => ({ o, d: distance(o, near) })).filter((e) => e.d <= SEARCH_RINGS_M[SEARCH_RINGS_M.length - 1])
      .sort((a, b) => a.d - b.d);
    return sorted.length ? sorted[0].o : null;
  }
  const inRange = list.filter((o) => inReach(world, o, base) && (isAirfield || isOnEnemySide(world, o, base)));
  const covered = inRange.filter((o) => world.terrain.roads.coverage(o) === 'fine');
  return inRange.length ? pick(random, covered.length ? covered : inRange) : null;
}

const inReach = (world, p, base) => {
  const d = distance(p, base);
  return d >= world.reach.minM * 0.7 && d <= world.reach.maxM;
};

/** Closer to an enemy airfield than to one of ours, when the mission says whose they are. */
function isOnEnemySide(world, point, base) {
  const { mission, means, order } = world;
  if (distance(point, base) < BASE_CLEARANCE_M) return false;
  if (order.objective.near || !mission.hasSide(means.side)) return true;
  return mission.nearestAirfieldM(point, means.side) < mission.nearestAirfieldM(point, order.side);
}

/** Around the wanted place, wider and wider; or anywhere the players can reach. */
function drawPoint(random, progress, near, base, reach) {
  if (near) return travel(near, random() * 360, random() * SEARCH_RINGS_M[Math.floor(progress * SEARCH_RINGS_M.length)]);
  return travel(base, random() * 360, between(random, reach.minM, reach.maxM));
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
