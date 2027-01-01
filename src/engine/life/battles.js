/**
 * The war that goes on without the players: smoke on the horizon, guns that fire at a field, two platoons that shell each other, two
 * fighters that turn high up. Nobody of it can be met, nor meets anybody: it is further than its own weapons and than any flight of the
 * players goes, nobody else sees it, and nobody dies, so that it lasts. Everything fires by the hour, at a place, and not at somebody: in
 * DCS, two forces that were left face to face did not fire at all, were gone in two minutes, or had no shell left after two.
 */
import { countryHas, countryInfo } from '../../core/tables.js';
import { distance, headingTo, offset } from '../../core/geo.js';
import { groundProblem, hasGround } from '../../core/ground.js';
import { isAircraft } from '../../core/kinds.js';
import { clock, countriesOfSides, groups } from '../../core/views.js';
import { distanceToPath, samplesOf } from '../geometry.js';
import { between, pick } from '../random.js';
import { OTHER_SIDE, fieldsOf, playedIn } from './played.js';
import { aircraftOf, familyOf } from './things.js';

/** From the objective, from the ways of the players, and from everybody else of the mission, those of the sky that we put included. */
const FROM_M = { objective: 30000, players: 25000, troops: 15000, airfield: 8000, flights: 12000 };
/** A gun is further than it fires, and so much more. */
const BEYOND_REACH_M = 15000;
/** No gun of the table fires further. */
const GUN_REACH_M = 22000;
/** Near enough to be seen from the air: the nearest of a few places that will do. */
const SEEN_FROM_M = 62000, TRIES = { places: 900, good: 10, around: 40, sky: 300, smokes: 60 };
/** Ahead of the middle, on the side of each: its tanks, and where the shells of the others fall; and how far behind its guns are. */
const TANKS_M = 850, SHELLS_M = 1900, GUNS_M = 7500;
const ROOM = { slopeDeg: 6, roadM: 35, houseM: 80, apartM: 60, share: 0.85 };
const SMOKES_M = [700, 3200], SMOKE_APART_M = 500, LEAST_SMOKES = 2;
/** What DCS calls its smokes: huge, with fire and without, and large with fire. */
const SMOKES = [4, 8, 3];
/**
 * One salvo of each side in so long, then the other; further apart when the shells would not last. In DCS, left to themselves, four M-109
 * had fired their 156 after fifteen minutes, four Abrams their 168 after twelve, and four T-72B the 48 that they fire at tanks after one
 * and
 * a half: by the hour, they last as long as one plays. `arms` of life.json has the shells of each.
 */
const EVERY_S = { guns: 8 * 60, tanks: 6 * 60 }, FIRST_S = 60, LAST_S = 30, WIDE_M = { guns: 200, tanks: 60 };
const LEAST_SHELLS = 2, MOST_SHELLS = 6;
/** Fighters are higher, and further: they are there for the last part, for as long as the fuel of the smallest lasts. */
const DUEL = { fromM: [60000, 130000], lastsS: 45 * 60, altM: [7000, 8500], apartM: 9000, kmh: 700, marginM: 20000 };
export const fightersUp = ({ level }, asked, endS) => (asked.kinds.includes('battles') && level.fight.fighters
  ? [{ fromS: Math.max(0, endS - DUEL.lastsS), toS: Infinity, count: 2 * level.fight.fighters }] : []);

const NOTHING = { operations: [], told: [], count: { statics: 0, flights: 0, bases: 0, ships: 0 } };
const say = (code, params = {}) => ({ code, params });

