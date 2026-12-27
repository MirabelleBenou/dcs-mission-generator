/** What is drawn at its real size: the targets of the map, and the chosen trigger zone. */
import { offset } from '../../core/geo.js';
import { zones } from '../../core/views.js';
import { leaflet, overlay, toLatLng } from '../rp.js';
import { INK, PAPER } from './look.js';
import { aimPoints, outlineOf } from './scenery.js';
import { pixelsPerMetre } from './where.js';

const RUNWAY_PX = 24;
const AIM_PX = 60;
const OUTLINE_PX = 6;

export function outlineLayer() {
  const lib = leaflet(), layer = overlay('outlines', 415), { pane } = layer.options;
  layer.getPane().style.pointerEvents = 'none';
  const shape = { pane, interactive: false, color: INK, weight: 3 };

  const runway = (target, lengthPx) => {
    const [a, b] = [1, -1].map(way => toLatLng(offset(target, target.headingDeg ?? 0, way * target.lengthM / 2)));
    return [
      lib.polyline([a, b], { ...shape, color: PAPER, weight: 9 }),
      lib.polyline([a, b], { ...shape, weight: 4 }),
      ...(lengthPx > AIM_PX ? aimPoints(target) : []).map(point => lib.circleMarker(toLatLng(point),
        { ...shape, radius: 7, fillColor: PAPER, fillOpacity: 1 })),
    ];
  };
  const target = item => {
    const lengthPx = (item.lengthM ?? 0) * pixelsPerMetre(item);
    if (item.kind === 'runway') return lengthPx > RUNWAY_PX ? runway(item, lengthPx) : [];
    return lengthPx > OUTLINE_PX ? [lib.polygon(outlineOf(item).map(toLatLng), { ...shape, fillColor: INK, fillOpacity: 0.2 })] : [];
  };
  const zone = ({ x, y, radiusM, corners }) => {
    const look = { ...shape, dashArray: '10 7', fillColor: PAPER, fillOpacity: 0.16 };
    return corners ? lib.polygon(corners.map(toLatLng), look) : lib.circle(toLatLng({ x, y }), { ...look, radius: radiusM });
  };

  return {
    draw({ state, selection }) {
      const chosen = selection?.kind === 'zone' && zones(state).find(({ id }) => id === selection.id);
      layer.clearLayers();
      [...state.meta.targets.flatMap(target), ...(chosen ? [zone(chosen)] : [])].forEach(item => item.addTo(layer));
    },
  };
}
