/** A group seen from above, to scale, its front to the top: what each unit covers, and a ring to find the small ones. */
import { loadTables } from '../../../core/tables.js';
import { t } from '../../i18n.js';
import { SIDE_COLOURS } from '../../map/look.js';
import { typeName } from '../../names.js';
import { heightField } from '../../units.js';
import { footprintOf } from './footprint.js';

const AROUND_M = 20, SMALLEST_M = 30;          // empty ground around the group; half the height of the smallest plan
const OUTER_MARK = 0.1;                        // the share of half a plan that the marks of the list take
const WIDE = 1.15;                             // its width, for a height of 1
const STEPS = [5, 10, 25, 50, 100, 200, 500, 1000, 2000, 5000];       // round lengths, in the unit of the Display menu
const SVG = 'http://www.w3.org/2000/svg';

/**
 * @typedef {{ type: string, category: 'vehicle'|'static', x: number, y: number, headingDeg: number }} PlanUnit  x ahead, y to the right
 */

/**
 * @param {PlanUnit[]} units
 * @param {{ side: 'blue'|'red', small?: boolean, chosen?: number, ensemble?: import('../../../core/ensembles.js').Ensemble }} options
 *   `small`: a picture for a list, without words; `ensemble`: its zones and the routes of its groups are drawn under the units
 * @returns {SVGElement}  a unit is a `g` with `data-unit`, its place in the list
 */
export function planOf(units, { side, small = false, chosen = -1, ensemble }) {
  const tables = loadTables(), frame = frameOf(units, tables), { left, top, half } = frame, mark = half / (small ? 11 : 20);
  const look = small ? { class: 'mg-plan-small', 'aria-hidden': 'true' }
    : { class: 'mg-plan', role: 'img', 'aria-label': t('templates.above') };
  const plan = shape('svg', { viewBox: [left, top, 2 * WIDE * half, 2 * half].map(round).join(' '), ...look });
  const step = stepOf(half);
  if (!small) plan.append(gridOf(frame, step.metres), ...(ensemble ? aroundOf(ensemble, half / 120) : []));
  plan.append(...units.map((unit, i) => markOf(unit, i, { tables, mark, colour: SIDE_COLOURS[unit.side ?? side],
    chosen: i === chosen })));
  if (!small) plan.append(...namesOf(units, { ...frame, mark, tables }), ...rulerOf(frame, step, mark));
  return plan;
}

const round = value => Math.round(value * 10) / 10;

/** Where a mark goes. For who moves one by hand. */
export const placeOf = ({ x, y, headingDeg }) => `translate(${round(y)} ${round(-x)}) rotate(${round(headingDeg)})`;

function frameOf(units, tables) {
  const reach = ({ type, category }) => footprintOf(tables, category, type).radiusM;
  const edges = units.map(unit => [unit.y - reach(unit), unit.y + reach(unit), -unit.x - reach(unit), -unit.x + reach(unit)]);
  const [west, east, north, south] = units.length ? [0, 1, 2, 3].map(i => Math[i % 2 ? 'max' : 'min'](...edges.map(edge => edge[i])))
    : [0, 0, 0, 0];
  // the ring and the front of an outer mark stand beyond what it covers, by a share of the plan
  const half = Math.max(SMALLEST_M, (south - north) / 2 + AROUND_M, ((east - west) / 2 + AROUND_M) / WIDE) / (1 - OUTER_MARK);
  return { left: (west + east) / 2 - WIDE * half, top: (north + south) / 2 - half, half };
}

function markOf({ type, category, ...place }, i, { tables, mark, colour, chosen }) {
  const { points, radiusM } = footprintOf(tables, category, type), ring = Math.max(mark, radiusM * 1.15);
  const unit = shape('g', { 'data-unit': i, class: chosen ? 'mg-plan-unit mg-on' : 'mg-plan-unit', transform: placeOf(place) });
  unit.append(shape('circle', { r: round(ring), fill: colour, 'stroke-width': round(mark / 7) }),
    shape('path', { class: 'mg-plan-front', d: `M0 ${round(-ring)}V${round(-ring * 1.45)}`, stroke: colour,
      'stroke-width': round(mark / 4) }),
    shape('path', { class: 'mg-plan-body', d: `M${points.map(point => point.map(round).join(' ')).join('L')}z`, fill: colour }));
  return unit;
}