/** @returns {import('./index.js').Life} */
export function battlesLife(asked, world, random) {
  const side = world.bases[0]?.side;
  if (!side) return NOTHING;
  const foe = foeOf(asked, world, OTHER_SIDE[side]);
  if (!foe) return { ...NOTHING, told: [say('NO_FOE')] };
  const scene = sceneOf(world, side), { fight } = world.level, isBlind = !hasGround(world.terrain);
  const spot = placeOf(scene, random, isBlind ? { ...fight, guns: 0, tanks: 0 } : fight), operations = [], told = [];
  const teams = [{ side, country: world.bases[0].country, way: -1 }, { side: foe.side, country: foe.country, way: 1 }];
  if (spot) {
    world.found(spot);
    addSmokes(operations, scene, spot, teams);
    if (fight.guns && !isBlind) told.push(...addArms(operations, scene, spot, teams, 'guns'));
    if (fight.tanks && !isBlind) told.push(...addArms(operations, scene, spot, teams, 'tanks'));
    if (isBlind && fight.guns) told.push(say('BATTLE_NO_GROUND'));
  } else told.push(say('BATTLE_NO_PLACE'));
  const statics = operations.filter(({ op }) => op === 'add_static').length
    + operations.filter(({ op }) => op === 'add_group').reduce((sum, { input }) => sum + input.units.length, 0);
  const pairs = fight.fighters ? addFighters(operations, scene, random, spot, teams, fight.fighters) : 0;
  if (fight.fighters && !pairs) told.push(say('BATTLE_NO_SKY'));
  return { operations, told, count: { ...NOTHING.count, statics, flights: pairs } };
}

/** Who fights on the other side: whoever is there already, else the country that was asked. None: nobody guesses. */
function foeOf({ foe }, { state, tables }, side) {
  const members = countriesOfSides(state)[side], isMember = (name) => members.includes(countryInfo(tables, name)?.id);
  if (foe && isMember(foe)) return { side, country: foe };
  const there = groups(state).filter((group) => group.side === side && group.category !== 'static' && !group.dead);
  const real = there.find(({ country }) => !tables.life.joint.includes(country)) ?? there[0];
  return real ? { side, country: real.country } : null;
}

function sceneOf(world, side) {
  const { state, terrain } = world, played = playedIn(world, side), { objective, targets } = state.meta;
  const all = groups(state).filter(({ units }) => units.length), at = objective && (all.find(({ id }) => id === objective.group)
    ?? targets.find(({ id }) => id === objective.target));
  const wayOf = ({ x, y, route }) => [{ x, y }, ...route.slice(1).map((point) => ({ x: point.x, y: point.y }))];
  const troops = all.filter(({ category }) => category === 'vehicle' || category === 'ship');
  return { world, side, played, objective: at ? [[at]] : [], ways: played.ways, troops: troops.map(wayOf),
    statics: all.filter(({ category, units: [{ kind }] }) => category === 'static' && kind !== 'Effects').map(({ x, y }) => ({ x, y })),
    flights: all.filter(({ category, players }) => isAircraft(category) && !players).map(wayOf), fields: terrain.airfields,
    year: Number(clock(state).date.slice(0, 4)) };
}

const fromWay = (p, way) => (way.length > 1 ? distanceToPath(p, way) : distance(p, way[0]));
const isFar = (p, ways, metres) => ways.every((way) => fromWay(p, way) > metres);

/** May something stand there: far from everybody, off the ground of any airfield, and where no trigger counts who is there? */
function isApart({ objective, ways, troops, flights, statics, fields, played, side }, p, { playersM, radiusM = 0 }) {
  return isFar(p, ways, playersM) && isFar(p, objective, Math.max(FROM_M.objective, playersM)) && isFar(p, troops, FROM_M.troops)
    && isFar(p, flights, FROM_M.flights) && statics.every((one) => distance(one, p) > FROM_M.troops / 5)
    && fields.every((field) => distance(field, p) > FROM_M.airfield)
    && [side, OTHER_SIDE[side]].every((one) => ['vehicle', 'static'].every((category) => !played.isWatched(one, category, [p], radiusM)));
}

