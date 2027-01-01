/** An ensemble before it is put: the line around it, a dot for each of its units, a cross where one cannot stand, and what turns it. */
import { leaflet, map, overlay, toLatLng } from '../rp.js';
import { t } from '../i18n.js';
import { outlinesOf } from '../../export/drawn_kept.js';
import { offset } from '../../core/geo.js';
import { around } from './contour.js';
import { INK, PAPER, SIDE_COLOURS, headingLook } from './look.js';
import { markLayer } from './marks.js';
import { laidInHand } from './tools/ensemble.js';
import { northDeg } from './where.js';

const HEADING_PX = 74, BEYOND_PX = 40, FARTHEST_PX = 230, HAND_PX = 26;
const MOST_CROSSES = 80;
const LINE = [{ color: PAPER, weight: 6, opacity: .9 }, { color: INK, weight: 2.5, dashArray: '9 6' }];
const WRONG = '#b3261e';

/** @param {import('../app.js').App} app */
export function ghostLayer(app) {
  const lib = leaflet(), layer = overlay('ghost', 640), { pane } = layer.options;
  const marks = markLayer('ghost-marks', 655, 'mg-mark mg-handle');
  layer.getPane().style.pointerEvents = 'none';
  const renderer = lib.svg({ pane, padding: 0.3 }), still = { pane, renderer, interactive: false };
  let drawn = null, zoom = null;

  const draw = ({ laid, side }) => {
    const spots = laid.units.map(unit => map().latLngToContainerPoint(toLatLng(unit)));
    const shape = spots.length ? around(spots).map(({ x, y }) => map().containerPointToLatLng([x, y])) : [];
    if (shape.length) {
      const filled = line => ({ ...still, ...line, fill: line.color === INK, fillColor: PAPER, fillOpacity: .25 });
      LINE.forEach(line => lib.polygon(shape, filled(line)).addTo(layer));
      const hand = lib.polygon(shape, { ...still, weight: HAND_PX, opacity: 0, fill: false, className: 'mg-contour-hand' }).addTo(layer);
      hand.getElement().dataset.grip = 'ghost';
    }
    const thin = { ...still, color: INK, weight: 2, opacity: .8, dashArray: '4 5', fill: false };
    for (const { corners, pos, radiusM } of laid.zones) {
      const spotsOf = corners ?? Array.from({ length: 48 }, (_, i) => offset(pos, i * 7.5, radiusM));
      lib.polygon(spotsOf.map(toLatLng), thin).addTo(layer);
    }
    for (const { route, units: [first] } of laid.input.groups) {
      const way = route && [first.pos, ...route.map(({ pos }) => pos)];
      if (way) lib.polyline(way.map(toLatLng), { ...thin, color: SIDE_COLOURS[side] }).addTo(layer);
    }
    outlinesOf(app.store.state.theatre, laid.input.drawings ?? []).forEach(line => lib.polyline(line.map(toLatLng), thin).addTo(layer));
    for (const unit of laid.units) {
      const colour = SIDE_COLOURS[unit.side], hollow = { radius: 5, color: colour, fillColor: PAPER, weight: 2.5 };
      const look = unit.why ? { ...hollow, radius: 6, color: WRONG } : unit.fromM ? hollow
        : { radius: 4.5, color: PAPER, fillColor: colour, weight: 1 };
      lib.circleMarker(toLatLng(unit), { ...still, fillOpacity: 1, ...look }).addTo(layer);
    }
  };

  const marksOf = ({ spot, laid }) => {
    const { x, y } = map().latLngToContainerPoint(toLatLng(spot)), turnDeg = Math.round(spot.headingDeg + northDeg({ ...spot }));
    const angle = turnDeg * Math.PI / 180, [right, down] = [Math.sin(angle), -Math.cos(angle)];
    const edge = Math.max(0, ...laid.units.map(unit => {
      const at = map().latLngToContainerPoint(toLatLng(unit));
      return (at.x - x) * right + (at.y - y) * down;
    }));
    const far = Math.round(Math.min(Math.max(HEADING_PX, edge + BEYOND_PX), FARTHEST_PX));
    const line = `<i class="mg-stem mg-ink" style="height:${far}px"></i>`;
    const wrong = laid.units.filter(({ why }) => why).slice(0, MOST_CROSSES);
    return [
      ...wrong.map((unit, i) => [`wrong ${i}`, { at: toLatLng(unit), html: '<span class="mg-offer-no">×</span>', size: 24 }]),
      ['ghost', { at: toLatLng(spot), html: '<span class="mg-puck mg-puck-hollow">+</span>', size: 48, grip: 'ghost', focusable: true,
        title: t('ensemble.move') }],
      ['ghost-turn', { at: map().containerPointToLatLng([x + far * right, y + far * down]), html: line + headingLook('ink').html, size: 44,
        grip: 'ghost-turn', turnDeg, title: t('ensemble.turn', { n: spot.headingDeg }), focusable: true }],
    ];
  };

  return {
    draw({ editing }) {
      const shown = editing ? laidInHand(app) : null;
      // the line around it is as wide on the screen at every zoom
      if (shown !== drawn || (shown && zoom !== map().getZoom())) {
        layer.clearLayers();
        if (shown) draw(shown);
        [drawn, zoom] = [shown, map().getZoom()];
      }
      marks.draw(new Map(shown ? marksOf(shown) : []));
    },
  };
}