/** The zones and the routes of an ensemble: what goes out of the plan is cut. */
function aroundOf({ zones, groups }, width) {
  const line = spots => spots.map(({ ahead, right }) => `${round(right)} ${round(-ahead)}`).join('L');
  const look = { class: 'mg-plan-around', 'stroke-width': round(width), 'stroke-dasharray': round(width * 4) };
  return [...zones.map(({ corners, radiusM, ahead, right }) => (corners ? shape('path', { ...look, d: `M${line(corners)}z` })
    : shape('circle', { ...look, cx: round(right), cy: round(-ahead), r: radiusM }))),
  ...groups.filter(({ route }) => route).map(({ units: [first], route }) => shape('path', { ...look, d: `M${line([first, ...route])}` }))];
}

// ---- the ground: a line at each round length, one of them measured

function stepOf(half) {
  const { unit, kept } = heightField(), number = STEPS.find(one => kept(one) > half / 5) ?? STEPS.at(-1);
  return { metres: kept(number), text: `${number} ${unit}` };
}

/** Wider than the plan: a wide window shows what is beside it. */
function gridOf({ left, top, half }, metres) {
  const lines = [], first = from => Math.ceil(from / metres) * metres, [from, to] = [left - half, left + (2 * WIDE + 1) * half];
  for (let x = first(from); x < to; x += metres) lines.push(`M${round(x)} ${round(top)}v${round(2 * half)}`);
  for (let y = first(top); y < top + 2 * half; y += metres) lines.push(`M${round(from)} ${round(y)}h${round(to - from)}`);
  return shape('path', { class: 'mg-plan-grid', d: lines.join(''), 'stroke-width': round(half / 300) });
}

function rulerOf({ left, top, half }, { metres, text }, mark) {
  const x = left + mark, y = top + 2 * half - mark, letter = half / 13;
  const line = `M${round(x)} ${round(y - mark / 2)}v${round(mark / 2)}h${round(metres)}v${round(-mark / 2)}`;
  return [shape('path', { class: 'mg-scale', d: line, 'stroke-width': round(mark / 6) }),
    shape('text', { x: round(x + metres + mark), y: round(y), 'font-size': round(letter) }, text)];
}

// ---- the names

/** A type is named once, where there is room; the line under the plan says them all. */
function namesOf(units, { left, top, half, mark, tables }) {
  const letter = half / 13, names = [], inside = box => box.left > left && box.right < left + 2 * WIDE * half
    && box.top > top && box.bottom < top + 2 * half;
  const taken = units.map(({ x, y }) => ({ left: y - mark, right: y + mark, top: -x - mark, bottom: -x + mark }));
  for (const type of new Set(units.map(unit => unit.type))) {
    const some = units.filter(unit => unit.type === type), text = sortName(tables, some);
    const width = text.length * letter * 0.52;
    const box = some.flatMap(({ x, y, category }) => {
      const away = Math.max(mark, footprintOf(tables, category, type).radiusM * 1.15) + mark * 0.4;
      // beside the unit, or else under or over it, for a name that is long
      return [away, away + letter * 1.3].flatMap(far => [[y + far, -x], [y - far - width, -x],
        [y - width / 2, -x + far + letter * 0.6], [y - width / 2, -x - far - letter * 0.6]])
        .map(([start, middle]) => ({ left: start, right: start + width, top: middle - letter * 0.6, bottom: middle + letter * 0.6 }));
    }).find(one => inside(one) && !taken.some(other => overlap(one, other)));
    if (!box) continue;
    taken.push(box);
    names.push(shape('text', { x: round(box.left), y: round(box.bottom - letter * 0.25), 'font-size': round(letter) }, text));
  }
  return names;
}

/** What a sort is called where it is named once for all of its units: « 2 × » says how many they are. */
export function sortName(tables, some) {
  const name = typeName(tables, some[0].category, some[0].type);
  return some.length > 1 ? `${some.length} × ${name}` : name;
}

const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function shape(tag, attributes, text) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (text) element.append(text);
  return element;
}