/** Level, open, off the roads and the houses, for a few vehicles side by side that look that way: the place of each, or null. */
function rowAt({ world: { terrain } }, p, { count, facingDeg, radiusM }) {
  if (terrain.ground(p) !== 'free' || terrain.freeShare(p, radiusM) < ROOM.share) return null;
  const row = Array.from({ length: count }, (_, i) => offset(p, facingDeg, 0, (i - (count - 1) / 2) * ROOM.apartM))
    .map(({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }));
  return row.every((one) => terrain.ground(one) === 'free' && terrain.slopeDeg(one) <= ROOM.slopeDeg
    && !terrain.roads.nearest(one, ROOM.roadM) && !terrain.buildings.near(one, ROOM.houseM).length) ? row : null;
}

const isLand = ({ world: { terrain } }, p) => !['water', 'outside', 'unknown', 'airfield'].includes(terrain.ground(p));

/**
 * Where it goes on: on the way from us to them, far enough from everybody, and as near as that allows, to be seen.
 * @returns {{ x: number, y: number, axisDeg: number, guns: object[], tanks: object[], smokes: object[] }|null}
 */
function placeOf(scene, random, { guns, tanks, smokes }) {
  const { ways, world: { bases } } = scene, seen = ways.length ? ways.flatMap((way) => samplesOf(way.length > 1 ? way : [way[0], way[0]],
    10000))
    : bases.map(({ x, y }) => ({ x, y }));
  const good = [];
  for (let i = 0; i < TRIES.places && good.length < TRIES.good; i++) {
    const p = offset(pick(random, seen), 360 * random(), between(random, FROM_M.players, SEEN_FROM_M));
    if (!isLand(scene, p) || !isApart(scene, p, { playersM: FROM_M.players + SHELLS_M, radiusM: SHELLS_M + SMOKES_M[1] })) continue;
    if (!ways.length && bases.some((base) => distance(base, p) < FROM_M.players)) continue;
    const axisDeg = axisAt(scene, p), spot = { x: Math.round(p.x), y: Math.round(p.y), axisDeg };
    const places = (aheadM, arm, count, playersM) => [-1, 1].map((way) => roomNear(scene, spot, way * aheadM, arm, count, playersM));
    const made = { ...spot, guns: guns ? places(GUNS_M, 'guns', guns, GUN_REACH_M + BEYOND_REACH_M) : [],
      tanks: tanks ? places(TANKS_M, 'tanks', tanks, FROM_M.players) : [] };
    if ([...made.guns, ...made.tanks].some((one) => !one)) continue;
    made.smokes = smokesAround(scene, random, made, smokes);
    if (made.smokes.length < Math.min(smokes, LEAST_SMOKES)) continue;
    good.push({ made, metres: Math.min(...(ways.length ? ways : bases.map((base) => [base])).map((way) => fromWay(p, way))) });
  }
  return good.sort((a, b) => a.metres - b.metres)[0]?.made ?? null;
}

/** From our side to theirs: from the nearest airfield of ours, or from the base of the players when it is the only one. */
function axisAt({ world, side }, p) {
  const ours = fieldsOf(world, side), from = (ours.length ? ours : world.bases).reduce((a, b) => (distance(a, p) < distance(b, p) ? a : b));
  return Math.round(headingTo(from, p));
}

/**
 * Free ground near a place ahead of the middle, or behind it, wide enough for a row of vehicles, which must all be apart from everybody.
 */
function roomNear(scene, spot, aheadM, arm, count, playersM) {
  const radiusM = (count - 1) * ROOM.apartM / 2 + 40, stepM = arm === 'guns' ? 300 : 120;
  for (let i = 0; i < TRIES.around; i++) {
    const turnDeg = i * 137.5, metres = stepM * Math.sqrt(i), middle = offset(spot, spot.axisDeg, aheadM);
    const p = offset(middle, turnDeg, metres), at = { x: Math.round(p.x), y: Math.round(p.y) };
    const row = rowAt(scene, at, { count, facingDeg: aheadM < 0 ? spot.axisDeg : spot.axisDeg + 180, radiusM });
    if (row && isApart(scene, at, { playersM, radiusM })) return { ...at, row };
  }
  return null;
}

