/**
 * An invented country of 400 by 400 km that answers like a terrain file: a sea in the west, a river, a square road network, towns, woods
 * and twelve airfields. Every rule of the generator can be tried here, and each of its answers is easy to work out by hand. The mission is
 * one of the theatre of the tests: its airfields lend their numbers to these, in their order (1 to 12 over Syria).
 */
import { readFileSync } from 'node:fs';

const THEATRE = process.env.MG_THEATRE || 'Syria';
const { airports } = JSON.parse(readFileSync('data/tables/theatres.json', 'utf8')).theatres[THEATRE];
const NUMBERS = Object.keys(airports).map(Number).sort((a, b) => a - b);

const HALF_M = 200000;
const ROAD_STEP_M = 10000;
const TOWN_STEP_M = 25000;
const TOWN_RADIUS_M = 1500;
const COAST_Y = -150000;
const RIVER_X = 35000;
const RIVER_HALF_WIDTH_M = 100;
const FINE_WITHIN_M = 90000;
const WOOD_SHARE = 0.08;

/** An airfield with one runway from west to east and 24 stands east of its middle. */
export const airfieldAt = (id, name, x, y) => ({
  id, name, x, y,
  runways: [{ name: '09-27', x, y, headingDeg: 90, lengthM: 2600, widthM: 60 }],
  stands: Array.from({ length: 24 }, (_, i) => ({
    id: i + 1, name: String(i + 1), x: x + 500, y: y - 600 + i * 50, plane: i >= 4, helicopter: true, sheltered: i >= 20,
  })),
});

const AIRFIELDS = [
  ['North', 150000, -60000], ['Hill', 120000, 40000], ['Lake', 100000, 130000], ['Mill', 60000, -100000], ['Oak', 55000, 65000],
  ['Port', 5000, -120000], ['Mid', -5000, 5000], ['East', 0, 150000], ['Vale', -60000, -65000], ['Moor', -70000, 60000],
  ['South', -140000, -30000], ['Dune', -135000, 115000],
].map(([name, x, y], i) => airfieldAt(NUMBERS[i], name, x, y));
/** The number of one of them, and one that none of them has. */
export const numberOf = (name) => AIRFIELDS.find((a) => a.name === name).id;
export const SPARE = NUMBERS[AIRFIELDS.length];

const steps = (step) => Array.from({ length: 2 * Math.floor(HALF_M / step) + 1 }, (_, i) => -HALF_M + i * step);
const TOWNS = steps(TOWN_STEP_M).flatMap((x) => steps(TOWN_STEP_M).filter((y) => y > COAST_Y + 5000)
  .map((y) => ({ name: `Town ${x / 1000} ${y / 1000}`, x: x + 1000, y: y + 5000 })));

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const snap = (value, step) => Math.round(value / step) * step;
const inside = (p) => Math.abs(p.x) <= HALF_M && Math.abs(p.y) <= HALF_M;
const isWood = (p) => {
  const [i, j] = [Math.floor(p.x / 700), Math.floor(p.y / 700)];
  return (Math.imul(i * 73856093 ^ j * 19349663, 2654435761) >>> 0) / 4294967296 < WOOD_SHARE;
};
const nearestOf = (list, p) => list.reduce((best, o) => (distance(o, p) < distance(best, p) ? o : best));

function ground(p) {
  if (!inside(p)) return 'outside';
  if (p.y < COAST_Y || Math.abs(p.x - RIVER_X) < RIVER_HALF_WIDTH_M) return 'water';
  if (distance(nearestOf(AIRFIELDS, p), p) < 1800) return 'airfield';
  const town = { x: snap(p.x - 1000, TOWN_STEP_M) + 1000, y: snap(p.y - 5000, TOWN_STEP_M) + 5000 };
  if (distance(town, p) < TOWN_RADIUS_M) return 'town';
  return isWood(p) ? 'forest' : 'free';
}

/** Roads run along every multiple of 10 km, both ways; each meets the others where they cross. */
function nearestRoad(p, maxM) {
  const candidates = [{ x: snap(p.x, ROAD_STEP_M), y: p.y }, { x: p.x, y: snap(p.y, ROAD_STEP_M) }]
    .map((q) => ({ ...q, distanceM: distance(q, p) })).filter((q) => q.distanceM <= maxM && inside(q) && q.y > COAST_Y);
  return candidates.length ? candidates.reduce((a, b) => (b.distanceM < a.distanceM ? b : a)) : null;
}

function path(a, b) {
  const [ra, rb] = [nearestRoad(a, 4000), nearestRoad(b, 4000)];
  if (!ra || !rb) return null;
  const crossing = (q) => ({ x: snap(q.x, ROAD_STEP_M), y: snap(q.y, ROAD_STEP_M) });
  const [ca, cb] = [crossing(ra), crossing(rb)];
  const sameRoad = ra.x === rb.x && ra.x === ca.x || ra.y === rb.y && ra.y === ca.y;
  const points = (sameRoad ? [ra, rb] : [ra, ca, { x: ca.x, y: cb.y }, cb, rb]).map(({ x, y }) => ({ x, y }))
    .filter((p, i, all) => !i || distance(p, all[i - 1]) > 1);
  const lengthM = points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0);
  return { points, lengthM, offRoadM: [ra.distanceM, rb.distanceM] };
}

const BRIDGES = steps(ROAD_STEP_M).filter((y) => y > COAST_Y)
  .map((y, i) => ({ id: i + 1, x: RIVER_X, y, headingDeg: 0, lengthM: 220, kind: 'road', measured: i % 2 === 0 }));

/** Six buildings in the middle of each town that was read closely. */
const blockAt = (town, i) => ({ x: town.x + 60 * i, y: town.y + 40 * (i % 2), lengthM: 20 + 6 * i, widthM: 18, headingDeg: 30 * i });
const buildingsNear = (point, radiusM) => TOWNS.filter((t) => distance(t, point) < radiusM + 500 && coverage(t) === 'fine')
  .flatMap((t) => [0, 1, 2, 3, 4, 5].map((i) => blockAt(t, i)))
  .map((b) => ({ ...b, distanceM: distance(b, point) })).filter((b) => b.distanceM <= radiusM).sort((a, b) => a.distanceM - b.distanceM);

const coverage = (p) => (distance(p, { x: 0, y: 0 }) < FINE_WITHIN_M ? 'fine' : 'main');

export const flatland = {
  theatre: THEATRE,
  bounds: { minX: -HALF_M, maxX: HALF_M, minY: -HALF_M, maxY: HALF_M },
  ground,
  slopeDeg: () => 1,
  freeShare: (p) => (ground(p) === 'free' ? 1 : 0),
  roads: { nearest: nearestRoad, passesBy: (p, withinM) => nearestRoad(p, withinM) !== null, path, coverage },
  bridges: BRIDGES,
  buildings: { near: buildingsNear },
  airfields: AIRFIELDS,
  towns: TOWNS,
};

/** The same country with grass between the runways and the fences: guns can stand there. */
const onTarmac = (p) => AIRFIELDS.some((a) => Math.abs(p.x - a.x) < 100 && Math.abs(p.y - a.y) < 1400);
export const grassland = { ...flatland, ground: (p) => (ground(p) === 'airfield' && !onTarmac(p) ? 'free' : ground(p)) };
