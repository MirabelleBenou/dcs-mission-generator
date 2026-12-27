/**
 * Close support: a friendly force and a stronger enemy that see each other, and the players who come to its help. One of the two is still
 * on its way when the mission starts, so that the fight begins when the players are near: a force that fought since the first minute would
 * be gone before they come.
 */

import { distance, headingTo } from '../core/geo.js';
import { samplesOf, travel } from './geometry.js';
import { sees } from './heights.js';
import { DEFENCES, FAMILY_OF, OBJECTIVES } from './kinds.js';
import { CONTACT_LEAD_MIN, FOREIGN_AIRFIELD_M, HOLDS_AT_LEAST_MIN, START_UP_MIN } from '../core/limits.js';
import { siteAt } from './place.js';
import { between } from './random.js';
import { holdsMin, rolling, strengthOf, trimmedTo } from './strength.js';
import { findTemplate, inUse, resolverFor } from './templates.js';

/** Between the middles of the two forces, when the weaker one stands on the side of its base. */
const APART_M = [1900, 2700];
/** Between any two of their vehicles: they see each other and can hit each other, and nobody starts under the tracks. */
const NEAREST_M = 1500;
const FARTHEST_M = 3000;
const TOWARDS_BASE_DEG = 60;
const PLACE_TRIES = 16;
/** How much stronger the enemy is. Our crews are those of a normal mission, whatever its own. */
const STRONGER = { easy: 1.25, normal: 1.4, hard: 1.55 };
const FRIENDS_LEVEL = 'normal';
/** How far the force that moves still has to go, how fast it does so across the fields, and from where. */
const ADVANCE = { metres: [2500, 6500], usualKmh: 12, kmh: [5, 24], spreadDeg: 45, tries: 14 };
const LANE = { everyM: 100, halfWidthM: 100 };
const HOLDING_SHARE = 0.6;
const LINE_ROAD_M = 60;
/** The guns of a force that advances wait behind it, not on the line that it goes to. */
const GUNS_BEHIND_M = 1500;

/**
 * What turns a site of the enemy into a contact: gives `(site, template) => objective`, null when the ground does not allow it.
 * The objective is the place where the enemy fights; `friends` is the force to help, `advance` which of the two is still on its way.
 */