/** Where the columns of smoke rise around the middle, one side then the other, off those who fight. */
function smokesAround(scene, random, spot, count) {
  const { world: { terrain } } = scene, others = [...spot.guns, ...spot.tanks], found = [];
  for (let i = 0; i < TRIES.smokes && found.length < count; i++) {
    const way = found.length % 2 ? 1 : -1, aheadM = way * between(random, ...SMOKES_M), rightM = between(random, -1, 1) * SMOKES_M[1];
    const p = offset(spot, spot.axisDeg, aheadM, rightM), at = { x: Math.round(p.x), y: Math.round(p.y) };
    if (!isLand(scene, at) || (hasGround(terrain) && groundProblem(terrain, 'static', at))) continue;
    if ([...others, ...found].some((one) => distance(one, at) < SMOKE_APART_M)
      || !isApart(scene, at, { playersM: FROM_M.players })) continue;
    found.push(at);
  }
  return found;
}

const addSmokes = (operations, { world }, spot, teams) => spot.smokes.forEach((pos, i) => {
  const { side, country } = teams[i % 2], { name, meta } = world.named(spot, 'battles');
  operations.push({ op: 'add_static', input: { side, country, type: 'big_smoke', pos, name, meta, hidden: true,
    look: { category: 'Effects', effectPreset: SMOKES[i % SMOKES.length], effectTransparency: 1 } } });
});

/** The countries of a side that could field this, the one that fights first. */
function mates({ state, tables: { countries: { countries } } }, { side, country }) {
  const ids = new Set(countriesOfSides(state)[side]);
  return [country, ...Object.keys(countries).filter((name) => name !== country && ids.has(countries[name].id))];
}

/** A type of that year that the country has, or one of its friends, and whose it is then. */
function armOf({ world, year }, team, arm) {
  const { tables } = world;
  for (const country of mates(world, team)) {
    const known = tables.life.arms[arm][familyOf(tables, country)]
      .filter(([type, from, until]) => from <= year && year <= (until ?? Infinity) && countryHas(tables, country, 'vehicle', type));
    if (known.length) return { country, type: known.at(-1)[0], shells: known.at(-1)[3] };
  }
  return null;
}

/** A group of each side, that waits for its hour, fires a little at a place where nobody is, and waits again, until the end. */
function addArms(operations, scene, spot, teams, arm) {
  const { world, played: { endS } } = scene, armed = teams.map((team) => armOf(scene, team, arm));
  // both sides fire as often as the one that has the fewest shells can, and the last salvo is half a minute before the end
  const shells = Math.min(...armed.filter(Boolean).map((one) => one.shells)), playsS = endS - FIRST_S - LAST_S;
  const salvos = Math.max(1, Math.min(Math.ceil(playsS / EVERY_S[arm]), Math.floor(shells / LEAST_SHELLS)));
  const everyS = Math.floor(playsS / (salvos - 0.5)), rounds = Math.min(MOST_SHELLS, Math.floor(shells / salvos));
  teams.forEach((team, i) => {
    if (!armed[i]) return;
    const at = spot[arm][i], pos = at.row[0], facing = (spot.axisDeg + (team.way < 0 ? 0 : 180)) % 360, first = operations.length;
    const aim = arm === 'guns' ? offset(spot, spot.axisDeg, -team.way * SHELLS_M) : offset(spot[arm][1 - i], facing, -80, 110);
    const target = { x: Math.round(aim.x), y: Math.round(aim.y) }, { name, meta } = world.named(spot, 'battles');
    operations.push({ op: 'add_group', input: { side: team.side, country: armed[i].country, name, meta, pos, headingDeg: facing,
      units: at.row.map((place) => ({ type: armed[i].type, pos: place, skill: 'Average' })),
        orders: { immortal: true, invisible: true } } },
    { op: 'set_group', input: { groupId: `$${first}.groupId`, hiddenOnMap: true, hiddenOnMfd: true, hiddenOnPlanner: true,
      touch: false } });
    for (let k = 0; k < salvos; k++) {
      const atS = FIRST_S + k * everyS + i * Math.round(everyS / 2), told = { groupId: `$${first}.groupId`, index: 0, touch: false };
      operations.push({ op: 'add_task', input: { ...told, task: 'hold', until: { atS } } },
        { op: 'add_task', input: { ...told, task: 'fireAtPoint', params: { pos: target, radiusM: WIDE_M[arm], rounds } } });
    }
  });
  return armed.some((one) => !one) ? [say('BATTLE_NO_ARMS', { year: scene.year })] : [];
}

