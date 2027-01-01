/**
 * The ground profile of the Route Planner draws its own route. Here its functions are given ours to read, for as long as each of them runs:
 * the Route Planner goes on keeping, drawing and saving its own. It names nothing of the Route Planner: rp.js hands it what it needs, and
 * puts what comes back in its place.
 *
 * @typedef {{ key: string, name: string, rolls: boolean, points: { lat: number, lon: number, name: string, alt: number,
 *   altRef: 'MSL' | 'AGL' }[], wayOf: (from: Object, to: Object) => Object[] | undefined,
 *   groundTile: ((tile: { z: number, x: number, y: number }) => Float32Array) | null,
 *   lines: { leg: number, share: number }[], threats: { key: string, name: string, system: string, grid: Object }[] }} Profile  see
 *   profile_data.js; `groundTile`: our terrain, for
 *   when the relief of DCS does not answer
 */
import { LINE_M } from '../../core/power-lines.js';
import { language } from '../i18n.js';
import { heightAlong, readAlong, seenParts } from './profile_data.js';

const COARSE = { ours: true, minZoom: 5, maxNativeZoom: 9, bounds: [[-85, -180], [85, 180]], elev: '{z}/{x}/{y}' };
const COARSE_FOR_MS = 60000;                   // then the relief of DCS is asked for again
const PATIENCE_MS = 8000;                      // a server that does not answer is as good as none
const LONGEST_NAME = 26;
const NOTHING = { key: '', name: '', rolls: false, points: [], wayOf: () => undefined, groundTile: null, threats: [], lines: [] };

const ROWS = [0, -1, 1, -2, 2, -3, 3];

const areApart = (one, other) => one.x >= other.x + other.width || other.x >= one.x + one.width || one.y >= other.y + other.height
  || other.y >= one.y + one.height;

/** Does this line, from point to point, go through the box? */
const crosses = (points, { x, y, width, height }) => points.slice(1).some(([toX, toY], i) => {
  const [fromX, fromY] = points[i], left = Math.max(fromX, x), right = Math.min(toX, x + width);
  if (left > right) return false;
  const at = place => (toX > fromX ? fromY + (toY - fromY) * (place - fromX) / (toX - fromX) : toY);
  return Math.max(at(left), at(right)) >= y && Math.min(at(left), at(right)) <= y + height;
});

/**
 * The names of the threats whose zones lie one on the other, one above the other, clear of the safe heights and, if there is room, of the
 * line of the flight. One that finds no room at all is taken away: the bubble of the cursor names them all.
 * @param {Element} graph
 */
function spreadNames(graph) {
  const frame = graph.querySelector('#prof-clip rect');
  if (!frame) return;
  const top = Number(frame.getAttribute('y')), bottom = top + Number(frame.getAttribute('height'));
  const line = graph.querySelector('.prof-line').getAttribute('points').split(' ').map(point => point.split(',').map(Number));
  const placed = [...graph.querySelectorAll('.prof-sv')].map(text => text.getBBox());
  for (const name of graph.querySelectorAll('.prof-zname')) {
    const { x, y, width, height } = name.getBBox();
    const free = ROWS.map(row => ({ x, y: y + row * height, width, height }))
      .filter(one => one.y >= top && one.y + height <= bottom && placed.every(other => areApart(one, other)));
    const moved = free.find(one => !crosses(line, one)) ?? free[0];
    if (!moved) name.remove();
    else {
      placed.push(moved);
      name.setAttribute('y', Number(name.getAttribute('y')) + moved.y - y);
    }
  }
}

