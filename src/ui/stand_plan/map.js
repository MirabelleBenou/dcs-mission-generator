/**
 * The stands of an airfield on its plan, or alone when there is no plan. One finger drags, two pinch, the wheel zooms; a tap chooses a
 * stand. With the keyboard, the arrows go from a stand to the next in the order of their names, Enter chooses, + and − zoom.
 */
import { distance } from '../../core/geo.js';
import { bounded, drawingMatrix, fitTo, panned, scaleBarM, toScreen, zoomed } from './view.js';

const SVG = 'http://www.w3.org/2000/svg';
const HIT_PX = 22, TAP_PX = 6, CROWDED_PX = 14, APART_PX = 40, NEAR_M = 330, WHEEL = 1.15, NAMES_K = 1.2, FAR_K = 0.5, CHAR_PX = 7.5;
const CLOSE_K = 2.6, SMALL_K = 1, FREE_SHOWN = 3;
const RADIUS = { own: 11, flight: 10, free: 7, static: 5, taken: 5, next: 5, small: 4 };
const ORDER = ['own', 'flight', 'free', 'taken', 'static', 'next', 'small'];
const STEP = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

function svg(tag, attributes = {}, ...children) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

/** The mark of a stand: a square for a shelter, a circle for the others. */
const mark = (sheltered, r, type) => (sheltered
  ? svg('rect', { class: type, x: -r, y: -r, width: 2 * r, height: 2 * r, rx: 2 })
  : svg('circle', { class: type, r }));

/** A stand as it is drawn, at 0, 0. */
export function standMark({ stand: { sheltered }, kind, n }) {
  const r = RADIUS[kind], parts = [mark(sheltered || kind === 'static', r, 'mg-mark')];
  if (kind === 'own') parts.unshift(mark(sheltered, r + 5, 'mg-halo'));
  if (n !== null) {
    const number = svg('text', { class: 'mg-num', 'text-anchor': 'middle', y: 4 });
    number.textContent = String(n);
    parts.push(number);
  }
  return parts;
}

/**
 * @param {{ label: string, onChoose: (seen: import('./model.js').Seen) => void, onLook: (seen: import('./model.js').Seen) => void,
 *   onView: (mode: string) => void, onCrowded: () => void, top?: string, nearM?: number, namesK?: number, opens?: string,
 *   quiet?: string[] }} options
 *   `top`: what is at the top of the picture; `nearM`: how far around its stand the view of an aircraft goes; `namesK`: the scale from
 *   which every name shows, and `quiet` the sorts of stands that wait until it is seen from close; `opens`: the view that it opens on
 */