/**
 * One of each side that turn beside each other, high up: no weapon, no radar, and nobody else sees them. @returns {number} how many
 * flights
 */
function addFighters(operations, scene, random, spot, teams, count) {
  const { world, played, ways, objective, year } = scene, { tables, terrain } = world;
  const types = teams.map(({ country }) => aircraftOf(tables, country, year).filter(({ sort }) => sort === 'fighter'));
  if (types.some((some) => !some.length)) return 0;
  const from = ways.length ? ways.flatMap((way) => samplesOf(way.length > 1 ? way : [way[0], way[0]], 10000)) : world.bases, good = [];
  for (let i = 0; i < TRIES.sky && good.length < TRIES.good; i++) {
    const p = offset(pick(random, from), 360 * random(), between(random, ...DUEL.fromM)),
      ring = [0, 90, 180, 270].map((deg) => offset(p, deg, DUEL.marginM));
    if (ring.some((one) => terrain.ground(one) === 'outside') || !isFar(p, [...ways, ...objective], DUEL.fromM[0] + DUEL.apartM)) continue;
    if (!played.isFarFromEnemy([offset(p, 0, DUEL.marginM), offset(p, 180, DUEL.marginM)])) continue;
    if (teams.some(({ side }) => played.isWatched(side, 'plane', [p], DUEL.marginM))) continue;
    good.push({ x: Math.round(p.x), y: Math.round(p.y), metres: Math.min(...from.map((one) => distance(one, p))) });
  }
  const at = good.sort((a, b) => a.metres - b.metres)[0];
  if (!at) return 0;
  const place = spot ?? at;
  if (!spot) world.found(place);
  const startS = Math.max(0, Math.round(played.endS - DUEL.lastsS)), axisDeg = spot?.axisDeg ?? 90;
  teams.forEach(({ side, country, way }, i) => {
    const middle = offset(at, axisDeg, way * DUEL.apartM / 2), { type } = pick(random, types[i]), first = operations.length;
    const pos = { x: Math.round(middle.x), y: Math.round(middle.y) }, altM = Math.round(between(random, ...DUEL.altM) / 100) * 100;
    const next = offset(pos, axisDeg + 90 * way, DUEL.apartM), { name, meta } = world.named(place, 'battles');
    const groupId = `$${first}.groupId`;
    operations.push({ op: 'add_flight', input: { side, country, type, count, player: false, peaceful: true, start: 'air', pos, startS,
      name, meta,
      route: [{ pos: { x: Math.round(next.x), y: Math.round(next.y) }, altM, speedKmh: DUEL.kmh }] } },
    { op: 'set_payload', input: { groupId, fuelShare: 1, touch: false } },
    { op: 'add_task', input: { groupId, index: 1, task: 'orbit', params: { pattern: 'circle', altM, speedKmh: DUEL.kmh }, touch: false } },
    { op: 'set_group', input: { groupId, orders: { invisible: true }, hiddenOnMap: true, hiddenOnMfd: true, hiddenOnPlanner: true,
      touch: false } });
  });
  return teams.length;
}
