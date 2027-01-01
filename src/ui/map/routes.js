/**
 * The routes. On the ground: a full line along the roads of DCS, a broken one off the roads, dots where no way is known. In the air: a
 * straight line in the colour of the side, with the pattern of the flight; the chosen one is a full line.
 */
import { roadLegs } from '../../core/route.js';
import { leaflet, overlay, toLatLng } from '../rp.js';
import { PAPER, SIDE_COLOURS } from './look.js';
import { scale, sight, touches, where } from './where.js';

const SMALLEST_PX = 12;
const BUDGET_MS = 12; // for the paths that nobody has looked for yet: the others come with the next frame

export function routeLayer(redraw) {
  const lib = leaflet(), layer = overlay('routes', 420), { pane } = layer.options, drawn = new Map();
  layer.getPane().style.pointerEvents = 'none';
  const renderer = lib.canvas({ pane, padding: 0.2 });
  const legs = createLegs();

  const line = ({ points, colour, weight, casing, dash }) => [
    casing && lib.polyline(points, { renderer, interactive: false, color: PAPER, weight: casing, opacity: 0.85 }),
    lib.polyline(points, { renderer, interactive: false, color: colour, weight, dashArray: dash, ...(dash && { lineCap: 'butt' }) }),
  ].filter(Boolean);

  return {
    draw({ things, passing, display, selected, editing, terrain, letters }) {
      const shown = thing => display.routes === 'all' || (thing === selected && (editing || display.routes === 'active'));
      const wanted = new Map(inSight([...things, ...(display.routes === 'all' ? passing : [])])
        .filter(thing => passing.includes(thing) || shown(thing)).map(thing => [thing.key, thing]));
      const known = legs.start(terrain), patternOf = thing => (thing === selected ? undefined : letters.get(thing.id)?.dash);
      for (const [key, { thing, whole, lines, dash }] of drawn) {
        if (wanted.get(key) === thing && whole && known && dash === patternOf(thing)) continue;
        lines.forEach(item => layer.removeLayer(item));
        drawn.delete(key);
      }
      for (const [key, thing] of wanted) {
        if (drawn.has(key)) continue;
        const found = thing.view.category === 'vehicle' ? legs.of(thing.view, thing === selected) : null;
        const dash = patternOf(thing);
        const inTheAir = () => (passing.includes(thing) ? passingLine(thing.view) : airLine(thing.view, dash));
        const lines = (found ? groundLines(thing.view, found) : inTheAir()).flatMap(line);
        lines.forEach(item => item.addTo(layer));
        drawn.set(key, { thing, lines, dash, whole: !found || found.every(leg => leg.kind !== 'later') });
      }
      if ([...drawn.values()].some(({ whole }) => !whole)) requestAnimationFrame(redraw);
    },
  };
}

function inSight(things) {
  const frame = sight(0), by = scale();
  return things.filter(({ kind, view }) => {
    if (kind !== 'group' || view.route.length < 2) return false;
    const places = view.route.map(where), first = places[0];
    return touches(frame, places) && places.some(p => Math.hypot(p.x - first.x, p.y - first.y) * by > SMALLEST_PX);
  });
}

/** The legs of the ground routes, kept as long as the route and the terrain do not change. Finding a path can take 20 ms. */
function createLegs() {
  let known = new WeakMap(), land = null, until = 0;
  return {
    /** To call before each drawing. @returns {boolean} false when the terrain is another one: all the paths are to be found again */
    start(terrain) {
      const same = terrain === land;
      if (!same) known = new WeakMap();
      land = terrain;
      until = performance.now() + BUDGET_MS;
      return same;
    },
    of(view, now) {
      if (!known.has(view.route)) {
        if (!now && performance.now() > until) return view.route.slice(1).map((_, i) => ({ from: i, to: i + 1, kind: 'later' }));
        known.set(view.route, roadLegs(view.route, land));
      }
      return known.get(view.route);
    },
  };
}

function groundLines({ route, side }, legs) {
  const colour = SIDE_COLOURS[side];
  return legs.flatMap(({ from, to, kind, points }) => {
    const [start, end] = [where(route[from]).at, where(route[to]).at], offRoad = { colour, weight: 3, dash: '4 7' };
    if (kind !== 'road') return [{ ...offRoad, points: [start, end], ...(kind === 'unknown' && { dash: '1 9', weight: 5 }) }];
    const road = points.map(toLatLng);
    return [
      { ...offRoad, points: [start, road[0]] },
      { points: road, colour, weight: 4, casing: 7 },
      { ...offRoad, points: [road.at(-1), end] },
    ];
  });
}

const airLine = ({ route, side }, dash) => [{ points: route.map(point => where(point).at), colour: SIDE_COLOURS[side], weight: 2.5,
  casing: 6, dash }];
/** One that is there for the eye alone: thin and grey, under the ways of the mission. */
const passingLine = ({ route }) => [{ points: route.map(point => where(point).at), colour: '#4b5563', weight: 1.2, dash: '2 6' }];
