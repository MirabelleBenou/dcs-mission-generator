/** Where the mission happens: the base of the players, and the objective the enemy holds. */

import { distance, headingTo } from '../core/geo.js';
import { airfieldDefencePoints, runwayOf } from './airfield.js';
import { meetFriends, seesAcross, withReach } from './contact.js';
import { sizesAsked, smallerSizes, withSize } from './force_size.js';
import { bestLevel, chooseAirfieldLevel, objectiveGroups } from './force.js';
import { isInSession, teamAtHand } from './bases.js';
import { GENRES } from './genres.js';
import { travel } from './geometry.js';
import { placeUnits } from './ground.js';
import { BASE_MARGIN_M } from '../core/limits.js';
import { BEYOND_M, isBeyondLine, isFoughtOnLine, reachesBeyond } from './line.js';
import { searchLanding } from './landing.js';
import { searchMarch } from './march.js';
import { siteAt, viewScore } from './place.js';
import { pick } from './random.js';
import {
  SEARCH_RINGS_M, drawPoint, hasSide, inReach, isAllowed, isKnown, isOnEnemySide, isPossible, ringTouches, shuffle,
} from './search.js';
import { findTemplate } from './templates.js';
import { circleOf, covers, isLongArm } from '../core/threats.js';

const TRIES = { points: 4000, sites: 500 };
/** Two forces that see each other for certain: among hills and woods, there are few such places too. */
const TRIES_IN_SIGHT = { points: 15000, sites: 1900 };
/** Two forces at home on each side of a line, that see each other: there are few such places. */
const TRIES_ON_LINE = { points: 18000, sites: 2200 };
const SITES_TO_COMPARE = { usual: 8, forAView: 30, onLine: 2 };
const ROAD_WITHIN_M = 1500;
/** A plant stands beside a road, as long as there is such a place. */
const ROAD_TO_BUILDINGS_M = 400;
const TOWN_CLEARANCE_M = 1500;
const TOWN_NEAR_M = 6000;
const TOWN_RADIUS_M = 1800;
const TOWNS_TO_LOOK_AT = 12;
const BUILDING = { minLengthM: 30, maxLengthM: 160, minWidthM: 14 };
/** These want to see far: a height is worth more to them than a road or a town. */
const WANT_A_VIEW = new Set(['earlyWarning', 'radioRelay']);
const VIEW_WORTH_M = 20;
/** Two airfields closer than this are one place: nobody takes off within range of the guns that he comes to strike. */
const NEXT_AIRFIELD_M = 12000;
/** The decks that were measured are 15 or 16 m wide. */
const DECK_WIDTH_M = 16;

/**
 * @typedef {object} Scene
 * @property {string} kind one of those of the genre, or 'given' for what the user chose
 * @property {object} base { x, y, airfield }
 * @property {object} objective { x, y, radiusM } and what makes it: { template, units }, { target } or { airfield, runway, level }
 */

/**
 * Tries the kinds in turn, each from the likeliest bases, and keeps the first place that holds.
 * A failure is told as the likeliest base met it.
 * @returns {Scene|{ code: string, params?: object }}
 */
export function chooseScene(world, random, bases) {
  const { genre, objective: { kind: wanted, near } } = world.order;
  const kinds = wanted === 'any' ? shuffle(random, GENRES[genre].kinds) : [wanted];
  if (!bases.length) return { code: 'NO_BASE' };
  // the best bases first, with every kind
  const tiers = [...new Set(bases.map(({ tier }) => tier))].map((tier) => bases.filter((base) => base.tier === tier));
  const isNearInSession = (base) => isInSession(world, travel(near, headingTo(near, base), SEARCH_RINGS_M.at(-1)), base);
  const mayReach = (base) => (near ? isNearInSession(base) : reachesBeyond(world, base));
  const tryAll = (asked, isWorth, groups = tiers) => {
    let failure = null;
    for (const tier of groups) {
      const scene = tryKinds(asked, random, kinds, tier.filter(isWorth));
      if (scene && !scene.code) return scene;
      failure = failure || scene;
    }
    return failure || { code: 'NO_PLACE' };
  };
  // where airfields are few, the others of a team may have none but at the other end of the map: another place, as long as there is one
  const forTeam = near || !world.players.others.length ? null : tryAll({ ...world, isForTeam: teamAtHand(world) }, mayReach);
  const scene = forTeam && !forTeam.code ? forTeam : tryAll(world, mayReach);
  // a base that no session joins with the place that was asked, or with the side of the enemy: the mission is made, and that is said
  // and where a line parts them, there may be nothing of the sort close enough to it for any base
  const isAsked = near || world.line || world.players.flights.some((f) => f.base);
  const further = scene.code && isAsked ? tryAll({ ...world, isTooFar: true }, () => true, world.line ? [bases] : tiers) : scene;
  // at the edges of some maps DCS has bare ground: that is why nothing holds there, and it is what is said
  if (further.code && near && !isKnown(world, near)) return { code: 'NO_ROADS_HERE' };
  if (!further.code || near || world.line || !hasSide(world.mission, world.enemy)) return further;
  // the airfields that somebody gave the enemy are too far from a base that somebody chose: the mission is on this side of them
  const nearer = tryAll({ ...world, isAnywhere: true }, () => true);
  return nearer.code ? further : { ...nearer, isAnywhere: true };
}

