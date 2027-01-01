/**
 * The flights of our side that go about their own business: from one base to another, around theirs, in from the edge of the map or out to
 * it. They are all written beforehand, at hours of their own; they carry no weapon, look for nobody, and keep away from the players, from
 * their runway when it counts, and from all that we know of the enemy. Where there is no room for one, there is none, and it is said why.
 */
import { distance, headingTo, offset, pathLength } from '../../core/geo.js';
import { hotStartMinOf } from '../../core/session.js';
import { hasGround } from '../../core/ground.js';
import { hasRunwayFor } from '../../core/runways.js';
import { fits, holdersOf, standRef } from '../../core/stands.js';
import { endsAt, keptForLanding } from '../../core/landing-stands.js';
import { typeInfo } from '../../core/tables.js';
import { airbaseSides, groups } from '../../core/views.js';
import { samplesOf } from '../geometry.js';
import { between, pick } from '../random.js';
import { quietFrequencies } from '../frequencies.js';
import { fightersUp } from './battles.js';
import { APART_S, fieldsOf, isClearOf, isQuietAt, playedIn } from './played.js';
import { FROM_DEPARTURE_M } from './room.js';
import { KEPT_FREE, airbaseIsOpen, underTheSky } from './stands.js';
import { aircraftOf } from './things.js';

/**
 * From the stand to the air, the engines running; and from where a route ends to the stand, a turn to be in line with the runway
 * included.
 */
const UP_IN_S = Object.fromEntries(['plane', 'helicopter'].map((category) => [category, 60 * hotStartMinOf({ category }, 'parkingHot')]));
const LANDS_IN_S = { plane: 180, helicopter: 90 };
const MINUTE_S = 60, USUAL_SESSION_S = 90 * MINUTE_S;
/** Besides the bases of the players, those that are as near serve too. */
const NEAR_M = 60000;
/** From one base to another: a flight that one sees leave, and that is down before the end. */
const LEG_M = { transport: [30000, 260000], helicopter: [15000, 70000] };
/** Somebody who comes from far away is there from so far; one who appears during the game, never where a player could see it. */
const COMES_FROM_M = { usual: 120000, least: 60000, atStart: 22000 }, UNSEEN_M = 40000;
/** A round of helicopters, and one of planes: how far they go. */
const ROUND_M = { helicopter: [9000, 17000], plane: [38000, 62000] };
/** The last point before an airfield, and where one comes down from one's height before it, or is at it after having left. */
const FINAL_M = 11000, CLIMB_M = 45000;
const HEIGHT_M = { transport: [3000, 6000], fighter: [5000, 8000], attack: [3500, 6000], trainer: [2500, 4500], helicopter: [150, 300] };
const FINAL_AGL_M = 600, OVER_GROUND_M = 900, HOME_STEP_M = 10000;
/**
 * The first two are there while the players start their engines: one is on the runway as the mission starts and leaves at once, and the
 * next
 * one comes down as soon as it can.
 */
const ON_RUNWAY_S = 60, FIRST_S = [ON_RUNWAY_S, 300], FIRST = ['base', 'in'];
const BEYOND_FIELDS_M = 150000;
const TRIES = { hours: 6, ways: 6, places: 4 };
const FUEL = { short: 0.5, long: 0.8 };
/** What is drawn first is not always possible: the others then take its place. */
const KINDS = [['base', 5], ['round', 4], ['in', 4]], LAST_S = 35 * MINUTE_S;
/** One that only passes uses no runway: so near the base it comes, and it is there from so far before. */
const PASSES_M = [1000, 9000], PASSES_FROM_M = 140000;
/** One that goes away is in the air for as long as one plays: late ones, or some when nothing else can be. */
const GO_EARLY = { most: 1, mostRich: 2 };
const FLIES_AS = { base: ['transport', 'transport', 'helicopter'], round: ['helicopter', 'helicopter', 'trainer', 'fighter'],
  in: ['transport', 'fighter', 'attack', 'trainer'], out: ['fighter', 'transport', 'attack'],
  past: ['transport', 'transport', 'helicopter', 'fighter'] };
const IN_PAIRS = ['fighter', 'attack'];
/** So many types of each sort, but for those that carry: an air force flies a few. */
const SORTS = 2;

/**
 * @param {import('./index.js').Asked} asked @param {import('./index.js').LifeWorld} world @param {() => number} random
 * @returns {import('./index.js').Life}
 */
