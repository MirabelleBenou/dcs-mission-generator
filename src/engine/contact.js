/**
 * Close support: a friendly force and a stronger enemy that see each other, and the players who come to its help. One of the two is still
 * on its way when the mission starts, so that the fight begins when the players are near: a force that fought since the first minute would
 * be gone before they come.
 */

import { threatPoints } from '../core/budget.js';
import { distance, headingTo } from '../core/geo.js';
import { teamPlacer } from './bases.js';
import { samplesOf, travel } from './geometry.js';
import { sees } from './heights.js';
import { readyMin } from './hours.js';
import { homeGround, isFoughtOnLine } from './line.js';
import { DEFENCES, FAMILY_OF, OBJECTIVES } from './kinds.js';
import { CONTACT_LEAD_MIN, FOREIGN_AIRFIELD_M, HELD_SHARE, HOLDS_AT_LEAST_MIN, ROUND_ABOUT_MIN } from '../core/limits.js';
import { comesInMin } from '../core/session.js';
import { siteAt } from './place.js';
import { between } from './random.js';
import { holdsMin, reachesFar, rolling, strengthOf, trimmedTo } from './strength.js';
import { findTemplate, inUse, resolverFor } from './templates.js';

/** Between the middles of the two forces, when the weaker one stands on the side of its base. */
const APART_M = [1900, 2700];
/** Between any two of their vehicles: they see each other and can hit each other, and nobody starts under the tracks. */
const NEAREST_M = 1500;
/** A formation that starts turned another way than on its line may end this much closer. */
const NEAREST_TURNED_M = 1450;
const FARTHEST_M = 3000;
const TOWARDS_BASE_DEG = 60;
const PLACE_TRIES = 16;
/** How much stronger the enemy is. Our crews are those of a normal mission, whatever its own. */
const STRONGER = { easy: 1.25, normal: 1.4, hard: 1.55 };
const FRIENDS_LEVEL = 'normal';
/** How far the force that moves still has to go, at what speeds that are written it does so across the fields, and from where. */
const ADVANCE = { metres: [3000, 9000], usualKmh: 12, kmh: [4, 24], spreadDeg: 60, tries: 24 };
/** With a front line, from a base that is too far for the session: the fight begins without the players, and it is said. */
const LONGEST_WAIT_MIN = 45;
/** Its way there: free ground on each side, no steep slope, and nobody close to its flanks. */
const LANE = { everyM: 100, halfWidthM: 100, steepestDeg: 20, clearM: 100 };
/** The two forces see each other when this share of their vehicles do, pair by pair. */
const SEEN_SHARE = 0.75;
/** The fight is on when half of the vehicles, pair by pair, are in range of one another. */
const FIGHT_SHARE = 0.5;
const FIGHT_STEP_M = 50;
const HOLDING_SHARE = 0.6;
const LINE_ROAD_M = 60;
/** Some water that one meets, and not the corner of a pond: 50 m of it. */
const WATER = { everyM: 25, inARow: 3 };
/** The guns of a force that advances wait behind it, not on the line that it goes to. */
const GUNS_BEHIND_M = 1500;

/**
 * What turns a site of the enemy into a contact: gives `(site, template) => objective`, null when the ground does not allow it.
 * The objective is the place where the enemy fights; `friends` is the force to help, `advance` which of the two is still on its way.
 */
export function meetFriends(world, random, base) {
  const { terrain } = world;
  const isHolding = random() < HOLDING_SHARE;
  return (site, template) => {
    const friends = friendsAgainst(world, template.units, template.level);
    const strength = friends && compared(world, friends.units, template.units, template.level);
    if (!friends || holdsMin(strength.own, strength.foe) < HOLDS_AT_LEAST_MIN) return null;
    for (let i = 0; i < PLACE_TRIES; i++) {
      const at = facing(world, random, site, friends, base);
      const turned = at && siteAt(world, template, site, { side: world.enemy, face: at, isSame: true });
      if (!turned || !areInSight(terrain, at.units, turned.units)) continue;
      const line = { ...turned, roadM: site.roadM, template, friends: { ...at, template: friends } };
      const moved = isHolding ? enemyAdvances(world, random, line, base) : friendsAdvance(world, random, line, base);
      if (moved && keepsApart(world, moved)) return { ...moved, strength };
    }
    return null;
  };
}

