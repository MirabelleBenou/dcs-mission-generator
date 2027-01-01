/** The power lines of the map, where the terrain knows them: a thin line, and from close a small square for each pylon that was seen. */
import { linesOf } from '../../core/power-lines.js';
import { display, leaflet, map, overlay, toLatLng } from '../rp.js';
import { PAPER } from './look.js';
import { inside, sight, where } from './where.js';

const INK = '#4a3b6b';
/** From further the whole map would be striped; from closer a pylon is more than a dot. */
const LEAST_ZOOM = 9, PYLONS_ZOOM = 13;
const AROUND_PX = 40, PYLON_PX = 7;

export function powerLineLayer() {
  const lib = leaflet(), layer = overlay('power-lines', 405), { pane } = layer.options;
  layer.getPane().style.pointerEvents = 'none';
  let drawn = null, sticks = null;
  const strokes = (lines) => lib.layerGroup(lines.all.flatMap((line) => {
    const way = line.map(toLatLng), look = { pane, interactive: false, lineJoin: 'round' };
    return [lib.polyline(way, { ...look, color: PAPER, weight: 4, opacity: 0.7 }),
      lib.polyline(way, { ...look, color: INK, weight: 1.6, className: 'mg-power-line' })];
  }), { pane });
  const pylon = (at) => lib.marker(at, { pane, interactive: false, keyboard: false,
    icon: lib.divIcon({ className: 'mg-pylon', iconSize: [PYLON_PX, PYLON_PX], html: '' }) });
  return {
    draw({ terrain }) {
      const lines = display().lines ? linesOf(terrain) : null, zoom = map().getZoom(), wanted = zoom >= LEAST_ZOOM ? lines : null;
      if (drawn?.lines !== wanted) {
        drawn?.group.remove();
        drawn = wanted && { lines: wanted, group: strokes(wanted).addTo(layer) };
      }
      sticks?.remove();
      sticks = null;
      if (!wanted || zoom < PYLONS_ZOOM) return;
      const frame = sight(AROUND_PX);
      const near = wanted.all.flat().filter((place) => place.heightM !== undefined).map(where).filter((place) => inside(frame, place));
      sticks = lib.layerGroup(near.map(({ at }) => pylon(at)), { pane }).addTo(layer);
    },
  };
}