/**
 * The sizes that were asked for the two forces of a close support go before the kind of these, and before the base. `isTooDear`: the enemy
 * is smaller than that, because the flights could not meet it.
 */
function tryKinds(world, random, kinds, bases) {
  let failure = null, isTooDear = false;
  for (let sizes = sizesAsked(world.order.forces); sizes;) {
    const scene = tryEach({ ...world, sizes }, random, kinds, bases);
    if (scene && !scene.code) return { ...scene, ...(isTooDear && { isTooDear }) };
    failure = failure || scene;
    const less = smallerSizes(sizes, scene?.code);
    isTooDear ||= scene?.code === 'BUDGET_SPENT' && less?.enemy !== sizes.enemy;
    sizes = less;
  }
  return failure;
}

function tryEach(world, random, kinds, bases) {
  let failure = null;
  for (const kind of kinds) {
    const search = SEARCH_OF_GENRE[world.order.genre] || SEARCHES[kind] || searchSite;
    // what the map has does not come any closer: from the base that is the nearest to one, then
    const isNearestWanted = world.isTooFar && world.line && search === SEARCHES[kind];
    let nearest = null;
    for (const base of bases) {
      const objective = search(world, random, kind, base);
      const scene = objective.code ? null : { kind, base, objective };
      if (scene && !isNearestWanted) return scene;
      if (scene && (!nearest || awayM(scene) < awayM(nearest))) nearest = scene;
      failure = failure || (objective.code ? objective : null);
    }
    if (nearest) return nearest;
  }
  return failure;
}

const awayM = ({ base, objective }) => distance(base, objective);

/**
 * @param {(site: object, template: object) => object|null} [complete] what else has to fit around a site; without it, the site is enough
 */
function searchSite(world, random, kind, base, complete = (site) => site) {
  const { canSuppress } = world.players;
  const { groups, code } = objectiveGroups(kind, world.budget, world.means, { canSuppress, sam: world.order.objective.sam });
  if (code) return { code, ...(code === 'NOT_IN_SERVICE' && { params: { year: world.means.year } }) };
  let failure = null;
  for (const group of groups) {
    const found = searchPlace(world, random, { kind, group, base, complete });
    if (!found.code) return found;
    failure = failure || found;
  }
  return failure;
}

/** Compares a few places where this group would stand, and keeps the likeliest. */
function searchPlace(world, random, { kind, group, base, complete }) {
  const { means, terrain } = world;
  const layout = random() < 0.5 && findTemplate(group.templateId, means.tables).layouts.length > 1 ? 'B' : 'A';
  const template = means.resolve(group.templateId, group.level, layout);
  const reachesBase = (p) => isLongArm(template.rangeM) && covers(circleOf({ ...template, ...p }), base, BASE_MARGIN_M);
  // each point was found possible before a group is tried there
  const accept = (p) => isOnEnemySide(world, p, base) && isKnown(world, p) && !reachesBase(p);
  const rules = { side: world.enemy, face: base, roadWithinM: template.family === 'any' ? ROAD_TO_BUILDINGS_M : ROAD_WITHIN_M, accept };
  const isOnLine = world.order.genre === 'support' && isFoughtOnLine(world);
  const wanted = SITES_TO_COMPARE[isOnLine ? 'onLine' : WANT_A_VIEW.has(kind) && terrain.altitudeM ? 'forAView' : 'usual'];
  const tries = isOnLine ? TRIES_ON_LINE : world.order.genre === 'support' ? TRIES_IN_SIGHT : TRIES;
  let best = null;
  let seen = 0;
  let tried = 0;
  for (let i = 0; i < tries.points && tried < tries.sites && seen < wanted; i++) {
    const point = drawPoint(random, Math.max(i / tries.points, tried / tries.sites), world, base);
    // the ground first: what the players can reach takes much longer to say
    if (terrain.ground(point) !== 'free' || !isPossible(world, point, base)) continue;
    if ((world.line && !isOnEnemySide(world, point, base)) || ringTouches(terrain, point, TOWN_CLEARANCE_M, 'town')) continue;
    if (isOnLine && !seesAcross(world, point)) continue;
    if (++tried > tries.sites / 2 && !best) rules.roadWithinM = ROAD_WITHIN_M;
    const placed = siteAt(world, template, point, rules);
    const site = placed && complete(placed, template);
    if (!site) continue;
    seen++;
    const score = random() + (ringTouches(terrain, point, TOWN_NEAR_M, 'town') ? 1 : 0) + (site.roadM < 700 ? 0.6 : 0)
      + (terrain.roads.coverage(point) === 'fine' ? 1.5 : 0)
      + (WANT_A_VIEW.has(kind) ? viewScore(terrain, point, base) / VIEW_WORTH_M : 0);
    if (!best || score > best.score) best = { score, site };
  }
  return best ? withinBudget(world, template, best.site, complete) : { code: 'NO_PLACE' };
}