export function trafficLife(asked, world, random) {
  const side = world.bases[0]?.side, played = side && playedIn(world, side), plan = { flights: [], why: new Map() };
  const nothing = { operations: [], told: [], count: { statics: 0, flights: 0, bases: 0, ships: 0 } };
  if (!side) return nothing;
  const scene = sceneOf(asked, world, played, side);
  if (!scene.fields.length) return { ...nothing, told: [{ code: 'TRAFFIC_NO_BASE', params: {} }] };
  const wanted = Math.max(1, Math.round(world.level.flights * played.endS / USUAL_SESSION_S)), stepS = played.endS / wanted;
  for (let i = 0; i < wanted; i++) {
    const aimedS = i < FIRST_S.length ? FIRST_S[i] + (i && 60 * random()) : (i + between(random, 0.1, 0.9)) * stepS;
    const made = flightAt(scene, random, aimedS, { stepS, first: FIRST[i] ?? null, why: plan.why });
    if (made) plan.flights.push(made);
  }
  plan.flights.sort((a, b) => a.startS - b.startS);
  const operations = written(world, scene, plan.flights, random), placed = plan.flights.length;
  const [reason] = [...plan.why].sort((a, b) => b[1] - a[1]).map(([code]) => code);
  const told = placed === wanted ? [] : placed ? [{ code: 'TRAFFIC_FEWER', params: { placed, wanted } }]
    : [{ code: reason ?? 'TRAFFIC_NO_WAY', params: reason === 'TRAFFIC_NO_TYPE' ? { year: world.year }
      : reason === 'TRAFFIC_ENEMY_NEAR' ? { distanceM: 1000 * world.tables.life.fromEnemyKm } : {} }];
  return { ...nothing, operations, told, count: { ...nothing.count, flights: placed } };
}

/** The airfields that serve, those of the players first, with who uses them and when; and how many are in the air at any moment. */
function sceneOf(asked, world, played, side) {
  const homes = world.bases.filter((base) => base.side === side), all = fieldsOf(world, side);
  const nearest = (field) => homes.reduce((best, base) => (distance(base, field) < distance(best, field) ? base : best));
  const keepFree = asked.keepFree ?? KEPT_FREE;
  const fields = all.map((field) => {
    const base = nearest(field), isHome = base.kind === 'airfield' && base.id === field.id, isOpen = airbaseIsOpen(world.state, field.id);
    return { id: field.id, field, base, isHome, x: field.x, y: field.y, metres: distance(base, field), landings: 0, hours: [],
      known: new Map(),
      held: new Set(), isQuiet: isQuietAt(field, played.moves, isOpen), isFar: played.isFarFromEnemy([field]), isOpen,
      kept: isHome && base.players || isOpen ? keepFree : 0 };
  });
  const sides = airbaseSides(world.state), known = (world.terrain.airfields ?? []).filter(({ id }) => ['blue', 'red'].includes(sides[id]));
  const [ours, theirs] = [known.filter(({ id }) => sides[id] === side), known.filter(({ id }) => sides[id] !== side)];
  const nearestM = (some, { x, y }) => some.reduce((least, one) => Math.min(least, (one.x - x) ** 2 + (one.y - y) ** 2), Infinity);
  const isHomeGround = (p) => !theirs.length || nearestM(ours, p) <= nearestM(theirs, p);
  return { world, played, side, isHomeGround, most: world.level.flying, fields, goneEarly: 0, up: fightersUp(world, asked, played.endS),
    casts: new Map(),
    used: fields.filter(({ metres, isHome }) => isHome || metres <= NEAR_M).sort((a, b) => b.isHome - a.isHome || a.metres - b.metres) };
}

