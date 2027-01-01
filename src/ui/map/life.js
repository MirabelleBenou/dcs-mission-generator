/**
 * The life of the bases on the map, under everything else: from afar one sign for each base, from close its aircraft and a dot for each
 * other thing.
 */
import { isLifeFlight, siteOfLife } from '../../core/life.js';
import { isAircraftStatic } from '../../core/fitness.js';
import { loadTables } from '../../core/tables.js';
import { t } from '../i18n.js';
import { typeName } from '../names.js';
import { countText, isFight, isLifeShown, lifeCount, lifeIn, onTheSpot, seatOf } from '../life.js';
import { map, showOnMap } from '../rp.js';
import { markLayer } from './marks.js';
import { inside, northDeg, sight, where } from './where.js';

/** Under it, a base is a few pixels; from the second on, its things come apart. */
const SIGN_ZOOM = 10, CLOSE_ZOOM = 15, DEEPEST_ZOOM = 17;
const GRIP = 'life ';
const INK = '#4b5563';
const CRAFT = `<svg width="18" height="18" viewBox="-13 -13 26 26"><path class="mg-turns"
  d="M0-11L2-3 10 4v3L2 4 1 9l3 2H-4l3-2-1-5-8 3V4l8-7z" fill="${INK}" stroke="#f6f0dd" stroke-width="1.4"/></svg>`;
const DOT = `<svg width="8" height="8" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3" fill="${INK}" stroke="#f6f0dd"/></svg>`;
const SIGN_PX = 30;

export const isLifeGrip = grip => grip.startsWith(GRIP);
/** Goes close enough for the things of a base to come apart. */
export const openLifeSign = (state, grip) => showOnMap(
  onTheSpot(lifeIn(state).filter(group => siteOfLife(group) === grip.slice(GRIP.length))), DEEPEST_ZOOM);

export function lifeLayer() {
  const layer = markLayer('life', 598, 'mg-mark mg-life-mark');
  return {
    draw({ state, selected, many, touch }) {
      const zoom = map().getZoom(), all = state.docs && isLifeShown() && zoom >= SIGN_ZOOM ? lifeIn(state) : [];
      layer.draw(new Map(zoom >= CLOSE_ZOOM ? pieces(all, { selected, many, touch }) : signs(all)));
    },
  };
}

function pieces(all, { selected, many, touch }) {
  const frame = sight(40), tables = loadTables();
  return all.filter(group => group.id !== selected?.id && !many.has(`group ${group.id}`) && inside(frame, where(group))).map(group => {
    const [unit] = group.units, flies = isAircraftStatic(unit.kind) || isLifeFlight(group);
    return [`group ${group.id}`, { at: where(group).at, html: flies ? CRAFT : DOT, size: flies ? (touch ? 40 : 26) : touch ? 22 : 14,
      turnDeg: flies ? Math.round(unit.headingDeg + northDeg(group)) : 0, grip: `group ${group.id}`, front: flies ? 1 : 0,
      title: typeName(tables, group.category, unit.type) }];
  });
}

/** Beside the flights of the base, not over them. */
function signs(all) {
  const frame = sight(0);
  return [...Map.groupBy(all, siteOfLife)].flatMap(([site, list]) => {
    const lead = seatOf(list), count = lifeCount(list), text = isFight(list) ? t('life.fight')
      : count.flights ? `${t('life.short')}, ${countText(count)}` : t('life.sign', { n: count.n });
    return inside(frame, where(lead)) ? [[site, { at: where(lead).at, html: `<span class="mg-life-sign">${text}</span>`, size: SIGN_PX,
      grip: GRIP + site, title: text }]] : [];
  });
}