export function meetFriends(world, random, base) {
  const isHolding = random() < HOLDING_SHARE;
  return (site, template) => {
    const friends = friendsAgainst(world, template.units, template.level);
    const strength = friends && compared(world, friends.units, template.units, template.level);
    if (!friends || holdsMin(strength.own, strength.foe) < HOLDS_AT_LEAST_MIN) return null;
    for (let i = 0; i < PLACE_TRIES; i++) {
      const at = facing(world, random, site, friends, base);
      const turned = at && siteAt(world, template, site, { side: world.enemy, face: at });
      if (!turned || !areInSight(at.units, turned.units)) continue;
      const line = { ...turned, roadM: site.roadM, template, friends: { ...at, template: friends } };
      const moved = isHolding ? enemyAdvances(world, random, line, base) : friendsAdvance(world, random, line, base);
      if (moved) return { ...moved, strength };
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
    if (!at || !areInSight(at.units, foe.units)) continue;
    const line = { x: foe.x, y: foe.y, friends: { ...at, template: friends } };
    if (foe.isMoving) return { friends: line.friends, advance: null, strength };
    const moved = friendsAdvance(world, random, line, base);
    if (moved) return { friends: moved.friends, advance: moved.advance, strength };
  }
  return null;
}

/** What each force is worth. The crews of a force of ours that was already there count as good ones too. */
export const compared = ({ means: { tables } }, ours, theirs, level) => ({
  own: strengthOf(ours, FRIENDS_LEVEL, tables), foe: strengthOf(theirs, level, tables),
});

/** A force of ours, tanks against tanks, that the enemy outweighs by what the difficulty says; null when nothing was in service. */
function friendsAgainst({ means, order, mission }, foes, level) {
  const { tables, year } = means;
  const kind = foes.some(({ type }) => tables.vehicles.types[type]?.family === 'tank') ? 'armour' : 'mechanised';
  const family = FAMILY_OF[order.side];
  const id = [...OBJECTIVES[kind][family], ...DEFENCES[family].line].find((t) => inUse(findTemplate(t, tables), year));
  if (!id) return null;
  const resolve = resolverFor({ year, side: order.side, country: mission.countryOf(order.side) }, tables);
  const whole = { ...rolling(resolve(id, 'hard'), tables), level: FRIENDS_LEVEL, skill: resolve(id, FRIENDS_LEVEL).skill, moving: true };
  const worth = strengthOf(foes, level, tables) / STRONGER[means.difficulty];
  return worth > 0 ? { ...trimmedTo(whole, worth, FRIENDS_LEVEL, tables), threatPoints: 0 } : null;
}

/** A place for the friends in front of the enemy, on the side of the base, with a road or some water between them unless told otherwise. */
function facing(world, random, site, friends, base, needsLine = true) {
  const { terrain, order, enemy, mission } = world;
  const heading = headingTo(site, base) + between(random, -TOWARDS_BASE_DEG, TOWARDS_BASE_DEG);
  const point = travel(site, heading, between(random, ...APART_M));
  if ((needsLine && !lineBetween(terrain, site, point)) || !sees(terrain, site, point)) return null;
  const isTheirs = (p) => mission.groups.some((g) => g.side === enemy && g.category === 'vehicle' && distance(g, p) < NEAREST_M);
  const found = siteAt(world, friends, point, { side: order.side, face: site, accept: (p) => !isTheirs(p) });
  // its ground may be a little further
  const line = found && lineBetween(terrain, site, found);
  return found && (line || !needsLine) && sees(terrain, site, found) ? { ...found, line } : null;
}

function areInSight(ours, theirs) {
  const nearest = Math.min(...ours.flatMap((a) => theirs.map((b) => distance(a, b))));
  return nearest >= NEAREST_M && nearest <= FARTHEST_M;
}

/** What lies between two forces: `road`, `water`, or null for nothing but fields. */
export function lineBetween(terrain, a, b) {
  const between = samplesOf([a, b], LANE.everyM).slice(3, -3);
  if (between.some((p) => terrain.ground(p) === 'water')) return 'water';
  return between.some((p) => terrain.roads.nearest(p, LINE_ROAD_M)) ? 'road' : null;
}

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

/** Where a force starts, further back than its place on the line, with fields all the way. */
function startOf(world, random, roll, place, foe, side, base) {
  const { terrain, mission } = world;
  const minutes = START_UP_MIN + distance(place, base) / 1000 / world.players.cruiseKmh * 60;
  const [least, most] = ADVANCE.metres;
  const wantedM = Math.min(most, Math.max(least, minutes / 60 * ADVANCE.usualKmh * 1000));
  const others = mission.groups.filter((g) => g.side !== side && ['blue', 'red'].includes(g.side) && g.category === 'vehicle');
  for (let i = 0; i < ADVANCE.tries; i++) {
    const lengthM = Math.max(least, wantedM * (1 - i / ADVANCE.tries / 2));
    const from = travel(place, headingTo(foe, place) + between(random, -ADVANCE.spreadDeg, ADVANCE.spreadDeg), lengthM);
    if (distance(from, base) < FOREIGN_AIRFIELD_M || others.some((g) => distance(g, from) < FARTHEST_M)) continue;
    if (!isOpenLane(terrain, from, place)) continue;
    const start = siteAt(world, roll, from, { side, face: place });
    if (!start || !fits(terrain, start.units, place)) continue;
    return { from: { x: from.x, y: from.y }, units: start.units, radiusM: roll.radiusM, lengthM };
  }
  return null;
}

/** A formation keeps its shape on its way: once there, a vehicle or two may stand in the edge of a wood, not more. */
function fits(terrain, units, place) {
  const [lead] = units;
  const off = units.filter((u) => terrain.ground({ x: place.x + u.x - lead.x, y: place.y + u.y - lead.y }) !== 'free');
  return off.length <= units.length / 4;
}

/** Free ground all along, and on both sides: vehicles do not swim, and a wood stops a formation. */
function isOpenLane(terrain, from, to) {
  const heading = headingTo(from, to);
  return [0, 90, -90].every((side) => samplesOf([from, to].map((p) => (side ? travel(p, heading + side, LANE.halfWidthM) : p)), LANE.everyM)
    .every((p) => terrain.ground(p) === 'free'));
}

/**
 * Gives the force that moves the pace that brings it to its place shortly before the players.
 * @param {number} arrivalS the hour of the players over the objective, in seconds from the start
 * @returns {{ objective: object, atS: number }} atS: the hour of the first shots
 */
export function timeAdvance(objective, arrivalS) {
  const { advance, friends } = objective;
  const [slowest, fastest] = ADVANCE.kmh;
  const speedKmh = Math.round(Math.min(fastest, Math.max(slowest, advance.lengthM / (arrivalS - CONTACT_LEAD_MIN * 60) * 3.6)) * 10) / 10;
  const routeTo = ({ x, y }) => [{ x, y, speedKmh, formation: 'Rank' }];
  const isTheirs = advance.by === 'enemy';
  return {
    objective: isTheirs ? { ...objective, route: routeTo(objective) } : { ...objective, friends: { ...friends, route: routeTo(friends) } },
    atS: Math.round(advance.lengthM / speedKmh * 3.6),
  };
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