/** One flight that is seen at about that hour, or null; what stood in the way is counted. */
function flightAt(scene, random, aimedS, { stepS, first, why }) {
  const say = (code) => void why.set(code, (why.get(code) ?? 0) + 1), homes = scene.used.filter(({ isHome }) => isHome);
  for (let i = 0; i < TRIES.hours; i++) {
    const atS = Math.round(aimedS + (i ? between(random, -0.5, 0.5) * stepS : 0));
    // the bases of the players first: that is where somebody looks
    const places = i < 4 && homes.length ? [pick(random, homes), ...scene.used.filter((one) => !one.isHome)] : scene.used;
    const isLate = atS > scene.played.endS - LAST_S, mayGo = scene.goneEarly < (scene.most > 4 ? GO_EARLY.mostRich : GO_EARLY.most);
    const wishes = [...shuffledByWeight(random, [...KINDS, ...(isLate ? [['out', 5]] : [])]
      .map(([kind, weight]) => [kind, kind === first && i < 3 ? 50 : weight])), ...(!isLate && mayGo && i > 1 ? ['out'] : [])];
    for (const at of places.slice(0, TRIES.places)) {
      const closed = whyClosed(scene, at, atS);
      if (closed) say(closed);
      for (const kind of closed ? [] : wishes) {
        const made = MAKERS[kind](scene, random, at, atS, say);
        if (!made) continue;
        scene.goneEarly += kind === 'out' && !isLate;
        return keep(scene, made);
      }
    }
    // where no runway is to be used, the sky still is
    const past = i > 1 && places[0].isFar && acrossTheSky(scene, random, places[0], atS);
    if (past) return keep(scene, past);
  }
  return null;
}

function shuffledByWeight(random, weighted) {
  return weighted.map(([kind, weight]) => [kind, random() ** (1 / weight)]).sort((a, b) => b[1] - a[1]).map(([kind]) => kind);
}

/** What makes an airfield of no use at that hour, as a code, or null. */
function whyClosed(scene, at, atS) {
  if (!at.isFar) return 'TRAFFIC_ENEMY_NEAR';
  if (atS < ON_RUNWAY_S || atS > scene.played.endS || !at.isQuiet(atS)) return 'TRAFFIC_BUSY';
  return at.hours.some((other) => Math.abs(other - atS) < APART_S) ? 'TRAFFIC_BUSY' : null;
}

/** @returns {{ type: string, sort: string, category: string, count: number, sizeM: number[], kmh: number }|null} */
function crewFor(scene, random, kind, places) {
  const { world: { tables, year }, casts } = scene, [{ base }] = places, key = base.country;
  if (!casts.has(key)) {
    const flown = aircraftOf(tables, key, year).filter(({ sort, type, category }) => sort !== 'transport'
      || typeInfo(tables, category, type).tasks.includes('Transport')); // a tanker would serve whoever calls
    const some = [...Map.groupBy(flown, ({ sort }) => sort).values()].flatMap((all) => shuffledByWeight(random, all.map((one) => [one, 1]))
      .filter((one, i) => i < SORTS || one.sort === 'transport'));
    casts.set(key, some);
  }
  const can = casts.get(key).filter((one) => kind === 'past' || places.every((place) => takes(place, one, tables)));
  const sorts = shuffledByWeight(random, FLIES_AS[kind].map((sort) => [sort, 1])),
    sort = sorts.find((one) => can.some((c) => c.sort === one));
  if (!sort) return null;
  const chosen = pick(random, can.filter((one) => one.sort === sort)), { kmh } = tables.life;
  return { ...chosen, kmh: kmh.types[chosen.type] ?? kmh.sorts[sort], count: IN_PAIRS.includes(sort) && scene.most >= 4 ? 2 : 1 };
}

/** Has an airfield a runway and a stand for this type? One whose length nobody knows is taken at its word. */
function takes({ field, known }, { type, category, sizeM }, tables) {
  const isEnough = hasRunwayFor(field, { type, category }, tables) || field.runways.some(({ lengthM }) => !lengthM);
  if (!known.has(type)) known.set(type, isEnough && field.stands.some((stand) => !stand.sheltered
    && fits(stand, category, sizeM)));
  return known.get(type);
}

const heightFor = (random, { sort }) => Math.round(between(random, ...HEIGHT_M[sort]) / 50) * 50;

/** The height of a leg at its point: above the ground for helicopters and on the final, above the sea else, and clear of the hills. */
function flownAt({ world: { terrain } }, { category }, altM, from, to) {
  if (category === 'helicopter') return { altM, altRef: 'AGL', leastM: 0 };
  const ground = Math.max(0, ...samplesOf([from, to], 4000).map((p) => terrain.altitudeM?.(p) ?? 0));
  return { altM: Math.max(altM, Math.ceil((ground + OVER_GROUND_M) / 100) * 100), altRef: 'MSL', leastM: 0 };
}

const placeAt = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });

/**
 * From one place to another, by a point where it has its height and one where it leaves it, and by a last point before an airfield.
 * @returns {object[]} points with `leastM`, the height above the sea that it surely has on the leg that leads there
 */
