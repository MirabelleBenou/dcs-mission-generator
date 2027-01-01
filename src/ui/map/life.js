/**
 * The life of the bases on the map, under everything else: from afar one sign for each base, from close its aircraft and a dot for each
 * other thing.
 */
import { siteOfLife } from '../../core/life.js';
import { isAircraftStatic } from '../../core/fitness.js';
import { loadTables } from '../../core/tables.js';
import { t } from '../i18n.js';
import { typeName } from '../names.js';
import { isLifeShown, lifeIn } from '../life.js';
import { map, showOnMap } from '../rp.js';
import { markLayer } from './marks.js';
import { inside, northDeg, scale, sight, where } from './where.js';

/** Under it, a base is a few pixels; from the second on, its things come apart. */
const SIGN_ZOOM = 10, CLOSE_ZOOM = 15, DEEPEST_ZOOM = 17;
const GRIP = 'life ';
const INK = '#4b5563';
const CRAFT = `<svg width="18" height="18" viewBox="-13 -13 26 26"><path class="mg-turns"
  d="M0-11L2-3 10 4v3L2 4 1 9l3 2H-4l3-2-1-5-8 3V4l8-7z" fill="${INK}" stroke="#f6f0dd" stroke-width="1.4"/></svg>`;
const DOT = `<svg width="8" height="8" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3" fill="${INK}" stroke="#f6f0dd"/></svg>`;
/** Half the side of what a finger, or a mouse, can touch: of a sign in height, and of a symbol. */
const HALF = { finger: 22, mouse: 15 }, SYMBOL_HALF = { finger: 22, mouse: 17 };
const LETTER_PX = 7, SIDES_PX = 16, RINGS = 4;

export const isLifeGrip = grip => grip.startsWith(GRIP);
/** Goes close enough for the things of a base to come apart. */
export const openLifeSign = (state, grip) => showOnMap(lifeIn(state).filter(group => siteOfLife(group) === grip.slice(GRIP.length)),
  DEEPEST_ZOOM);

export function lifeLayer() {
  const layer = markLayer('life', 598, 'mg-mark mg-life-mark');
  return {
    draw(scene) {
      scene.signs = [];
      const zoom = map().getZoom(), all = scene.state.docs && isLifeShown() && zoom >= SIGN_ZOOM ? lifeIn(scene.state) : [];
      layer.draw(new Map(zoom >= CLOSE_ZOOM ? pieces(all, scene) : signs(all, scene)));
    },
  };
}

function pieces(all, { selected, many, touch }) {
  const frame = sight(40), tables = loadTables();
  return all.filter(group => group.id !== selected?.id && !many.has(`group ${group.id}`) && inside(frame, where(group))).map(group => {
    const [unit] = group.units, flies = isAircraftStatic(unit.kind);
    return [`group ${group.id}`, { at: where(group).at, html: flies ? CRAFT : DOT, size: flies ? (touch ? 40 : 26) : touch ? 22 : 14,
      turnDeg: flies ? Math.round(unit.headingDeg + northDeg(group)) : 0, grip: `group ${group.id}`, front: flies ? 1 : 0,
      title: typeName(tables, 'static', unit.type) }];
  });
}

/**
 * One sign for each base, moved off the symbols so that neither hides the other. The names, which are placed afterwards, keep off it:
 * the scene is told what the signs cover, in pixels of the window of the map.
 */
function signs(all, scene) {
  const frame = sight(0), by = scale(), taken = symbolsOf(scene), finger = scene.touch ? 'finger' : 'mouse', halfHeight = HALF[finger];
  return [...Map.groupBy(all, siteOfLife)].flatMap(([site, list]) => {
    const base = where(list[0]), text = t('life.sign', { n: list.length });
    if (!inside(frame, base)) return [];
    const halfWidth = Math.max(halfHeight, (text.length * LETTER_PX + SIDES_PX) / 2);
    const spot = clearSpot({ x: base.x * by, y: base.y * by }, { halfWidth, halfHeight }, taken);
    taken.push({ ...spot, halfWidth, halfHeight });
    const at = map().unproject([spot.x, spot.y], map().getZoom()), seen = map().latLngToContainerPoint(at);
    scene.signs.push([seen.x - halfWidth, seen.y - halfHeight, seen.x + halfWidth, seen.y + halfHeight]);
    return [[site, { at, html: `<span class="mg-life-sign">${text}</span>`,
      size: 2 * halfHeight, grip: GRIP + site, title: text }]];
  });
}

/** The symbols in sight, and the units that show one by one, as boxes in pixels of the current zoom. */
function symbolsOf({ leads, things, close, touch }) {
  const by = scale(), half = SYMBOL_HALF[touch ? 'finger' : 'mouse'];
  const units = things.filter(({ key }) => close.has(key)).flatMap(({ view }) => view.units)
    .map(unit => ({ x: where(unit).x * by, y: where(unit).y * by }));
  return [...leads, ...units].map(({ x, y }) => ({ x, y, halfWidth: half, halfHeight: half }));
}

/** Below the base first, then above, then beside it, a step further each time. With no room anywhere, below. */
function clearSpot({ x, y }, { halfWidth, halfHeight }, taken) {
  const isFree = spot => taken.every(box => Math.abs(box.x - spot.x) >= box.halfWidth + halfWidth
    || Math.abs(box.y - spot.y) >= box.halfHeight + halfHeight);
  const down = 2 * halfHeight, across = halfWidth + halfHeight;
  const ways = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  const spots = Array.from({ length: RINGS }, (_, ring) => ways.map(([right, below]) => (
    { x: x + right * across * (ring + 1), y: y + below * down * (ring + 1) }))).flat();
  return spots.find(isFree) ?? spots[0];
}
