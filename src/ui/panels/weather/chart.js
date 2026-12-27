/**
 * The chart of the centres: they stand hundreds of kilometres off the map of DCS, so the big map cannot show them. North is up. A centre
 * moves with a finger, the mouse or the arrows of the keyboard.
 */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';

/** Half of the side of the chart, unless a centre is further. */
const SPAN_M = 1500000;
const STEP_M = 50000;
/** A finger that only touches moves a little. */
const TAP_PX = 4;
const ARROWS = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };
const SVG = 'http://www.w3.org/2000/svg';
const percent = share => `${(100 * share).toFixed(2)}%`;

/**
 * @param {{ centres: import('../../../core/weather.js').Centre[], names: string[], middle: { x: number, y: number }, bounds?: { minX:
 *   number, maxX: number, minY: number, maxY: number }, onMove: (i: number, point: { x: number, y: number }) => string }} options
 *   `middle`: what the chart is centred on; `bounds`: the map of DCS
 */
export function chartOf({ centres, names, middle, bounds, onMove }) {
  const far = Math.max(...centres.map(({ x, y }) => Math.max(Math.abs(x - middle.x), Math.abs(y - middle.y))));
  const span = Math.max(SPAN_M, far * 1.15);
  const place = ({ x, y }) => ({ left: percent((y - middle.y + span) / (2 * span)), top: percent((middle.x + span - x) / (2 * span)) });
  const chart = el('div', { class: 'mg-chart', role: 'group', 'aria-label': t('weather.chart') },
    groundOf({ centres, bounds, middle, span }));
  centres.forEach((centre, i) => chart.append(
    centreMark({ centre, i, name: names[i], chart, middle, span, place, move: point => onMove(i, point) })));
  chart.append(el('span', { class: 'mg-chart-north', 'aria-hidden': 'true' }, t('weather.chart.north')));
  return chart;
}

/** What does not move: the frame of the map of DCS, or its middle, and how far each centre reaches. */
function groundOf({ centres, bounds, middle, span }) {
  const svg = shape('svg', { viewBox: [middle.y - span, -middle.x - span, 2 * span, 2 * span].join(' '), 'aria-hidden': 'true' });
  svg.append(...centres.map(({ x, y, radiusM }) => shape('circle', { cx: y, cy: -x, r: radiusM })),
    bounds ? shape('rect', { x: bounds.minY, y: -bounds.maxX, width: bounds.maxY - bounds.minY, height: bounds.maxX - bounds.minX })
      : shape('rect', { x: middle.y - STEP_M / 2, y: -middle.x - STEP_M / 2, width: STEP_M, height: STEP_M }));
  return svg;
}

function shape(tag, attributes) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

function centreMark({ centre, i, name, chart, middle, span, place, move }) {
  const element = el('button', { type: 'button', class: 'mg-pressure', name: `centre.${i}`, 'data-kind': centre.kind, title: name,
    'aria-label': t('weather.centre.moves', { name }) },
  el('b', {}, t(`weather.centre.${centre.kind}.letter`)), el('small', {}, String(i + 1)));
  const show = point => Object.assign(element.style, place(point));
  let from = null, to = null;
  const pull = ({ clientX, clientY }) => {
    const right = clientX - from.clientX, down = clientY - from.clientY, perPixel = 2 * span / chart.clientWidth;
    if (!to && Math.hypot(right, down) < TAP_PX) return;
    to = { x: inside(centre.x - down * perPixel, middle.x), y: inside(centre.y + right * perPixel, middle.y) };
    show(to);
  };
  const inside = (value, mid) => Math.min(mid + span, Math.max(mid - span, value));
  element.addEventListener('pointerdown', event => {
    from = event;
    to = null;
    element.setPointerCapture(event.pointerId);
  });
  element.addEventListener('pointermove', event => element.hasPointerCapture(event.pointerId) && pull(event));
  element.addEventListener('pointercancel', () => {
    to = null;
    show(centre);
  });
  element.addEventListener('lostpointercapture', () => to && move(to) && show(centre));
  element.addEventListener('keydown', event => {
    const way = ARROWS[event.key];
    if (!way || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    move({ x: centre.x + way[0] * STEP_M, y: centre.y + way[1] * STEP_M });
  });
  show(centre);
  return element;
}