/**
 * The same in front of a force of the enemy that is already in the mission, and that nobody moves: ours come up to it, or wait for it when
 * it is on its way.
 * @param {{ x: number, y: number, units: object[], level: string, isMoving: boolean }} foe where it fights, with its units there
 * @returns {{ friends: object, advance: object|null, strength: object }|null}
 */
export function friendsFacing(world, random, foe, base) {
  const friends = friendsAgainst(world, foe.units, foe.level);
  const strength = friends && compared(world, friends.units, foe.units, foe.level);
  for (let i = 0; friends && i < 4 * PLACE_TRIES; i++) {
    // where the user put the enemy, there may be neither road nor water in front of it
    const at = facing(world, random, foe, friends, base, i < 2 * PLACE_TRIES);
    if (!at || !areInSight(world.terrain, at.units, foe.units)) continue;
    const line = { x: foe.x, y: foe.y, units: foe.units, friends: { ...at, template: friends } };
    if (foe.isMoving) return { friends: line.friends, advance: null, strength };
    const moved = friendsAdvance(world, random, line, base);
    if (moved) return { friends: moved.friends, advance: moved.advance, strength };
  }
  return null;
}

/**
 * What the enemy may field, with one vehicle at least that can hit the other force: a company of light carriers comes with its tank, or its
 * attack would threaten nobody.
 */
export function withReach(means) {
  const { tables } = means;
  const resolve = (id, level, layout) => {
    const found = means.resolve(id, level, layout);
    const { units: rolls } = rolling(found, tables);
    if (!rolls.length || rolls.some((u) => reachesFar(u, tables))) return found;
    const more = means.resolve(id, 'hard', layout).units.filter((u) => reachesFar(u, tables)).slice(0, 1);
    const units = [...found.units, ...more];
    const radiusM = Math.max(...units.map((u) => Math.hypot(u.x, u.y)));
    return { ...found, units, radiusM, threatPoints: threatPoints(units, level, tables) };
  };
  return { ...means, resolve };
}

/** What each force is worth. The crews of a force of ours that was already there count as good ones too. */
export const compared = ({ means: { tables } }, ours, theirs, level) => ({
  own: strengthOf(ours, FRIENDS_LEVEL, tables), foe: strengthOf(theirs, level, tables),
});

/** A force of ours, tanks against tanks, that the enemy outweighs by what the difficulty says; null when nothing was in service. */
function friendsAgainst({ means, order, mission }, foes, level) {
  const { tables, year } = means;
  const tanks = foes.filter(({ type }) => tables.vehicles.types[type]?.family === 'tank').length;
  const kind = 2 * tanks > foes.length ? 'armour' : 'mechanised';
  const family = FAMILY_OF[order.side];
  const id = [...OBJECTIVES[kind][family], ...DEFENCES[family].line].find((t) => inUse(findTemplate(t, tables), year));
  if (!id) return null;
  const resolve = resolverFor({ year, side: order.side, country: mission.countryOf(order.side) }, tables);
  const force = rolling(resolve(id, 'hard'), tables);
  // whoever is cut from the end, somebody who can answer the enemy stays
  const units = [...force.units].sort((a, b) => Number(reachesFar(b, tables)) - Number(reachesFar(a, tables)));
  const whole = { ...force, units, level: FRIENDS_LEVEL, skill: resolve(id, FRIENDS_LEVEL).skill, moving: true };
  const worth = strengthOf(foes, level, tables) / STRONGER[means.difficulty];
  return worth > 0 ? { ...trimmedTo(whole, worth, FRIENDS_LEVEL, tables), threatPoints: 0 } : null;
}