/** @param {Object} its  the functions and the state of the Route Planner, under the names used below */
export function lendRoute(its, now = () => performance.now()) {
  const { state, kept, threats: threatState, systems, texts } = its;
  let legend = { key: '', isShort: false };
  let shown = NOTHING, waiting = null, theirs = null, coarseUntil = -Infinity, drawn = '', words = '';

  // ---- lending

  const inPlace = () => {
    const { act, grids, state: status, spans } = threatState;
    return { points: state().points, threats: { act, grids, state: status, spans } };
  };
  const put = ({ points, threats }) => {
    state().points = points;
    Object.assign(threatState, threats);
  };
  const ours = ({ threats: { act, grids, state: status, spans } }) => ({ points: shown.points, threats: {
    act: [...act, ...shown.threats.map(({ key, name, system }) => ({ key, name, sys: systems[system] }))],
    grids: new Map([...grids, ...shown.threats.map(({ key, grid }) => [key, grid])]),
    state: shown.threats.length ? 'ok' : status, spans } });

  const lend = run => (...given) => {
    if (theirs) return run(...given);
    theirs = inPlace();
    put(ours(theirs));
    try {
      return run(...given);
    } finally {
      put(theirs);
      theirs = null;
    }
  };
  /** For what goes out of the profile, into the rest of the Route Planner. */
  const giveBack = run => (...given) => {
    if (!theirs) return run(...given);
    const [lent, own] = [inPlace(), theirs];
    put(own);
    theirs = null;
    try {
      return run(...given);
    } finally {
      theirs = own;
      put(lent);
    }
  };

  // ---- the picture

  const isReading = () => Boolean(kept.key) && kept.data?.key !== kept.key;
  /** Is our terrain read? Without a network at once, and for a while when the relief of DCS has not answered. */
  const isCoarse = () => Boolean(shown.groundTile) && (its.isOffline() || now() < coarseUntil);
  const itsTexts = Object.fromEntries(Object.entries(texts).map(([code, all]) => [code, { ...all }]));

  /** Whose route it is, where its ground comes from, and for a convoy neither safe height nor zones of fire. */
  function writeTexts() {
    const { name, rolls } = shown, { isShort } = legend, title = name.length > LONGEST_NAME ? `${name.slice(0, LONGEST_NAME)}…` : name;
    for (const [code, all] of Object.entries(texts)) {
      const own = itsTexts[code], mine = its.ourTexts[code];
      const source = isCoarse() && mine[isShort ? 'profile.coarse.short' : 'profile.coarse'];
      const line = parts => parts.filter(Boolean).join(' · ');
      const said = key => {
        const text = isShort ? mine[key.replace('prof.', 'profile.')] : own[key];
        return line([source, rolls ? text.split(' · ')[0] : text]);
      };
      Object.assign(all, { 'prof.title': line([own['prof.title'], title]), 'prof.legend': said('prof.legend'),
        'prof.legend.base': said('prof.legend.base') });
    }
    const written = JSON.stringify([name, rolls, isCoarse(), isShort]);
    if (written !== words) kept.rsig = '';                   // it draws again when what it compares has changed, and not for these
    words = written;
  }

  function draw(keepsCursor) {
    // while a point is dragged, the last picture stays until the ground of the new place is read: a blank would blink under the hand
    if (isReading() && drawn === shown.key && kept.el?.isConnected) return;
    drawn = shown.key;
    const key = JSON.stringify([kept.el?.clientWidth, shown.name, shown.rolls, isCoarse(), shown.threats.length > 0, language()]);
    if (key !== legend.key) legend = { key, isShort: false };
    writeTexts();
    if (shown.threats.length && !isReading() && kept.data?.flat) threatState.spans = seenNow();
    its.draw(keepsCursor);
    if (!kept.el) return;
    shortenLegend(keepsCursor);
    drawLine();
    drawPowerLines();
    spreadNames(kept.el);
    kept.el.classList.toggle('mg-prof-rolls', shown.rolls);
  }

  /** The way of the flight over the relief: the Route Planner draws a straight line from a point to the next. */
  function drawLine() {
    const line = kept.el.querySelector('.prof-line'), { view, data } = kept;
    if (!line || !data.flat || !shown.points.some(({ altRef }, i) => i && altRef === 'AGL' && shown.points[i - 1].altRef === 'AGL')) return;
    const { d, leg, N } = data.flat, heightAt = heightAlong(data, shown.points), places = [];
    for (let k = 0; k < N; k++) {
      const x = view.X(d[k]), turns = k === 0 || k === N - 1 || leg[k] !== leg[k + 1];
      if (turns || x - places.at(-1)[0] >= 1) places.push([x, view.Y(heightAt(k))]);
    }
    line.setAttribute('points', places.map(place => place.map(one => one.toFixed(2)).join()).join(' '));
  }

  /** A pylon where the route passes a power line, as high as the highest that was measured; another colour where the flight is too low. */
  function drawPowerLines() {
    kept.el.querySelectorAll('.mg-prof-wire').forEach(one => one.remove());
    const line = kept.el.querySelector('.prof-line'), { view, data } = kept;
    if (!line || !data?.flat) return;
    const { d, g, leg, N } = data.flat, heightAt = heightAlong(data, shown.points);
    for (const { leg: on, share } of shown.lines) {
      const { cum, m } = data.legs[on] ?? {}, far = cum + share * m;
      const k = Array.from({ length: N }, (_, i) => i).filter(i => leg[i] === on)
        .reduce((best, i) => (best < 0 || Math.abs(d[i] - far) < Math.abs(d[best] - far) ? i : best), -1);
      if (k < 0 || !Number.isFinite(g[k])) continue;
      const x = view.X(far), [foot, top] = [view.Y(g[k]), view.Y(g[k] + LINE_M.pylons[1])];
      const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path'), isLow = heightAt(k) - g[k] < LINE_M.crossM;
      shape.setAttribute('class', `mg-prof-wire${isLow ? ' mg-low' : ''}`);
      shape.setAttribute('d', `M${x.toFixed(2)} ${foot.toFixed(2)}V${top.toFixed(2)}m-4 0h8`);
      line.before(shape);
    }
  }

  /** A legend that is cut says the same in fewer words; the whole one is then what it says to the mouse. */
  function shortenLegend(keepsCursor) {
    const line = kept.el.querySelector('.prof-leg');
    if (legend.isShort) return;
    line.removeAttribute('title');
    if (line.scrollWidth <= line.clientWidth) return;
    line.title = line.textContent;
    legend.isShort = true;
    writeTexts();
    its.draw(keepsCursor);
  }

  /** Where the route is seen, in the form that it keeps for its own. */
  function seenNow() {
    const { points } = shown, { flat } = kept.data, ready = its.threatsReady();
    const isSeen = (k, altitudeM) => ready.some(threat => {
      const cell = its.threatAt(flat, k, threat.a, threat);
      return cell && altitudeM >= cell.lo && altitudeM <= cell.hi;
    });
    return { pk: JSON.stringify(points.map(({ lat, lon, alt, altRef }) => [lat, lon, alt, altRef])),
      list: seenParts(kept.data, points, isSeen) };
  }

  // ---- the ground

  const soon = async promise => {
    let timer = 0;
    const tooLate = new Promise((_, refuse) => { timer = setTimeout(refuse, PATIENCE_MS, { kind: 'net' }); });
    try {
      return await Promise.race([promise, tooLate]);
    } finally {
      clearTimeout(timer);
    }
  };
  const ourTile = async url => {
    const [z, x, y] = url.split('/').slice(-3).map(Number);
    return shown.groundTile({ z, x, y });
  };
  const goCoarse = () => { coarseUntil = now() + COARSE_FOR_MS; };

  async function describe(theatre) {
    if (isCoarse()) return COARSE;
    try {
      return await soon(its.describe(theatre));
    } catch (error) {
      if (!shown.groundTile) throw error;
      goCoarse();
      return COARSE;
    }
  }

  const readLeg = (from, to, theatre, meta) => {
    const way = shown.wayOf(from, to), read = (a, b) => its.readLeg(a, b, theatre, meta);
    return way ? readAlong(way, read) : read(from, to);
  };

  const showNext = () => {
    if (!waiting || isReading()) return;
    [shown, waiting] = [waiting, null];
    instead.sync();
  };

  const wasRead = lend(its.wasRead), setHeight = giveBack(its.setHeight);
  const instead = {
    sync: lend(its.sync),
    draw: lend(draw),
    read: lend(its.read),
    pointAt: lend(its.pointAt),
    wasRead() {
      wasRead();
      queueMicrotask(showNext);
    },
    failed(key) {
      if (!shown.groundTile || isCoarse()) return its.failed(key);
      goCoarse();
      return instead.read(++kept.seq, key);
    },
    setHeight(height) {
      setHeight(height);
      document.documentElement.style.setProperty('--mg-profile-height', `${height}px`);
    },
    describe,
    readLeg,
    corridor: async (...given) => (shown.rolls ? null : its.corridor(...given)),
    tile: (url, meta) => (meta.ours ? ourTile(url) : soon(its.tile(url, meta))),
    threatTile: (url, meta) => (meta.ours ? ourTile(url) : its.threatTile(url, meta)),
    /** Another group: the height of the graph goes back to what the Route Planner finds. */
    guard: () => { if (kept.rkey !== shown.key) Object.assign(kept, { rkey: shown.key, topM: null }); },
    /** What it adds to the sheet of its legs, which is that of its own route: nothing. */
    sheet: () => 'off',
  };

  return {
    instead,
    /** @param {Profile} route */
    show(route) {
      waiting = { ...NOTHING, ...route };
      showNext();
    },
    readAgain() {
      coarseUntil = -Infinity;
      kept.key = '';
      instead.sync();
    },
    async gridOf(theatre, system, { lat, lng }) {
      const meta = await describe(theatre), sys = systems[system];
      return its.buildGrid({ sys, it: { lat, lon: lng }, R: sys.fire_m }, theatre, meta);
    },
  };
}
