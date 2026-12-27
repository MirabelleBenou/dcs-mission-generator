/**
 * The names on the map (K8): the objective, what is chosen, the points of the flights, the threats, and how many groups are folded. The
 * name of a thing can be touched, like its symbol.
 */
import { map, toLatLng } from '../rp.js';
import { offset } from '../../core/geo.js';
import { t } from '../i18n.js';
import { systemName } from '../names.js';
import { distanceText } from '../units.js';
import { markLayer } from './marks.js';
import { inside, sight, where } from './where.js';

const LETTER_PX = 7.4, SIDES_PX = 14, HALF_HEIGHT_PX = 12;
const GAP_PX = 24, ABOVE_PX = 38;
const LINE_PX = 18;               // from the line around what is in hand to the middle of its label
const MOST_THREATS = 14, MOST_FLIGHTS = 6, MOST_UNITS = 300;
const LONGEST = 24;

const cut = text => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text);

/**
 * Finds a place for each label: the first of its spots that is free and in the frame. Pure: the tests run it in Node.
 * @typedef {{ x: number, y: number, text: string, align: 'right'|'left'|'centre'|'corner' }} Spot  'corner': on the symbol itself
 * @param {{ key: string, spots: Spot[], needed?: boolean }[]} labels  the most important first; `needed`: its last spot rather than none
 * @param {[number, number, number, number][]} taken  boxes that no label may cover: left, top, right, bottom
 * @param {{ x: number, y: number }} size  of the frame
 * @returns {Map<string, Spot>}
 */
export function placeLabels(labels, taken, size) {
  const boxes = [...taken], placed = new Map();
  const free = ([left, top, right, bottom]) => left > 4 && top > 4 && right < size.x - 4 && bottom < size.y - 4
    && !boxes.some(box => left < box[2] && box[0] < right && top < box[3] && box[1] < bottom);
  for (const { key, spots, needed } of labels) {
    const spot = spots.find(one => free(boxOf(one))) ?? (needed ? spots.at(-1) : null);
    if (!spot) continue;
    boxes.push(boxOf(spot));
    placed.set(key, spot);
  }
  return placed;
}

function boxOf({ x, y, text, align }) {
  const width = text.length * LETTER_PX + SIDES_PX;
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

  const named = ({ leads, selected, nameOf, objective, contours, held }) => leads
    .filter(({ thing }) => thing === selected || thing === objective)
    .sort((a, b) => Number(b.thing === selected) - Number(a.thing === selected))
    .map(({ thing, under }) => {
      const text = cut(nameOf(thing)) + (under.length ? ` ${t('map.folded', { n: under.length })}` : ''), { x, y } = spotOf(thing.view);
      const aboveAndBelow = [-1, 1, -2, 2].map(way => ({ x, y: y + way * ABOVE_PX, text, align: 'centre' }));
      const inHand = thing === selected, line = inHand && contours.at(-1);
      return { key: thing.key, side: thing.side, needed: inHand, spots: line ? besideLine(line.shape, text, held.group.headingDeg)
        : [...beside(thing.view, text), ...aboveAndBelow],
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
  const flightPoints = ({ things, leads }) => {
    const marks = leads.map(({ thing }) => spotOf(thing.view));
    return things.filter(({ view }) => view.players).slice(0, MOST_FLIGHTS)
      .flatMap(({ key, view }) => view.route.slice(1).filter(point => point.name && !onSymbol(point, marks))
        .map((point, i) => ({ key: `${key} ${i}`, side: 'ink', spots: beside(point, cut(point.name)) })));
  };

  return {
    draw(scene) {
      const labels = [...named(scene), ...threats(scene), ...folded(scene), ...flightPoints(scene)];
      const known = new Map(labels.map(label => [label.key, label]));
      const symbols = scene.leads.map(({ thing }) => thing.view), units = scene.things.filter(({ key }) => scene.close.has(key))
        .flatMap(({ view }) => view.units).slice(0, MOST_UNITS);
      const taken = [...symbols, ...units].map(spotOf).map(({ x, y }) => [x - 15, y - 15, x + 15, y + 15]);
      const placed = placeLabels(labels, taken, map().getSize());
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
