/** The stands of an airfield: aircraft in clusters, with gaps, and what stands around them; then a camp on open ground beside. */
import { boxAt, discAt } from '../../core/gaps.js';
import { distance, headingTo } from '../../core/geo.js';
import { isAircraft } from '../../core/kinds.js';
import { get } from '../../core/lua.js';
import { LANDS } from '../../core/route.js';
import { hasRunwayFor } from '../../core/runways.js';
import { fits, holdersOf } from '../../core/stands.js';
import { stockView } from '../../core/stocks.js';
import { airbaseSides, groups } from '../../core/views.js';
import { angleBetween, distanceToPath, roundDeg } from '../geometry.js';
import { pick } from '../random.js';
import { campsBeside, takesYard, yardOn } from './camps.js';
import { axisOf, roomAround, toRunwayM } from './room.js';
import { isUnderRoof, underTheSky } from './roofs.js';
import { sceneAround } from './scenes.js';
import { FIGHTS, aircraftOf, flownAs } from './things.js';

/** Aircraft are put where the players see them: not under their nose, and not at the other end of the airfield. */
const SEEN_M = [60, 400];
/** Kept free, besides one stand for each aircraft that lands, where players come. */
export const KEPT_FREE = 4;
const CLUSTER = [2, 3, 3, 4];
/** The next stand of a row is not further than this. */
const ROW_M = 90;
/** A stand as wide as that is for the big ones. */
const WIDE_M = 36, BIG_M = 28;
const SORTS = 3, MOST_OF_ONE = 0.7;
/** The aircraft are chosen for the stands that come first: so many for each that is wanted. */
const NEARLY = 2;
const VARIED = 0.85, NEARLY_ALL = 0.8;

/**
 * @param {import('./index.js').Asked} asked @param {import('./index.js').LifeWorld} world @param {() => number} random
 * @returns {import('./index.js').Life}
 */
export function standsLife(asked, world, random) {
  const operations = [], told = [], count = { statics: 0, flights: 0, bases: 0, ships: 0 };
  for (const base of world.bases.filter(({ kind }) => kind === 'airfield')) {
    const room = roomAround(world, base), left = () => world.room.statics - operations.length, before = operations.length;
    const parked = parkOn(asked, world, random, base, room, left());
    for (const one of parked.aircraft) addScene(operations, world, base, one, room, { random, left, objects: parked.objects });
    if (parked.said) told.push(parked.said);
    const { level: { camps } } = world, eye = eyeOf(base) ?? parked.aircraft[0]?.stand ?? base, used = new Set();
    let yards = 0;
    for (const stand of parked.spare) {
      if (yards >= Math.ceil(camps / 2)) break;
      if (!takesYard(stand) || !parked.reserve.canTake(stand) || !room.isClear(stand, 0)) continue;
      const made = yardOn(world, random, { base, room, stand, headingDeg: headingOn(base.field, stand), left: left(),
        from: operations.length, used });
      if (!made.length) continue;
      yards++;
      parked.reserve.take(stand);
      room.take(stand, stand.widthM / 2);
      operations.push(...made);
    }
    operations.push(...campsBeside(world, random, { base, room, eye, count: camps - yards, left: left(), kind: 'stands',
      from: operations.length }));
    if (operations.length > before) count.bases++;
  }
  return { operations, told, count: { ...count, statics: operations.length } };
}

/** An aircraft, then what stands around it, tied to it: they move together, and go together. */
function addScene(operations, world, base, one, room, { random, left, objects }) {
  if (left() < 1) return;
  const { stand, headingDeg, aircraft } = one, main = operations.length, country = aircraft.country ?? base.country;
  operations.push(world.put(base, 'stands', { type: aircraft.type, country, pos: { x: stand.x, y: stand.y }, headingDeg,
    ...(aircraft.livery && { livery: aircraft.livery }) }));
  room.take(stand, Math.hypot(...aircraft.sizeM.slice(0, 2)) / 2);
  const most = Math.min(left(), Math.ceil(objects.left / objects.scenes));
  objects.scenes--;
  for (const { type, pos, headingDeg: turned, radiusM } of sceneAround(world, random, { stand, headingDeg, aircraft, country: base.country,
    most })) {
    if (!room.isOutOfTheWay(pos, radiusM) || !room.isLoose(discAt(pos, radiusM)) || isUnderRoof(room, stand, { ...pos, radiusM })) continue;
    objects.left--;
    operations.push(world.put(base, 'stands', { type, pos, headingDeg: turned, meta: { set: `$${main}.groupId` } }));
  }
}