function wayBetween(scene, crew, { from, to, lands, leaves, altM, asideM = 0 }) {
  const metres = distance(from, to), headingDeg = headingTo(from, to), isHelicopter = crew.category === 'helicopter';
  const on = (aheadM, rightM = 0) => placeAt(offset(from, headingDeg, aheadM, rightM));
  const marks = [];
  if (isHelicopter) marks.push([metres / 2, asideM, 0]);
  else if (metres > 2.4 * CLIMB_M) {
    if (leaves) marks.push([CLIMB_M, asideM, 0]);
    marks.push([metres - (lands ? CLIMB_M : 0), lands ? asideM : 0, altM]);
  } else if (asideM || !lands || metres > 2.5 * FINAL_M) marks.push([lands ? metres / 2 : metres, lands ? asideM : 0, 0]);
  const points = [placeAt(from)], used = marks.filter(([aheadM]) => aheadM > 2000);
  for (const [aheadM, rightM, sureM] of used) {
    const point = on(aheadM, rightM), flown = flownAt(scene, crew, altM, points.at(-1), point);
    points.push({ ...point, ...flown, leastM: sureM && Math.min(sureM, flown.altM) });
  }
  if (!lands) return points;
  const last = points.at(-1), final = placeAt(offset(to, headingTo(to, last), Math.min(FINAL_M, distance(to, last) / 2)));
  points.push({ ...final, altM: isHelicopter ? altM : FINAL_AGL_M, altRef: 'AGL', leastM: 0 });
  return [...points, { ...placeAt(to), leastM: 0 }];
}

/** Does this way do, for the map, for our own ground, for the enemy, for the players and for the triggers? The code of what it meets. */
function whyNot(scene, crew, route, bases) {
  const { world: { terrain }, played, side, isHomeGround } = scene;
  if (samplesOf(route, HOME_STEP_M).some((p) => isOff(terrain, p) || !isHomeGround(p))) return 'TRAFFIC_NO_WAY';
  if (played.isWatched(side, crew.category, route)) return 'TRAFFIC_WATCHED';
  if (!played.isFarFromEnemy(route)) return 'TRAFFIC_ENEMY_NEAR';
  return isClearOf(played.ways, route, bases) ? null : 'TRAFFIC_NO_WAY';
}

/**
 * The flight, when everything about it holds: its way, its hours at both ends, its stands, and how many are in the air.
 * `leavesS`: when its wheels leave the ground, or when it is in the air somewhere
 */
function checked(scene, crew, { kind, from, to, route, leavesS, atS }, say) {
  const { played } = scene, flownS = pathLength(route) * 3.6 / crew.kmh;
  const isOnRunway = from && leavesS === ON_RUNWAY_S, upS = !from ? 0 : isOnRunway ? ON_RUNWAY_S : UP_IN_S[crew.category];
  const startS = Math.round(leavesS - upS), downS = Math.round(leavesS + flownS + LANDS_IN_S[crew.category]);
  if (startS < 0) return null;
  // whoever goes away is counted until the end: nothing says that DCS takes him away
  const goneS = to ? downS : Math.max(played.endS, leavesS + flownS);
  for (const [base, hourS] of [[from, leavesS], [to, downS]]) {
    if (!base || hourS === atS) continue;
    const closed = whyClosed(scene, base, hourS);
    if (closed) return void say(closed);
  }
  if (to && to.landings >= scene.world.level.landings) return void say('TRAFFIC_BUSY');
  const count = [crew.count, 1].find((n) => mostBetween(scene, startS, goneS) + n <= scene.most);
  if (!count) return void say('TRAFFIC_ENOUGH');
  if (from && from === to && Math.abs(downS - leavesS) < 2 * APART_S) return null;
  if (isOnRunway && !from.field.runways.length) return null;
  const stands = standsFor(scene, { ...crew, count }, isOnRunway ? null : from, to);
  if (!stands) return void say('TRAFFIC_NO_STAND');
  const reason = whyNot(scene, crew, route, [from, to].filter(Boolean));
  if (reason) return void say(reason);
  return { ...crew, kind, count, from, to, route, startS, leavesS, downS: to ? downS : null, goneS, ...stands };
}