/** How far to look, and which way, from a place where the enemy may stand: as shares of what `facing` draws. */
const PROBES = [0, 0.5, 1].flatMap((far) => [0, -0.6, 0.6].map((turn) => ({ far, turn })));
/**
 * On a front line, does somebody at this place see any of the ground in front of him, where ours would be? It is asked before a site is
 * looked for there, which costs much more: hills and woods refuse most of these places.
 */
export function seesAcross({ terrain, line }, place) {
  const heading = headingTo(place, line.nearestTo(place)), [least, most] = APART_M;
  return PROBES.some(({ far, turn }) => (
    sees(terrain, place, travel(place, heading + turn * TOWARDS_BASE_DEG, least + (most - least) * far))));
}

/** A place for the friends in front of the enemy, on the side of the base, with a road or some water between them unless told otherwise. */
function facing(world, random, site, friends, base, needsLine = true) {
  const { terrain, order, enemy, mission } = world;
  const isOurs = homeGround(world, order.side);
  // on a front line, ours are across it, wherever the base is
  const towards = isFoughtOnLine(world) ? world.line.nearestTo(site) : base;
  const heading = headingTo(site, towards) + between(random, -TOWARDS_BASE_DEG, TOWARDS_BASE_DEG);
  const point = travel(site, heading, between(random, ...APART_M));
  if (!isOurs(point) || !sees(terrain, site, point) || (needsLine && !lineBetween(terrain, site, point))) return null;
  const isTheirs = (p) => mission.groups.some((g) => g.side === enemy && g.category === 'vehicle' && distance(g, p) < NEAREST_M);
  const found = siteAt(world, friends, point, { side: order.side, face: site, accept: (p) => !isTheirs(p) && isOurs(p) });
  // its ground may be a little further
  const line = found && lineBetween(terrain, site, found);
  return found && (line || !needsLine) && sees(terrain, site, found) ? { ...found, line } : null;
}

function areInSight(terrain, ours, theirs) {
  const nearest = Math.min(...ours.flatMap((a) => theirs.map((b) => distance(a, b))));
  return nearest >= NEAREST_M && nearest <= FARTHEST_M && seesEnough(terrain, ours, theirs);
}

/** Every look costs: they stop as soon as the answer is known. */
function seesEnough(terrain, ours, theirs) {
  const pairs = ours.length * theirs.length;
  let [seen, hidden] = [0, 0];
  for (const a of ours) for (const b of theirs) {
    if (sees(terrain, a, b)) seen++;
    else hidden++;
    if (seen >= SEEN_SHARE * pairs) return true;
    if (pairs - hidden < SEEN_SHARE * pairs) return false;
  }
  return false;
}

/** Of all the pairs that two forces make, the share of which something is true. */
const shareOfPairs = (ours, theirs, isTrue) => ours.reduce((sum, a) => sum + theirs.filter((b) => isTrue(a, b)).length, 0)
  / (ours.length * theirs.length);

/** Are two forces at grips, at these places? */
export const isFight = (ours, theirs) => shareOfPairs(ours, theirs, (a, b) => distance(a, b) < FARTHEST_M) >= FIGHT_SHARE;

/** How far a force drives, its first vehicle to its place on the line, before the fight is on. */
function metresToFight(units, to, foes) {
  const [from] = units;
  const lengthM = distance(from, to);
  const enough = Math.ceil(FIGHT_SHARE * units.length * foes.length);
  for (let metres = 0; metres < lengthM;) {
    const by = { x: (to.x - from.x) * metres / lengthM, y: (to.y - from.y) * metres / lengthM };
    const there = units.map((u) => ({ x: u.x + by.x, y: u.y + by.y }));
    if (isFight(there, foes)) return metres;
    // the pair that will make it a fight is still so far away: nobody drives further than that before it is on
    const apart = there.flatMap((a) => foes.map((b) => distance(a, b))).sort((a, b) => a - b)[enough - 1];
    metres += Math.max(1, Math.floor((apart - FARTHEST_M) / FIGHT_STEP_M)) * FIGHT_STEP_M;
  }
  return lengthM;
}

