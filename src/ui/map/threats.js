/**
 * The reach of the weapons: circles in the colour of their side, on one canvas, which nothing can touch. A short reach is lightly
 * hatched; a long one is a line only, for it would lie over half of the map and hide it.
 */
import { leaflet, map, overlay } from '../rp.js';
import { SIDE_COLOURS } from './look.js';
import { pixelsPerMetre, scale, sight, touches, where } from './where.js';

const HATCH_PX = 14;
const FILLED_UP_TO_M = 60000;
const SMALLEST_PX = 8;
const FROM_INSIDE = 0.3;         // when the whole view is under the threat, the lines are everywhere: they must not hide the rest

export function threatLayer() {
  const lib = leaflet(), layer = overlay('threats', 410), { pane } = layer.options, circles = new Map();
  layer.getPane().style.pointerEvents = 'none';
  const renderer = lib.canvas({ pane, padding: 0.2 });
  const hatches = Object.fromEntries(Object.entries(SIDE_COLOURS).map(([side, colour]) => [side, hatch(colour)]));

  return {
    /** @param {{ things: import('./things.js').Thing[], display: { threats: boolean } }} scene */
    draw({ things, display }) {
      const wanted = new Map(display.threats ? inSight(things).map(thing => [thing.key, thing]) : []);
      for (const [key, { thing, circle }] of circles) {
        if (wanted.get(key) === thing) continue;
        layer.removeLayer(circle);
        circles.delete(key);
      }
      const bounds = map().getBounds();
      for (const [key, thing] of wanted) {
        const { side, rangeM, view } = thing, fillOpacity = edgeInSight(where(view).at, rangeM, bounds) ? 1 : FROM_INSIDE;
        const known = circles.get(key)?.circle;
        if (!known) {
          const circle = lib.circle(where(view).at, { renderer, radius: rangeM, interactive: false, color: SIDE_COLOURS[side], weight: 2,
            fill: rangeM <= FILLED_UP_TO_M, fillColor: hatches[side], fillOpacity });
          circles.set(key, { thing, circle: circle.addTo(layer) });
        } else if (known.options.fillOpacity !== fillOpacity) known.setStyle({ fillOpacity });
      }
    },
  };
}

function edgeInSight(centre, rangeM, bounds) {
  const corners = [bounds.getNorthWest(), bounds.getNorthEast(), bounds.getSouthWest(), bounds.getSouthEast()];
  return corners.some(corner => corner.distanceTo(centre) > rangeM);
}

function inSight(things) {
  const frame = sight(0), by = scale();
  return things.filter(({ rangeM, view }) => {
    if (!rangeM) return false;
    const { x, y } = where(view), radius = rangeM * pixelsPerMetre(view) / by;
    return radius * by > SMALLEST_PX && touches(frame, [{ x: x - radius, y: y - radius }, { x: x + radius, y: y + radius }]);
  });
}

/** Lines at 45 degrees, as a pattern of the canvas. */
function hatch(colour) {
  const tile = document.createElement('canvas'), side = Math.round(HATCH_PX * Math.SQRT2);
  tile.width = tile.height = side;
  const pen = tile.getContext('2d');
  Object.assign(pen, { strokeStyle: colour, lineWidth: 1.4, globalAlpha: 0.35 });
  for (const shift of [-side, 0, side]) {
    pen.moveTo(shift - 1, side + 1);
    pen.lineTo(shift + side + 1, -1);
  }
  pen.stroke();
  return pen.createPattern(tile, 'repeat');
}