/** How many are in the air at one time, between two hours. */
function mostBetween({ up }, fromS, toS) {
  const during = up.filter((one) => one.fromS < toS && one.toS > fromS);
  const atOnce = (s) => during.reduce((sum, one) => sum + (one.fromS <= s && one.toS > s ? one.count : 0), 0);
  return Math.max(0, ...[fromS, ...during.map((one) => Math.max(fromS, one.fromS))].map(atOnce));
}

/** Notes what a flight takes: its hours on the runways, its stands, its place in the air. */
function keep(scene, flight) {
  const { from, to, leavesS, downS, startS, goneS, count, starts, lands } = flight;
  if (from) from.hours.push(leavesS);
  if (to) {
    to.hours.push(downS);
    to.landings++;
  }
  for (const [base, some] of [[from, starts], [to, lands]]) some?.forEach(({ id }) => base.held.add(id));
  scene.up.push({ fromS: startS, toS: goneS + 2 * MINUTE_S, count });
  return flight;
}

/** The stands that it leaves and those where it parks for good, which nobody else gets. One that comes back takes its own again. */
function standsFor(scene, crew, from, to) {
  const starts = from && freeStands(scene, from, crew), lands = to && (to === from ? starts : freeStands(scene, to, crew));
  return (from && !starts) || (to && !lands) ? null : { starts, lands };
}

function freeStands({ world }, place, { category, sizeM, count }) {
  const { state, terrain, tables } = world, { field, base, isHome } = place;
  place.free ??= (() => {
    const holders = holdersOf({ state, terrain }, field.id), kept = keptForLanding(state, field.id);
    const parked = groups(state).filter((group) => ['plane', 'helicopter'].includes(group.category)
      && group.route[0]?.type !== 'turningPoint')
      .flatMap(({ units }) => units).filter((unit) => distance(unit, field) < 6000);
    const halfOf = ({ type }) => Math.hypot(...(tables.aircraft.types[type]?.sizeM ?? [20, 20]).slice(0, 2)) / 2;
    const isBeside = (stand) => parked.some((unit) => distance(unit, stand) < FROM_DEPARTURE_M + halfOf(unit));
    const open = underTheSky(terrain, field).filter((stand) => !holders.get(stand.id).length && !kept.has(String(stand.id)));
    // whoever lands there without a stand of his own takes any of them
    const coming = groups(state).filter((group) => endsAt(group) === field.id && !group.units[0].landingStandId)
      .reduce((sum, { units }) => sum + units.length, 0);
    // the parked aircraft of the players' bases have their share
    return { open: open.filter((stand) => !isBeside(stand)), most: Math.floor((open.length - coming - place.kept) / (isHome ? 2 : 1)) };
  })();
  const { open, most } = place.free, usable = open.filter((stand) => !place.held.has(stand.id) && fits(stand, category, sizeM));
  if (place.held.size + count > most || usable.length < count) return null;
  // the smallest that will do: the large ones are few; near the players, who watch it come
  const near = isHome && base.flights.find(({ players }) => players > 0) || field;
  const roomOf = ({ lengthM, widthM }) => Math.round((lengthM || 60) * (widthM || 60) / 400);
  const [first] = usable.toSorted((a, b) => roomOf(a) - roomOf(b) || distance(a, near) - distance(b, near));
  const others = usable.filter((stand) => stand !== first).sort((a, b) => distance(a, first) - distance(b, first));
  return [first, ...others.slice(0, count - 1)];
}

/** From here to another base, or from there to here. */
function fromBaseToBase(scene, random, at, atS, say) {
  // nobody comes down as the mission starts: he would have left before it
  const isComing = atS > ON_RUNWAY_S && random() < 0.5, { played } = scene;
  const others = scene.fields.filter((one) => one !== at && one.isFar && distance(one, at) <= LEG_M.transport[1]
    && distance(one, at) >= LEG_M.helicopter[0]);
  if (!others.length) return void say('TRAFFIC_NO_WAY');
  for (let i = 0; i < TRIES.ways; i++) {
    const other = pick(random, others), metres = distance(at, other), crew = crewFor(scene, random, 'base', [at, other]);
    if (!crew) { say('TRAFFIC_NO_TYPE'); continue; }
    const [least, most] = LEG_M[crew.sort], [from, to] = isComing ? [other, at] : [at, other];
    if (metres < least || metres > most) continue;
    const altM = heightFor(random, crew), asideM = i % 3 ? between(random, -0.3, 0.3) * metres : 0;
    const route = wayBetween(scene, crew, { from, to, lands: true, leaves: true, altM, asideM });
    const flownS = pathLength(route) * 3.6 / crew.kmh + LANDS_IN_S[crew.category], leavesS = isComing ? Math.round(atS - flownS) : atS;
    if (!isComing && leavesS + flownS > played.endS) continue;
    const made = checked(scene, crew, { kind: 'base', from, to, route, leavesS, atS }, say);
    if (made) return made;
  }
  return null;
}