/** Levels are nested, so a lower one stands where the higher one did. */
function withinBudget(world, template, site, complete) {
  const left = world.budgetAt(site);
  if (template.threatPoints <= left) return { template, ...site };
  const group = bestLevel(template.id, left, world.means);
  if (!group) return { code: 'BUDGET_SPENT' };
  const lighter = world.means.resolve(group.templateId, group.level, template.layout);
  const { x, y, headingDeg, roadM } = site;
  const units = placeUnits(lighter.units, site, headingDeg);
  const found = complete({ x, y, headingDeg, roadM, units, radiusM: lighter.radiusM }, lighter);
  return found ? { template: lighter, ...found } : { code: 'NO_PLACE' };
}

/** Close support: a site of the enemy, with our force in front of it. */
function searchContact({ sizes: { enemy, friends }, ...asked }, random, kind, base) {
  const world = { ...asked, means: withReach(withSize(asked.means, enemy)) };
  return searchSite(world, random, kind, base, meetFriends(world, random, base, friends));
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

/** Large buildings are only known where the map was read closely: look around the towns that have some. */
function searchBuilding(world, random, kind, base) {
  const { terrain } = world;
  const { near } = world.order.objective;
  const isOffered = (town) => inReach(world, town, base) && isAcross(world, town, base);
  const towns = near ? [] : shuffle(random, terrain.towns.filter(isOffered));
  const centres = near ? [near] : world.line && world.isTooFar ? towns.sort((a, b) => distance(a, base) - distance(b, base)) : towns;
  let looked = 0;
  for (const centre of centres) {
    if (looked === TOWNS_TO_LOOK_AT) break;
    for (const radius of near ? SEARCH_RINGS_M : [TOWN_RADIUS_M]) {
      const there = terrain.buildings.near(centre, radius);
      if (there.length) looked++;
      const large = there.filter((b) => b.lengthM >= BUILDING.minLengthM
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
  const isTheirs = (a) => a.side === (hasSide(mission, enemy) && !world.isAnywhere ? enemy : null);
  const all = mission.airfields.filter((a) => a.runways.length && !homes.includes(a.id) && (isTheirs(a) || isWanted(world, a)));
  // those that the line leaves far behind only when the session reaches no other
  const close = world.line && !world.order.objective.near ? all.filter((a) => world.line.depthM(a, enemy) <= BEYOND_M.most) : all;
  const theirs = close.some((a) => isPossible(world, a, base)) ? close : all;
  const airfield = pickOnMap(world, random, base, theirs, true);
  if (!airfield) return { code: 'NO_AIRFIELD' };
  return runwayObjective(world, airfield, runwayOf(airfield));
}

/** On our side of a line, an airfield that nobody gave us is the enemy's when the user asks for the runway that is there. */
const isWanted = ({ line, order: { objective: { near } }, enemy }, airfield) => Boolean(line && near && airfield.isByLine)
  && line.depthM(near, enemy) < 0;

/** An airfield to strike: the runway is the target, and its defence takes what it can of the budget. */
export function runwayObjective({ means, budgetAt }, airfield, runway) {
  const level = chooseAirfieldLevel((l) => airfieldDefencePoints(l, means), budgetAt(runway), means.difficulty);
  return { x: runway.x, y: runway.y, radiusM: runway.lengthM / 2, airfield, runway, level };
}

const SEARCHES = { bridge: searchBridge, building: searchBuilding, runway: searchRunway };
const SEARCH_OF_GENRE = { support: searchContact, interdiction: searchMarch, transport: searchLanding };

/** On the side of the line where an objective may be; anywhere, on a map that has none. */
const isAcross = (world, p, base) => !world.line || isBeyondLine(world, p, base);

/** One of the objects DCS already drew: the nearest to the wanted place, or any the players can reach. */
function pickOnMap(world, random, base, list, isAirfield = false) {
  const { near, behindM } = world.order.objective;
  if (near) {
    const sorted = list.map((o) => ({ o, d: distance(o, near) }))
      .filter((e) => e.d <= SEARCH_RINGS_M.at(-1) && isPossible(world, e.o, base))
      .filter((e) => !isAirfield || distance(e.o, base) >= NEXT_AIRFIELD_M).sort((a, b) => a.d - b.d);
    // the nearest may be across the line: what is on the side that was asked goes first, and a training takes nothing else
    const isThere = ({ o }) => (isAirfield && !behindM) || isAcross(world, o, base);
    return (sorted.find(isThere) ?? (behindM ? null : sorted[0]))?.o ?? null;
  }
  const inRange = list.filter((o) => inReach(world, o, base) && (isAirfield || isOnEnemySide(world, o, base)));
  const covered = inRange.filter((o) => world.terrain.roads.coverage(o) === 'fine');
  if (world.isTooFar) return inRange.toSorted((a, b) => distance(a, base) - distance(b, base))[0] ?? null;
  return inRange.length ? pick(random, covered.length ? covered : inRange) : null;
}
