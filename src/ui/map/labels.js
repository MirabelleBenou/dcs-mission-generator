/**
 * The names on the map (K8): the objective, what is chosen, the points of one flight and the name of each on its route, the
 * threats, and how many groups are folded. The name of a thing can be touched, like its symbol.
 */
import { isAircraft } from '../../core/kinds.js';
import { drawnNames, map, toLatLng } from '../rp.js';
import { offset } from '../../core/geo.js';
import { t } from '../i18n.js';
import { systemName } from '../names.js';
import { distanceText } from '../units.js';
import { markLayer } from './marks.js';
import { mainFlight } from './profile_data.js';
import { inside, sight, where } from './where.js';

const LETTER_PX = 7.4, SIDES_PX = 14, HALF_HEIGHT_PX = 12;
const FONT = "700 12px 'B612', 'Oswald', sans-serif";     // that of .mg-tag
const GAP_PX = 24, ABOVE_PX = 38;
const LINE_PX = 18;               // from the line around what is in hand to the middle of its label
const MOST_THREATS = 14, MOST_FLIGHTS = 7, MOST_UNITS = 300;
const LONGEST = 24;
const ALONG = [1 / 2, 1 / 3, 2 / 3, 1 / 5, 4 / 5]; // where a name may stand on a leg, and where its number may
const ALONG_CLOSER = [...ALONG, 2 / 5, 3 / 5, 1 / 4, 3 / 4, 1 / 10, 9 / 10];
const APART_PX = 16;              // closer than that to another route, a name could be that of the other one

const cut = text => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text);

/**
 * Finds a place for each label: the first of its spots that is free and in the frame. Pure: the tests run it in Node.
 * @typedef {{ x: number, y: number, text: string, align: 'right'|'left'|'centre'|'corner' }} Spot  'corner': on the symbol itself
 * @param {{ key: string, spots: Spot[], needed?: boolean }[]} labels  the most important first; `needed`: its last spot rather than none
 * @param {[number, number, number, number][]} taken  boxes that no label may cover: left, top, right, bottom
 * @param {{ x: number, y: number }} size  of the frame
 * @param {(text: string) => number} [widthOf]  of a text, in pixels
 * @returns {Map<string, Spot>}
 */
export function placeLabels(labels, taken, size, widthOf = text => text.length * LETTER_PX) {
  const boxes = [...taken], placed = new Map();
  const free = ([left, top, right, bottom]) => left > 4 && top > 4 && right < size.x - 4 && bottom < size.y - 4
    && !boxes.some(box => left < box[2] && box[0] < right && top < box[3] && box[1] < bottom);
  for (const { key, spots, needed } of labels) {
    const spot = spots.find(one => free(boxOf(one, widthOf))) ?? (needed ? spots.at(-1) : null);
    if (!spot) continue;
    boxes.push(boxOf(spot, widthOf));
    placed.set(key, spot);
  }
  return placed;
}

/**
 * The places for a name on a route, the best first: away from the other routes, on the longest legs, in their middle. Pure.
 * @typedef {{ x: number, y: number }} Point
 * @param {Point[]} route @param {Point[][]} others  in pixels @param {number[]} [along]  the parts of a leg to try
 * @returns {Point[]}
 */
export function placesOnRoute(route, others, along = ALONG) {
  const legsOf = points => points.slice(1).map((to, i) => [points[i], to]), theirs = others.flatMap(legsOf);
  const between = ([a, b], part) => ({ x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part });
  const legs = legsOf(route).sort((a, b) => lengthOf(b) - lengthOf(a));
  const places = along.flatMap(part => legs.map(leg => between(leg, part)));
  const isApart = place => theirs.every(leg => toLeg(place, leg) >= APART_PX);
  return [...places.filter(isApart), ...places.filter(place => !isApart(place))];
}

/**
 * A few letters for each of these names, where the whole of it has no room: the number at its end, the same as on the timeline. None when
 * two of them would then read the same. Pure.
 * @param {string[]} names @returns {string[]}  '' without any
 */
export function shortNames(names) {
  const numbers = names.map(name => name.match(/\d+$/)?.[0] ?? '');
  return numbers.map((number, i) => (number !== names[i] && numbers.indexOf(number) === numbers.lastIndexOf(number) ? number : ''));
}

const lengthOf = ([a, b]) => Math.hypot(b.x - a.x, b.y - a.y);

/** From a point to the closest one of a leg. */
function toLeg({ x, y }, [a, b]) {
  const [right, down] = [b.x - a.x, b.y - a.y], square = right ** 2 + down ** 2;
  const part = square ? Math.min(1, Math.max(0, ((x - a.x) * right + (y - a.y) * down) / square)) : 0;
  return Math.hypot(a.x + right * part - x, a.y + down * part - y);
}