/** What lies between two forces: `road`, `water`, or null for nothing but fields. */
export function lineBetween(terrain, a, b) {
  const between = samplesOf([a, b], LANE.everyM).slice(3, -3);
  if (between.some((p) => terrain.ground(p) === 'water')) return 'water';
  return between.some((p) => terrain.roads.nearest(p, LINE_ROAD_M)) ? 'road' : null;
}

/**
 * Is there still a road or some water between the two where they fight? Their places were drawn before their vehicles were: a pond whose
 * corner lies between the places may be beside the vehicles. From the middle of the one to that of the other, or to the first vehicle of
 * whoever comes: he has it at his place. A truck behind them does not count.
 */
function keepsApart({ terrain, means: { tables } }, { x, y, units, friends, advance: { by } }) {
  const forces = [[friends, 'friends'], [{ x, y, units: rolling({ units }, tables).units }, 'enemy']];
  const middles = forces.map(([force, who]) => middleOf(by === who ? arrived(force.units, force) : force.units));
  const places = forces.map(([force, who], i) => (by === who ? force : middles[i]));
  return [middles, places].some((ends) => {
    const isWet = samplesOf(ends, WATER.everyM).map((p) => terrain.ground(p) === 'water');
    return isWet.some((_, i) => isWet.slice(i, i + WATER.inARow).filter(Boolean).length === WATER.inARow)
      || samplesOf(ends, LANE.everyM).some((p) => terrain.roads.nearest(p, 2 * LINE_ROAD_M));
  });
}

/** A formation keeps its shape on its way, its first vehicle to its place. */
const arrived = (units, place) => units.map((u) => ({ x: place.x + u.x - units[0].x, y: place.y + u.y - units[0].y }));

const middleOf = (units) => ({
  x: units.reduce((sum, u) => sum + u.x, 0) / units.length, y: units.reduce((sum, u) => sum + u.y, 0) / units.length,
});

/** The friends hold, and the enemy comes: its guns wait behind it. */
function enemyAdvances(world, random, line, base) {
  const { x, y, headingDeg, template, friends } = line;
  const roll = rolling(template, world.means.tables);
  if (roll.units.length < 2) return null;
  const start = startOf(world, random, roll, line, friends, world.enemy, base);
  if (!start) return null;
  const covered = { ...travel({ x, y }, headingTo(friends, { x, y }), GUNS_BEHIND_M), radiusM: roll.radiusM };
  const force = { ...roll, threatPoints: template.threatPoints };
  return { ...line, headingDeg, template: force, units: start.units, covered, advance: { by: 'enemy', ...start } };
}

/** The enemy holds, and the friends come up to it. */
function friendsAdvance(world, random, line, base) {
  const { friends } = line;
  const start = startOf(world, random, friends.template, friends, line, world.order.side, base);
  return start && { ...line, friends: { ...friends, units: start.units }, advance: { by: 'friends', ...start } };
}

/** The others of a team have no base yet: each will leave from the nearest that has room for it. */
const othersReadyMin = (world, base, objective) => teamPlacer(world)(base, objective)
  .map(({ flight, place }) => readyMin(flight, place ?? base, objective, world.order.sessionMin));