/** A turn around its own base. */
function aroundHome(scene, random, at, atS, say) {
  for (let i = 0; i < TRIES.ways; i++) {
    const crew = crewFor(scene, random, 'round', [at]);
    if (!crew) return void say('TRAFFIC_NO_TYPE');
    const outDeg = 360 * random(), turnDeg = between(random, 45, 80) * (random() < 0.5 ? 1 : -1), altM = heightFor(random, crew);
    const farM = between(random, ...ROUND_M[crew.category]), route = [placeAt(at)];
    for (const point of [0, 1, ...(crew.category === 'helicopter' ? [2]
      : [])].map((k) => placeAt(offset(at, outDeg + k * turnDeg, farM)))) {
      route.push({ ...point, ...flownAt(scene, crew, altM, route.at(-1), point) });
    }
    if (crew.category === 'plane') {
      const final = placeAt(offset(at, headingTo(at, route.at(-1)), FINAL_M));
      route.push({ ...final, altM: FINAL_AGL_M, altRef: 'AGL', leastM: 0 });
    }
    route.push({ ...placeAt(at), leastM: 0 });
    const made = checked(scene, crew, { kind: 'round', from: at, to: at, route, leavesS: atS, atS }, say);
    if (made && made.downS <= scene.played.endS) return made;
  }
  return null;
}

/** Beyond the map; where nobody knows its edge, beyond all its airfields. */
const isOff = (terrain, p) => terrain.ground(p) === 'outside' || (!hasGround(terrain)
  && terrain.airfields.every((field) => distance(field, p) > BEYOND_FIELDS_M));

/** How far one goes that way before the edge of the map, at most `mostM`. */
function toEdgeM({ world: { terrain } }, from, headingDeg, mostM) {
  for (let metres = 10000; metres <= mostM; metres += 5000) {
    if (isOff(terrain, offset(from, headingDeg, metres))) return metres - 10000;
  }
  return mostM;
}

/** In from far away, and down here at that hour. */
function fromTheEdge(scene, random, at, atS, say) {
  const { played } = scene;
  for (let i = 0; i < TRIES.ways; i++) {
    const crew = crewFor(scene, random, 'in', [at]);
    if (!crew) return void say('TRAFFIC_NO_TYPE');
    const headingDeg = 360 * random(), altM = heightFor(random, crew), downS = atS - LANDS_IN_S[crew.category];
    const mostM = toEdgeM(scene, at, headingDeg, COMES_FROM_M.usual), inTimeM = downS * crew.kmh / 3.6, isThere = inTimeM < mostM;
    const metres = Math.min(mostM, inTimeM);
    if (metres < (isThere ? COMES_FROM_M.atStart : COMES_FROM_M.least)) { say('TRAFFIC_NO_WAY'); continue; }
    const from = placeAt(offset(at, headingDeg, metres * 0.999)), route = wayBetween(scene, crew, { from, to: at, lands: true, altM });
    const leavesS = Math.max(0, Math.round(downS - pathLength(route) * 3.6 / crew.kmh));
    if (isSeenComing(scene, from, leavesS)) { say('TRAFFIC_NO_WAY'); continue; }
    const made = checked(scene, crew, { kind: 'in', from: null, to: at, route, leavesS, atS }, say);
    if (made) return made;
  }
  return null;
}

/** Away from here, and still on its way when the session ends: nobody knows what DCS does of one that has come to the end of its route. */
function toTheEdge(scene, random, at, atS, say) {
  const { played } = scene;
  for (let i = 0; i < TRIES.ways; i++) {
    const crew = crewFor(scene, random, 'out', [at]);
    if (!crew) return void say('TRAFFIC_NO_TYPE');
    const headingDeg = 360 * random(), altM = heightFor(random, crew), goesM = (played.endS - atS + 5 * MINUTE_S) * crew.kmh / 3.6;
    if (toEdgeM(scene, at, headingDeg, goesM + 5000) < goesM) { say('TRAFFIC_NO_WAY'); continue; }
    const route = wayBetween(scene, crew, { from: at, to: offset(at, headingDeg, goesM), leaves: true, altM });
    const made = checked(scene, crew, { kind: 'out', from: at, to: null, route, leavesS: atS, atS }, say);
    if (made) return made;
  }
  return null;
}