function boxOf({ x, y, text, align }, widthOf) {
  const width = widthOf(text) + SIDES_PX;
  const left = { right: x + GAP_PX, left: x - GAP_PX - width, centre: x - width / 2, corner: x }[align];
  return [left, y - HALF_HEIGHT_PX, left + width, y + HALF_HEIGHT_PX];
}

/** « + 4 groupes », or « 2 choisis sur 5 » when only some of them are in hand. */
function foldedText(all, many) {
  const taken = all.filter(({ key }) => many.has(key)).length;
  return taken && taken < all.length ? t('several.some', { n: taken, all: all.length }) : t('map.folded', { n: all.length - 1 });
}

export function labelLayer() {
  const layer = markLayer('labels', 625, 'mg-tag');
  const ruler = Object.assign(document.createElement('canvas').getContext('2d'), { font: FONT });
  document.fonts.load(FONT);                                 // or the first names would be measured with another one
  const spotOf = thing => {
    const { x, y } = map().latLngToContainerPoint(where(thing).at);
    return { x, y };
  };
  const beside = (thing, text) => ['right', 'left'].map(align => ({ ...spotOf(thing), text, align }));

  /** Outside the line that goes around what is in hand: the units in it stay free for the finger. */
  const besideLine = (shape, text, headingDeg) => {
    const [left, right] = [Math.min, Math.max].map(end => end(...shape.map(({ x }) => x)));
    const [top, bottom] = [Math.min, Math.max].map(end => end(...shape.map(({ y }) => y))), x = (left + right) / 2, y = (top + bottom) / 2;
    const [toRight, toBottom] = [Math.sin(headingDeg * Math.PI / 180), -Math.cos(headingDeg * Math.PI / 180)];
    const ahead = spot => (spot.x - x) * toRight + (spot.y - y) * toBottom;       // the handle that turns it is there
    return [{ x, y: top - LINE_PX, text, align: 'centre' }, { x, y: bottom + LINE_PX, text, align: 'centre' },
      { x: right - GAP_PX + LINE_PX, y, text, align: 'right' }, { x: left + GAP_PX - LINE_PX, y, text, align: 'left' }]
      .sort((a, b) => ahead(a) - ahead(b));
  };

  /** Above or below a thing, first on the side where the flights do not come from: their routes have names as well. */
  const aboveAndBelow = (thing, text, from) => {
    const { x, y } = spotOf(thing), away = from && spotOf(from).y < y ? 1 : -1;
    return [away, -away, 2 * away, -2 * away].map(way => ({ x, y: y + way * ABOVE_PX, text, align: 'centre' }));
  };

  const named = ({ leads, selected, nameOf, objective, contours, held }, main) => leads
    .filter(({ thing }) => thing === selected || thing === objective)
    .sort((a, b) => Number(b.thing === selected) - Number(a.thing === selected))
    .map(({ thing, under }) => {
      const text = cut(nameOf(thing)) + (under.length ? ` ${t('map.folded', { n: under.length })}` : '');
      const inHand = thing === selected, line = inHand && contours.at(-1);
      return { key: thing.key, side: thing.side, needed: inHand, spots: line ? besideLine(line.shape, text, held.group.headingDeg)
        : [...beside(thing.view, text), ...aboveAndBelow(thing.view, text, main?.view)],
      grip: inHand && held ? `${held.level === 'site' ? 'site' : 'whole'} ${held.group.id}` : thing.key };
    });
  const folded = ({ leads, selected, objective, many }) => leads
    .filter(({ thing, under }) => under.length && thing !== selected && thing !== objective)
    .map(({ thing, under }) => ({ key: thing.key, side: thing.side, needed: true, grip: thing.key,
      spots: [...beside(thing.view, foldedText([thing, ...under], many)),
        { ...spotOf(thing.view), text: `+${under.length}`, align: 'corner' }] }));
  const threats = ({ things, display, tables }) => {
    if (!display.threats) return [];
    const frame = sight(0);
    return things.filter(({ rangeM, view }) => rangeM && inside(frame, where(view)))
      .sort((a, b) => b.rangeM - a.rangeM).slice(0, MOST_THREATS)
      .map(({ key, side, view, rangeM }) => (
        { key: `range ${key}`, side, spots: aroundCircle(view, rangeM, textOf(view, rangeM, tables)) }));
  };
  // a point that is on a symbol says nothing more than the symbol: the base, the objective
  const onSymbol = (point, marks) => {
    const { x, y } = spotOf(point);
    return marks.some(mark => Math.hypot(mark.x - x, mark.y - y) < GAP_PX);
  };
  // every flight has a « WP1 »: only one of them says its points, the chosen one or else the main one
  const flightsOf = ({ things, selected, state }) => {
    const flights = things.filter(({ kind, view }) => kind === 'group' && isAircraft(view.category) && view.route.length > 1);
    const main = flights.find(thing => thing === selected) ?? flights.find(({ id }) => id === mainFlight(state)?.id);
    return { flights, main, ours: (flights.find(({ view }) => view.players) ?? main)?.side };
  };
  const pointsOf = ({ leads }, { key, view }) => {
    const marks = leads.map(({ thing }) => spotOf(thing.view));
    return view.route.slice(1).filter(point => point.name && !onSymbol(point, marks))
      .map((point, i) => ({ key: `${key} ${i}`, side: 'ink', spots: beside(point, cut(point.name)) }));
  };
  /**
   * The main flight, the other ones of players, then ours: the name of each, once, on its route. What is in hand has its name already.
   * `isShort`: only the numbers, for our side, since the enemy has the same ones.
   */
  const namesOnRoutes = ({ display, selected }, { flights, main, ours }, isShort) => {
    if (display.routes !== 'all') return [];
    const rank = thing => (thing === main ? 0 : thing.view.players ? 1 : thing.side === ours ? 2 : 3), ways = new Map();
    const wayOf = thing => {
      if (!ways.has(thing)) ways.set(thing, thing.view.route.map(spotOf));
      return ways.get(thing);
    };
    const all = flights.toSorted((a, b) => rank(a) - rank(b)).slice(0, MOST_FLIGHTS), alike = all.filter(({ side }) => side === ours);
    const numbers = isShort ? shortNames(alike.map(({ view }) => view.name)) : [];
    return all.filter(thing => thing !== selected).map(thing => {
      const others = all.filter(other => other !== thing).map(wayOf), number = numbers[alike.indexOf(thing)];
      const text = number || cut(thing.view.name), places = placesOnRoute(wayOf(thing), others, number ? ALONG_CLOSER : ALONG);
      return { key: `way ${thing.key}`, side: thing.view.players ? 'ink' : thing.side,
        spots: places.map(place => ({ ...place, text, align: 'centre' })) };
    });
  };

  const boxesOf = ({ leads, things, close }) => {
    const units = things.filter(({ key }) => close.has(key)).flatMap(({ view }) => view.units).slice(0, MOST_UNITS);
    return [...[...leads.map(({ thing }) => thing.view), ...units].map(spotOf).map(({ x, y }) => [x - 15, y - 15, x + 15, y + 15]),
      ...drawnNames()];
  };

  return {
    draw(scene) {
      const found = flightsOf(scene), taken = boxesOf(scene), [longest, ...others] = threats(scene);
      const names = [...named(scene, found.main), longest, ...folded(scene)].filter(Boolean);
      const points = found.main ? pointsOf(scene, found.main) : [];
      // the threat that reaches furthest matters more than who flies where, and that more than the other ones
      const place = ways => {
        const labels = [...names, ...ways, ...points, ...others];
        const placed = placeLabels(labels, taken, map().getSize(), text => ruler.measureText(text).width);
        return { known: new Map(labels.map(label => [label.key, label])), placed, n: ways.filter(({ key }) => placed.has(key)).length };
      };
      // when a small map has no room for all their names, their numbers may do
      const ways = namesOnRoutes(scene, found, false), whole = place(ways);
      const short = whole.n < ways.length ? place(namesOnRoutes(scene, found, true)) : whole;
      const { known, placed } = short.n > whole.n ? short : whole;
      layer.draw(new Map([...placed].map(([key, { x, y, text, align }]) => {
        const span = document.createElement('span');
        span.textContent = text;
        const { side, grip } = known.get(key);
        const at = map().containerPointToLatLng([x, y]), look = `mg-${align} mg-${side ?? 'ink'}`;
        return [key, { at, html: span.outerHTML, size: 0, grip, look }];
      })));
    },
  };
}

const textOf = ({ units }, rangeM, tables) => {
  const { type } = units.find(unit => tables.threatWeights.units[unit.type]?.rangeM === rangeM);
  return `${systemName(tables, type)} · ${distanceText(rangeM)}`;
};

/** Spots on the circle, from its top, a little further on each side in turn; under the symbol when the circle is out of sight. */
function aroundCircle(centre, radiusM, text) {
  const onCircle = Array.from({ length: 24 }, (_, i) => offset(centre, (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 15, radiusM));
  const spots = onCircle.map(point => map().latLngToContainerPoint(toLatLng(point)));
  const { x, y } = map().latLngToContainerPoint(where(centre).at);
  return [...spots, { x, y: y + ABOVE_PX }].map(spot => ({ x: spot.x, y: spot.y, text, align: 'centre' }));
}