export function standMap({ label, onChoose, onLook, onView, onCrowded, top = 'N', nearM = NEAR_M, namesK = NAMES_K, opens = 'own',
  quiet = [] }) {
  const paper = svg('rect', { class: 'mg-paper', width: '100%', height: '100%' });
  const chart = svg('g', { class: 'mg-chart' }), marks = svg('g'), over = svg('g', { class: 'mg-over' });
  const element = svg('svg', { class: 'mg-standmap', role: 'group', 'aria-label': label }, paper, chart, marks, over);
  let seen = [], nodes = [], view = null, mode = 'all', plan = null, held = null;

  // all that there is to show: the stands, and the outline of a plan that has one
  const stands = () => [...seen.map(({ stand }) => stand), ...(plan?.outline ?? [])];
  const own = () => seen.find(({ kind }) => kind === 'own');
  const at = stand => toScreen(view, stand);

  /** Fits everything, or what is around the stand of the aircraft. */
  function show(wanted) {
    if (!view || !seen.length) return;
    mode = wanted === 'own' && own() ? 'own' : 'all';
    const shown = mode === 'own' ? around(own().stand) : stands();
    view = bounded(fitTo(view, shown), stands());
    draw();
    onView(mode);
  }

  /** What is near the stand of the aircraft, and as far as it takes to show some free stands that fit it. */
  function around(mine) {
    const free = seen.filter(({ kind }) => kind === 'free').map(({ stand }) => stand)
      .sort((a, b) => distance(a, mine) - distance(b, mine)).slice(0, FREE_SHOWN);
    return [...new Set([...stands().filter(one => distance(one, mine) < nearM), ...free])];
  }

  /** The whole, unless it is so small there that nothing can be touched. */
  function openOn() {
    show(opens);
    if (mode === 'all' && view?.k < SMALL_K) show('own');
  }

  function move(next) {
    view = next;
    mode = 'free';
    draw();
    onView(mode);
  }

  const zoom = (ratio, point = { x: view.width / 2, y: view.height / 2 }) => move(zoomed(view, point, ratio, stands()));

  /** The names, where they find room: those of the flight first. */
  function names() {
    const boxes = nodes.map(({ seen: { stand, kind } }) => ({ ...at(stand), r: RADIUS[kind] }))
      .map(({ x, y, r }) => [x - r, y - r, x + r, y + r]);
    const clear = box => !boxes.some(one => box[0] < one[2] && box[2] > one[0] && box[1] < one[3] && box[3] > one[1]);
    for (const { seen: { stand, kind }, name } of [...nodes].sort((a, b) => ORDER.indexOf(a.seen.kind) - ORDER.indexOf(b.seen.kind))) {
      const { x, y } = at(stand), r = RADIUS[kind], wide = stand.name.length * CHAR_PX;
      const wanted = kind === 'own' || kind === 'flight' || view.k >= (quiet.includes(kind) ? CLOSE_K : namesK);
      const places = [[r + 3, 4], [-r - 3 - wide, 4], [-wide / 2, -r - 4], [-wide / 2, r + 13]];
      const found = wanted && places.find(([dx, dy]) => clear([x + dx, y + dy - 11, x + dx + wide, y + dy + 2]));
      name.style.display = found ? '' : 'none';
      if (!found) continue;
      const [dx, dy] = found;
      boxes.push([x + dx, y + dy - 11, x + dx + wide, y + dy + 2]);
      name.setAttribute('x', dx);
      name.setAttribute('y', dy);
    }
  }

  function furniture() {
    const metres = scaleBarM(view), px = metres * view.k, y = view.height - 14;
    const said = svg('text', { x: px + 20, y: y + 4 });
    said.textContent = `${metres} m`;
    const north = svg('text', { 'text-anchor': 'middle', y: 44 });
    north.textContent = top;
    const fromRight = Math.max(22, top.length * CHAR_PX / 2 + 6);
    over.replaceChildren(
      svg('g', { class: 'mg-north', transform: `translate(${view.width - fromRight},8)` },
        svg('path', { d: 'M0 28V2M-5 10L0 2L5 10' }), north),
      svg('g', { class: 'mg-scale' }, svg('path', { d: `M12 ${y - 5}V${y}H${12 + px}V${y - 5}` }), said));
  }

  function draw() {
    if (!view) return;
    element.setAttribute('viewBox', `0 0 ${view.width} ${view.height}`);
    element.toggleAttribute('data-far', view.k < FAR_K);
    if (plan) chart.setAttribute('transform', `matrix(${drawingMatrix(view, plan).map(v => +v.toFixed(6)).join(' ')})`);
    for (const { seen: { stand }, node } of nodes) {
      const { x, y } = at(stand);
      node.setAttribute('transform', `translate(${x.toFixed(2)},${y.toFixed(2)})`);
    }
    names();
    furniture();
  }

  /** The stand that the keyboard is on: the one that was, else that of the aircraft, else the first. */
  function reachable(id) {
    const reached = nodes.find(one => one.seen.stand.id === id) ?? nodes.find(one => one.seen.kind === 'own') ?? nodes[0];
    for (const { node } of nodes) node.setAttribute('tabindex', node === reached?.node ? '0' : '-1');
    held = reached?.seen.stand.id ?? null;
  }

  /** Brings a stand into the picture, without changing the zoom. */
  function reveal(stand) {
    const { x, y } = at(stand);
    if (x < HIT_PX || y < HIT_PX || x > view.width - HIT_PX || y > view.height - HIT_PX) {
      move(bounded(panned(view, view.width / 2 - x, view.height / 2 - y), stands()));
    }
  }

  function build(one, says) {
    const name = svg('text', { class: 'mg-name' });
    name.textContent = one.stand.name;
    const node = svg('g', { class: 'mg-stand', role: 'button', 'data-stand': one.stand.id, 'data-kind': one.kind, 'aria-label': says(one) },
      svg('circle', { class: 'mg-hit', r: HIT_PX }), ...standMark(one), name);
    node.addEventListener('focus', () => {
      reachable(one.stand.id);
      reveal(one.stand);
      onLook(one);
    });
    node.addEventListener('keydown', event => key(event, one));
    // a click that no pointer made: that of a screen reader
    node.addEventListener('click', event => event.detail === 0 && onChoose(one));
    return { seen: one, node, name };
  }

  function key(event, one) {
    const index = seen.indexOf(one), last = seen.length - 1;
    const step = STEP[event.key] && (index + STEP[event.key] + seen.length) % seen.length;
    const next = { Home: 0, End: last }[event.key] ?? step;
    if (next !== undefined) nodes.find(({ seen: other }) => other === seen[next]).node.focus({ preventScroll: true });
    else if (event.key === 'Enter' || event.key === ' ') onChoose(one);
    else return;
    event.preventDefault();
  }

  element.addEventListener('keydown', event => {
    const ratio = { '+': 1.4, '-': 1 / 1.4 }[event.key];
    if (ratio) zoom(ratio);
  });

  gestures(element, {
    drag: (dx, dy) => move(bounded(panned(view, dx, dy), stands())),
    pinch: (point, ratio) => zoom(ratio, point),
    wheel: (point, deltaY) => zoom(deltaY < 0 ? WHEEL : 1 / WHEEL, point),
    tap(point, isTouch) {
      const near = seen.map(one => ({ one, ...at(one.stand) }))
        .map(one => ({ ...one, d: Math.hypot(one.x - point.x, one.y - point.y) })).sort((a, b) => a.d - b.d);
      const [first, second] = near;
      if (!first || first.d > HIT_PX) return;
      // two stands under one finger: closer first, so that the wrong one is not taken
      const gap = second ? Math.hypot(first.x - second.x, first.y - second.y) : Infinity;
      if (isTouch && gap < CROWDED_PX && second.d <= HIT_PX) {
        const before = view.k;
        zoom(APART_PX / Math.max(gap, 1), first);
        if (view.k > before * 1.05) return onCrowded();
      }
      reachable(first.one.stand.id);
      onChoose(first.one);
    },
  });

  new ResizeObserver(() => {
    const width = element.clientWidth, height = element.clientHeight;
    if (!width || !height || (view?.width === width && view.height === height)) return;
    const first = !view;
    view = { k: 1, east: 0, south: 0, ...view, width, height };
    if (first) openOn();
    else if (mode === 'free') draw();
    else show(mode);
  }).observe(element);

  return {
    element,
    show,
    zoom: ratio => view && zoom(ratio),
    /** @param {import('./model.js').Seen[]} next  @param {(seen: Object) => string} says  the name of a stand, as it is read */
    update(next, says) {
      const hadFocus = marks.contains(document.activeElement);
      seen = next;
      nodes = seen.map(one => build(one, says));
      // the last drawn is above: the stand of the aircraft
      marks.replaceChildren(...[...nodes].sort((a, b) => ORDER.indexOf(b.seen.kind) - ORDER.indexOf(a.seen.kind)).map(({ node }) => node));
      reachable(held);
      draw();
      if (hadFocus) nodes.find(one => one.seen.stand.id === held)?.node.focus({ preventScroll: true });
    },
    setPlan(next) {
      plan = next;
      chart.replaceChildren(next.drawing);
      draw();
    },
    /** To call when the aircraft changes: the picture goes to its stand. */
    showOwn: () => show(opens === 'own' && own() ? 'own' : 'all'),
  };
}