/** Across the sky beside a base, or high over it, from one side of the map to the other: it is still on its way when the session ends. */
function acrossTheSky(scene, random, at, atS) {
  const { played } = scene, say = () => {};
  for (let i = 0; i < TRIES.ways; i++) {
    const crew = crewFor(scene, random, 'past', [at]);
    if (!crew) return null;
    const headingDeg = 360 * random(), middle = offset(at, headingDeg, 0, between(random, ...PASSES_M) * (i % 2 ? 1 : -1));
    const mps = crew.kmh / 3.6, goesM = (played.endS - atS + 5 * MINUTE_S) * mps, altM = heightFor(random, crew);
    const beforeM = Math.min(atS * mps, PASSES_FROM_M, toEdgeM(scene, middle, headingDeg + 180, PASSES_FROM_M));
    if (toEdgeM(scene, middle, headingDeg, goesM + 5000) < goesM) continue;
    const from = placeAt(offset(middle, headingDeg, -beforeM)), to = placeAt(offset(middle, headingDeg, goesM));
    const flown = flownAt(scene, crew, altM, from, to), leavesS = Math.max(0, Math.round(atS - beforeM / mps));
    const sure = { altM: flown.altM, altRef: flown.altRef, leastM: crew.category === 'plane' ? flown.altM : 0 };
    if (isSeenComing(scene, from, leavesS)) continue;
    const made = checked(scene, crew, { kind: 'past', from: null, to: null, route: [{ ...from, ...sure }, { ...to, ...sure }], leavesS,
      atS }, say);
    if (made) return { ...made, beside: at };
  }
  return null;
}

/** Would a player see it come out of nowhere, once the game has begun? */
const isSeenComing = ({ played: { ways } }, from, startS) => startS > 0
  && ways.some((way) => samplesOf(way.length > 1 ? way : [way[0], way[0]], 5000).some((p) => distance(p, from) < UNSEEN_M));

const MAKERS = { base: fromBaseToBase, round: aroundHome, in: fromTheEdge, out: toTheEdge };

/** The operations that write the flights, each with a frequency that nobody of the mission has. */
function written(world, { side }, flights, random) {
  const { tables, state } = world, taken = groups(state).map(({ frequencyMhz }) => frequencyMhz).filter(Boolean);
  const byCount = [...Map.groupBy(flights, ({ type }) => type).values()].sort((a, b) => b.length - a.length).map(([one]) => one);
  const mhzOf = quietFrequencies(byCount, { tables, taken, random }), operations = [];
  for (const flight of flights) {
    const { from, to, route, startS, kmh, type, count } = flight, first = operations.length, groupId = `$${first}.groupId`;
    const home = flight.beside ?? (from?.isHome ? from : to ?? from), { base } = home, [start, ...points] = route;
    const isLong = pathLength(route) > 2 * COMES_FROM_M.usual, mhz = mhzOf(flight);
    const way = points.map(({ x, y, altM, altRef }, i) => ({ pos: { x, y }, ...(to && i === points.length - 1
      ? { type: 'land', airbaseId: to.id, speedKmh: kmh } : { altM, altRef, speedKmh: kmh }) }));
    operations.push({ op: 'add_flight', input: { side, country: base.country, type, count, player: false, peaceful: true, startS,
      ...(from ? { airbaseId: from.id, ...(flight.starts
        ? { start: 'parkingHot', stands: flight.starts.map((stand) => standRef(from.field, stand)) } : { start: 'runway' }) }
        : { start: 'air', pos: { x: start.x, y: start.y } }),
      route: way, ...world.named(base, 'traffic') } },
    { op: 'set_payload', input: { groupId, fuelShare: isLong ? FUEL.long : FUEL.short, touch: false } },
    { op: 'set_group', input: { groupId, ...(mhz && { frequencyMhz: mhz, modulation: 'AM' }), hiddenOnMap: true, hiddenOnMfd: true,
      hiddenOnPlanner: true, touch: false } });
    if (to) operations.push({ op: 'set_landing_stands', input: { groupId, touch: false,
      stands: flight.lands.map((stand) => standRef(to.field, stand)) } });
  }
  return operations;
}