/** Where the players of a base stand, the middle of them, or null. */
function eyeOf({ flights }) {
  const units = flights.filter(({ players }) => players > 0).flatMap((flight) => flight.units);
  if (!units.length) return null;
  return { x: units.reduce((sum, { x }) => sum + x, 0) / units.length, y: units.reduce((sum, { y }) => sum + y, 0) / units.length };
}

/**
 * Which aircraft goes on which stand.
 * @returns {{ aircraft: { stand: object, headingDeg: number, aircraft: object }[], objects: { left: number, scenes: number },
 *   spare: object[], reserve?: ReturnType<typeof reserveOf>, said?: { code: string, params: object } }}  `spare`: the stands that nobody
 *   has, the nearest to the players first
 */
function parkOn(asked, world, random, base, room, left) {
  const { tables, state, terrain, level, year } = world, { field } = base;
  const holders = holdersOf({ state, terrain }, field.id), nobody = { aircraft: [], objects: { left: 0, scenes: 0 }, spare: [] };
  const free = underTheSky(terrain, field).filter((stand) => !holders.get(stand.id).length && room.isClear(stand, 0)
    && room.isOutOfTheWay(stand, 0));
  const landing = landingOn(state, field.id);
  const params = { base: base.name };
  if (!free.length) return { ...nobody, said: { code: 'BASE_FULL', params } };
  // for DCS, a stand with a static on it is free: where the AI lands, half as many, as far from the runway as there is
  const isMet = landing.some(({ ai }) => ai), wanted = isMet ? Math.ceil(level.aircraft / 2) : level.aircraft;
  const eye = eyeOf(base) ?? busiest(free), usable = inRows(isMet ? farFromRunway(field, free) : free, eye, Boolean(base.players));
  const isFor = roomOn(field, room), cast = castFor(tables, base, { free: usable.slice(0, wanted * NEARLY), isFor }, year, random);
  if (!cast.length) {
    const isKnown = base.flights.length > 0 || aircraftOf(tables, base.country, year).length > 0;
    return { ...nobody, said: { code: isKnown ? 'NO_AIRCRAFT' : 'NO_AIRCRAFT_KNOWN', params: { ...params, year } } };
  }
  const isOpen = airbaseIsOpen(state, field.id), keepFree = asked.keepFree ?? (base.players || isOpen ? KEPT_FREE : 0);
  const open = field.stands.filter((stand) => !holders.get(stand.id).length);
  const reserve = reserveOf(tables, open, landing, keepFree);
  const chosen = clustersOn(usable, { cast, isFor, wanted: Math.min(wanted, left), reserve, random });
  const aircraft = chosen.map(({ stand, aircraft: type }) => ({ stand, aircraft: type, headingDeg: headingOn(field, stand) }));
  const objects = { left: Math.round(level.objects * aircraft.length / level.aircraft), scenes: aircraft.length };
  const taken = new Set(chosen.map(({ stand }) => stand)), spare = usable.filter((stand) => !taken.has(stand));
  if (aircraft.length >= wanted) return { aircraft, objects, spare, reserve };
  return { aircraft, objects, spare, reserve, said: { code: aircraft.length ? 'FEWER_AIRCRAFT' : 'BASE_FULL',
    params: { ...params, placed: aircraft.length, wanted } } };
}

/** Does an aircraft hold on a stand, by the sizes of both and by what is around it? Each answer is looked for once. */
function roomOn(field, room) {
  const known = new Map();
  const look = (stand, { category, sizeM }) => {
    if (!fits(stand, category, sizeM)) return false;
    const shape = boxAt(stand, headingOn(field, stand), sizeM), radiusM = Math.hypot(sizeM[0], sizeM[1]) / 2;
    if (!room.isOffRunways(stand, radiusM) || !room.isLoose(shape)) return false;
    return !isUnderRoof(room, stand, { x: stand.x, y: stand.y, radiusM }, shape);
  };
  return (stand, aircraft) => {
    const key = `${stand.id} ${aircraft.type}`;
    if (!known.has(key)) known.set(key, look(stand, aircraft));
    return known.get(key);
  };
}

/** Each aircraft that comes down on an airfield, its own after its flight and the others. */
function landingOn(state, airbaseId) {
  return groups(state).filter(({ category, route }) => isAircraft(category) && route.length > 1
    && route.slice(1).some((point) => LANDS.includes(point.type) && point.airbaseId === airbaseId))
    .flatMap((flight) => flight.units.map(({ type }) => ({ type, category: flight.category, ai: !flight.players })));
}

/** Can somebody come there during the game? */
const airbaseIsOpen = ({ docs }, id) => Boolean(docs.warehouses && stockView(get(docs.warehouses.root, 'airports', id))?.dynamicSpawn);