/** Where a force starts, further back than its place on the line, with fields all the way. */
function startOf(world, random, roll, place, foe, side, base) {
  const { terrain, mission } = world;
  const isHome = homeGround(world, side);
  const minutes = Math.max(comesInMin(world.players, base, place) + ROUND_ABOUT_MIN, ...othersReadyMin(world, base, place));
  const [least, most] = ADVANCE.metres;
  // slower than this, it would be there long before the players
  const waitedMin = world.line && world.isTooFar ? Math.min(minutes, LONGEST_WAIT_MIN) : minutes;
  const leastToFightM = ADVANCE.kmh[0] * HELD_SHARE.fields / 3.6 * (waitedMin - CONTACT_LEAD_MIN) * 60;
  const wantedM = Math.min(most, Math.max(least, minutes / 60 * ADVANCE.usualKmh * 1000));
  const others = mission.groups.filter((g) => g.side !== side && ['blue', 'red'].includes(g.side) && g.category === 'vehicle');
  for (let i = 0; i < ADVANCE.tries; i++) {
    const lengthM = Math.max(least, wantedM * (1 - i / ADVANCE.tries / 2));
    const from = travel(place, headingTo(foe, place) + between(random, -ADVANCE.spreadDeg, ADVANCE.spreadDeg), lengthM);
    if (distance(from, base) < FOREIGN_AIRFIELD_M || others.some((g) => distance(g, from) < FARTHEST_M)) continue;
    if (!isHome(from) || !isOpenLane(world, from, place, roll.radiusM + LANE.clearM)) continue;
    const start = siteAt(world, roll, from, { side, face: place });
    if (!start || !fits(terrain, start.units, place, foe.units)) continue;
    const fightM = metresToFight(start.units, place, foe.units);
    if (fightM < leastToFightM) continue;
    return { from: { x: from.x, y: from.y }, to: { x: place.x, y: place.y }, units: start.units, radiusM: roll.radiusM, fightM };
  }
  return null;
}

/** Once a formation is there, a vehicle or two may stand in the edge of a wood, and sees the others from afar. */
function fits(terrain, units, place, foes) {
  const there = arrived(units, place);
  const isApart = there.every((p) => foes.every((foe) => distance(p, foe) >= NEAREST_TURNED_M));
  return isApart && there.filter((p) => terrain.ground(p) !== 'free').length <= units.length / 4 && seesEnough(terrain, there, foes);
}

/** Free ground all along, and on both sides: vehicles do not swim, a wood stops a formation, and so does whoever stands in its way. */
function isOpenLane({ terrain, ground }, from, to, clearM) {
  const heading = headingTo(from, to);
  const middle = samplesOf([from, to], LANE.everyM);
  if (middle.some((p) => terrain.slopeDeg(p) > LANE.steepestDeg || !ground.isClear(p, clearM))) return false;
  return [0, 90, -90].every((side) => samplesOf([from, to].map((p) => (side ? travel(p, heading + side, LANE.halfWidthM) : p)), LANE.everyM)
    .every((p) => terrain.ground(p) === 'free'));
}

/** What a force drives through, for those of its side who place themselves after it. */
export const laneOf = ({ from, to, radiusM }) => ({ line: [from, to], halfWidthM: radiusM + LANE.clearM });

/**
 * Gives the force that moves the pace that begins the fight shortly before the players: on its way, as soon as the two are in range.
 * @param {number} arrivalS the hour of the players over the objective, in seconds from the start
 * @returns {object} the objective, with the route of the force that moves
 */
export function timeAdvance(objective, arrivalS) {
  const { advance, friends } = objective;
  const [slowest, fastest] = ADVANCE.kmh;
  const heldKmh = advance.fightM / (arrivalS - CONTACT_LEAD_MIN * 60) * 3.6;
  const speedKmh = Math.round(Math.min(fastest, Math.max(slowest, heldKmh / HELD_SHARE.fields)) * 10) / 10;
  const routeTo = ({ x, y }) => [{ x, y, speedKmh, formation: 'Rank' }];
  return advance.by === 'enemy' ? { ...objective, route: routeTo(objective) }
    : { ...objective, friends: { ...friends, route: routeTo(friends) } };
}

/** What the briefing and the triggers need to know: who comes to whom, where our force fights, how long it lasts alone. */
export function contactOf({ friends: { x, y, line = null }, advance, strength: { own, foe } }, atS) {
  return {
    stance: advance && advance.by === 'friends' ? 'advances' : 'holds', x, y, line, atS,
    ratio: Math.round(foe / own * 100) / 100, holdsMin: holdsMin(own, foe),
  };
}

/** Smoke that a player asks for on the radio, on the force that does not move: smoke follows nobody. */
export const signalOf = ({ stance }) => (stance === 'holds' ? { on: 'friends', colour: 'green' } : { on: 'enemy', colour: 'red' });