/** What the pointers do on the picture, in its own pixels. */
function gestures(element, { drag, pinch, wheel, tap }) {
  const down = new Map();
  let start = null;
  const place = ({ clientX, clientY }) => {
    const box = element.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  };
  const two = () => {
    const [a, b] = [...down.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  element.addEventListener('wheel', event => {
    event.preventDefault();
    wheel(place(event), event.deltaY);
  }, { passive: false });
  element.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    element.setPointerCapture(event.pointerId);
    down.set(event.pointerId, place(event));
    start = down.size === 1 ? { ...place(event), moved: false } : { moved: true };
  });
  element.addEventListener('pointermove', event => {
    const before = down.get(event.pointerId);
    if (!before) return;
    const point = place(event), was = down.size === 2 ? two() : null;
    if (!start.moved && Math.hypot(point.x - start.x, point.y - start.y) <= TAP_PX) return;
    start.moved = true;
    down.set(event.pointerId, point);
    if (down.size === 1) drag(point.x - before.x, point.y - before.y);
    if (!was) return;
    const now = two();
    drag(now.x - was.x, now.y - was.y);
    if (was.d > 0 && now.d > 0) pinch(now, now.d / was.d);
  });
  const up = event => {
    if (!down.has(event.pointerId)) return;
    const isTap = event.type === 'pointerup' && down.size === 1 && !start.moved;
    down.delete(event.pointerId);
    if (isTap) tap(place(event), event.pointerType === 'touch');
  };
  element.addEventListener('pointerup', up);
  element.addEventListener('pointercancel', up);
}