/**
 * Who may still take a stand: a stand for each aircraft that lands, on those that take it, so many kept free, and half of the rest at most.
 * @returns {{ canTake: (stand: object) => boolean, take: (stand: object) => void }}
 */
export function reserveOf(tables, open, landing, keepFree) {
  const types = [...new Map(landing.map((one) => [one.type, one])).values()];
  const wishes = [() => true, ...types.map(({ type, category }) => (stand) => fits(stand, category, tables.aircraft.types[type]?.sizeM))];
  const shares = wishes.map((isFor) => ({ isFor, taken: 0,
    most: Math.max(0, Math.floor((open.filter(isFor).length - landing.length - keepFree) / 2)) }));
  return {
    canTake: (stand) => shares.every(({ isFor, taken, most }) => !isFor(stand) || taken < most),
    take: (stand) => shares.filter(({ isFor }) => isFor(stand)).forEach((share) => share.taken++),
  };
}

/**
 * Three sorts of aircraft at most, as each has stands that take it and a runway: what the players fly first, then one that fights, then
 * one that carries.
 */
function castFor(tables, base, { free, isFor }, year, random) {
  // on a map without its ground nobody knows how long a runway is: the aircraft is then taken at its word
  const { field } = base, isUnknown = field.runways.every(({ lengthM }) => !lengthM);
  const isHere = (one) => free.some((stand) => isFor(stand, one)) && (isUnknown || hasRunwayFor(field, one, tables));
  const flown = [...base.flights].sort((a, b) => b.players - a.players).map((flight) => flownAs(tables, flight)).filter(Boolean);
  const own = flown.filter(isHere).slice(0, 1), year0 = aircraftOf(tables, base.country, year).filter(isHere);
  const others = year0.filter(({ type }) => !flown.some((one) => one.type === type));
  const cast = [...own];
  // a stand that two of them could take is never in a row of one type: whoever brings that to the most stands is wanted first
  const choose = (...sorts) => {
    const poor = free.filter((stand) => cast.filter((one) => isFor(stand, one)).length < 2);
    const left = others.filter((one) => !cast.includes(one)), among = poor.length > free.length * (1 - VARIED) ? poor : free;
    const gains = new Map(left.map((one) => [one, among.filter((stand) => isFor(stand, one)).length]));
    const good = left.filter((one) => gains.get(one) >= Math.max(...gains.values()) * NEARLY_ALL);
    const wished = good.filter(({ sort }) => sorts.includes(sort));
    if (good.length && cast.length < SORTS) cast.push(pick(random, wished.length ? wished : good));
  };
  const isOfRotors = own[0]?.category === 'helicopter';
  if (!own.length) choose(...FIGHTS);
  choose(...(isOfRotors ? ['helicopter'] : FIGHTS));
  choose(...(isOfRotors ? [...FIGHTS, 'transport'] : ['helicopter', 'transport']));
  return cast;
}

/** The stand that has the most others around it. */
const busiest = (stands) => stands.reduce((best, stand) => {
  const around = stands.filter((other) => distance(other, stand) < 250).length;
  return around > best.around ? { around, stand } : best;
}, { around: -1, stand: null }).stand;

const farFromRunway = (field, stands) => [...stands].sort((a, b) => (toRunwayM(field, b) - toRunwayM(field, a)) || a.id - b.id)
  .slice(0, Math.ceil(stands.length / 2));

/** The stands one after the other along their rows, from the nearest to the players that is not under their nose. */
function inRows(stands, eye, hasPlayers) {
  const [near, far] = SEEN_M, rank = (stand) => {
    const metres = distance(stand, eye);
    if (!hasPlayers) return metres;
    return metres < near ? far + near - metres : metres;
  };
  const left = [...stands].sort((a, b) => rank(a) - rank(b) || a.id - b.id), ordered = [];
  while (left.length) {
    const last = ordered.at(-1);
    let next = 0;
    if (last && distance(last, eye) < far) {
      const beside = left.map((stand, i) => ({ i, metres: distance(stand, last) })).filter(({ metres }) => metres < ROW_M)
        .sort((a, b) => a.metres - b.metres)[0];
      next = beside?.i ?? 0;
    }
    ordered.push(...left.splice(next, 1));
  }
  return ordered;
}

