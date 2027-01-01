/** The circle that gathers what an ensemble is made of: it slides by its middle, and widens by its edge. */
import { distance, offset } from '../../core/geo.js';
import { circleOf, clampRadius, gathered, inHandText, setCircle } from '../ensembles.js';
import { t } from '../i18n.js';
import { leaflet, overlay, toLatLng } from '../rp.js';
import { distanceText } from '../units.js';
import { INK, PAPER } from './look.js';
import { markLayer } from './marks.js';

const SIDES = 72, EAST = 90;
const LINES = [{ color: PAPER, weight: 6, opacity: .85 }, { color: INK, weight: 2, dashArray: '8 6' }];

export function circleLayer() {
  const marks = markLayer('circle-marks', 648, 'mg-mark mg-handle'), lines = overlay('circle', 603), { pane } = lines.options;
  lines.getPane().style.pointerEvents = 'none';
  let drawn = null;
  return {
    draw({ editing, tool }) {
      const circle = editing && tool.name === 'choose' && tool.options.several ? tool.options.circle ?? null : null;
      if (circle !== drawn) {
        lines.clearLayers();
        const around = circle && Array.from({ length: SIDES }, (_, i) => toLatLng(offset(circle, i * 360 / SIDES, circle.radiusM)));
        if (circle) LINES.forEach(line => leaflet().polygon(around, { pane, interactive: false, fill: false, ...line }).addTo(lines));
        drawn = circle;
      }
      if (!circle) return marks.draw(new Map());
      const size = distanceText(circle.radiusM);
      return marks.draw(new Map([
        ['circle', { at: toLatLng(circle), html: '<span class="mg-puck mg-puck-hollow">+</span>', size: 48, grip: 'circle', focusable: true,
          title: t('ensemble.circle.move') }],
        ['circle-edge', { at: toLatLng(offset(circle, EAST, circle.radiusM)), html: `<span class="mg-puck mg-puck-edge">${size}</span>`,
          size: 48, grip: 'circle-edge', focusable: true, title: t('ensemble.circle.widen', { distance: size }) }],
      ]));
    },
  };
}

const sameSize = ({ x, y }, point) => clampRadius(distance({ x, y }, point));

/** What a hand does to it: what it holds is said while it moves, and taken in hand when it is let go. */
export function holdCircle(session, grip, from, hint) {
  const first = circleOf(session), show = circle => session.tool.set('choose', { circle });
  const moved = point => (grip === 'circle-edge' ? { ...first, radiusM: sameSize(first, point) }
    : { ...first, x: Math.round(first.x + point.x - from.x), y: Math.round(first.y + point.y - from.y) });
  let now = first;
  return {
    move(point, spot) {
      now = moved(point);
      show(now);
      hint(spot, t('several.count', { n: gathered(session.store, now).groupIds.length }));
    },
    end() {
      hint(null);
      setCircle(session, now);
    },
    cancel() {
      hint(null);
      show(first);
    },
  };
}

/** The same with the arrows: ten pixels each. @param {(point: Object, right: number, down: number) => Object} movedBy */
export function nudgeCircle(session, grip, movedBy) {
  const first = circleOf(session), edge = offset(first, EAST, first.radiusM);
  let now = first;
  return {
    shift({ right, down }) {
      const to = movedBy(grip === 'circle-edge' ? edge : first, right, down);
      now = grip === 'circle-edge' ? { ...first, radiusM: sameSize(first, to) } : { ...first, x: Math.round(to.x), y: Math.round(to.y) };
      session.tool.set('choose', { circle: now });
    },
    end: () => setCircle(session, now),
  };
}

export const circleText = session => inHandText(session);