/** Two to four of a type side by side, a gap, then another type; of none more than its share, as long as another can come. */
function clustersOn(stands, { cast, isFor, wanted, reserve, random }) {
  const chosen = [], later = [], most = Math.max(...CLUSTER, Math.ceil(wanted * MOST_OF_ONE));
  const isFull = (one) => cast.length > 1 && chosen.filter(({ aircraft }) => aircraft === one).length >= most;
  // a wide stand is for the big ones, as long as there are others
  const isWasted = (stand, { sizeM }) => stand.widthM >= WIDE_M && Math.max(...sizeM.slice(0, 2)) < BIG_M;
  const many = stands.filter(({ widthM }) => widthM < WIDE_M).length > wanted;
  // each in its turn, and never the last one again as long as another fits; what the players fly comes every other time
  let now = cast[0], last = null, left = pick(random, CLUSTER), isGap = false;
  const nextOf = () => {
    const others = cast.filter((one) => one !== last);
    return others.includes(cast[0]) && random() < 0.5 ? cast[0] : others.length ? pick(random, others) : last;
  };
  for (const stand of stands) {
    if (chosen.length >= wanted) break;
    if (isGap) {
      isGap = false;
      continue;
    }
    if (!reserve.canTake(stand)) continue;
    const order = [now, ...cast.filter((one) => one !== now && one !== last), ...(last && last !== now ? [last] : [])];
    const fit = order.filter((one) => isFor(stand, one) && !(many && isWasted(stand, one))), aircraft = fit.find((one) => !isFull(one));
    if (!aircraft) {
      if (fit.length) later.push({ stand, aircraft: fit[0] });
      continue;
    }
    if (aircraft !== now) [now, left] = [aircraft, pick(random, CLUSTER)];
    chosen.push({ stand, aircraft });
    reserve.take(stand);
    if (--left === 0) {
      last = now;
      [now, left, isGap] = [nextOf(), pick(random, CLUSTER), true];
    }
  }
  for (const one of later.filter(({ stand }) => reserve.canTake(stand)).slice(0, Math.max(0, wanted - chosen.length))) {
    if (!reserve.canTake(one.stand)) continue;
    chosen.push(one);
    reserve.take(one.stand);
  }
  return chosen;
}

// ---- the heading

/** Stands further apart than that are not of one row. */
const BESIDE_M = 70;
/** How far to the side of a row another one is looked for. */
const FACING_M = 120;

/**
 * Nobody gives the heading of a stand. An aircraft stands across the row of its stand, and the whole row looks the same way: where there
 * are fewer stands, or else towards the runway.
 * @param {{ stands: object[], runways: object[] }} field
 */
export function headingOn(field, stand) {
  const beside = nearestTo(field.stands, stand);
  if (!beside || distance(beside, stand) > BESIDE_M) return roundDeg(towardsRunway(field, stand) ?? 0);
  const row = rowOf(field.stands, stand, beside), acrossDeg = headingTo(stand, beside) + 90, ways = [acrossDeg, acrossDeg + 180];
  const [one, other] = ways.map((way) => row.reduce((sum, member) => sum + field.stands.filter((s) => !row.includes(s)
    && distance(s, member) < FACING_M && angleBetween(headingTo(member, s), way) < 45).length, 0));
  if (one !== other) return roundDeg(one < other ? ways[0] : ways[1]);
  const middle = { x: mean(row, 'x'), y: mean(row, 'y') }, wished = towardsRunway(field, middle);
  return roundDeg(wished === null || angleBetween(ways[0], wished) <= 90 ? ways[0] : ways[1]);
}

const mean = (points, axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length;
const nearestTo = (stands, stand) => stands.reduce((best, one) => (one.id !== stand.id
  && (!best || distance(one, stand) < distance(best, stand)) ? one : best), null);

/** The stands in line with two of them, each close to the last one. */
function rowOf(stands, stand, beside) {
  const alongDeg = headingTo(stand, beside), stepM = distance(stand, beside) * 1.6 + 4, row = [stand, beside];
  for (let i = 0; i < row.length; i++) {
    for (const one of stands) {
      if (row.includes(one) || distance(one, row[i]) > stepM) continue;
      const turn = angleBetween(headingTo(row[i], one), alongDeg);
      if (Math.min(turn, 180 - turn) < 20) row.push(one);
    }
  }
  return row;
}

function towardsRunway({ runways }, place) {
  const known = runways.filter(({ lengthM }) => lengthM);
  if (!known.length) return null;
  const nearest = known.map((runway) => ({ runway, awayM: distanceToPath(place, axisOf(runway)) }))
    .sort((a, b) => a.awayM - b.awayM)[0].runway;
  const across = [90, 270].map((way) => nearest.headingDeg + way), to = headingTo(place, nearest);
  return angleBetween(across[0], to) < angleBetween(across[1], to) ? across[0] : across[1];
}
