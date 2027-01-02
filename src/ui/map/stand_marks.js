/**
 * From close, with an aircraft in hand: a ring on each free stand that takes it, on the airfields of its side and of nobody, and under the
 * mouse the aircraft where the flight would stand. A finger hides what is under it: it only has the rings.
 */
import { standSpacingM, standsFor } from '../../core/stands.js';
import { loadTables } from '../../core/tables.js';
import { map, mode } from '../rp.js';
import { airfieldUnder, isClose, isFriendly, isUnderSymbol } from './aim.js';
import { tapped } from './hands.js';
import { unitLook } from './look.js';
import { markLayer } from './marks.js';
import { flightInHand, parksOn, rowInHand } from './tools/flight.js';
import { inside, pixelsPerMetre, pointUnder, sight, where } from './where.js';

const RING_PX = { least: 14, most: 36 };
const PART_OF_THE_GAP = 0.9;  // two rings side by side do not touch
// over these the mouse means something else than the ground
const NOT_GROUND = '.leaflet-control, .af-icon, .mg-tools, button, a, input';

/**
 * @typedef {{ state: Object, side: string, type: string, category: string, movingId?: number }} Subject  what is in hand: `state`, the
 *   one from which its free stands are read; `movingId`: the flight that leaves its own
 */

let dragged = null, paint = () => {};

/**
 * While a flight or an aircraft is dragged off its stand, the rings are for it; null once it is put down.
 * @param {Subject | null} subject
 */
export function showFree(subject) {
  dragged = subject;
  paint();
}

/** A ring on each free stand in sight that takes the subject, on the airfields and the stands that `takes` lets through. */
function ringsOf(terrain, { state, side, type, category, movingId }, takes) {
  const frame = sight(0), isSeen = stand => inside(frame, where(stand)), tables = loadTables();
  const fields = terrain.airfields.filter(field => field.stands.some(isSeen) && isClose(field) && isFriendly(state, field, side)
    && takes.field(field));
  return fields.flatMap(field => {
    const gapPx = standSpacingM(field) * pixelsPerMetre(field) * PART_OF_THE_GAP;
    const size = Math.round(Math.max(RING_PX.least, Math.min(gapPx, RING_PX.most)));
    const free = new Set(standsFor({ state, terrain, tables }, field.id, category, type, movingId)
      .filter(({ takenBy }) => takenBy === null).map(({ id }) => id));
    return field.stands.filter(stand => free.has(stand.id) && isSeen(stand) && takes.stand(stand))
      .map(stand => [`ring ${field.id} ${stand.id}`, { at: where(stand).at, size, html: '<span></span>' }]);
  });
}

/** A drag takes any of them. The tool puts nothing in the air from there, nor on a stand whose click a symbol takes. */
const ringsAllowed = (app, isDragged) => ({ field: field => isDragged || parksOn(app, field),
  stand: stand => isDragged || !isUnderSymbol(stand) });

/** Where a click would put the flight in hand: nothing over a mark that it would choose instead, nor under a symbol that takes it. */
function previewAt(app, scene, event) {
  const grip = tapped(event), point = pointUnder(event);
  if ((grip && !airfieldUnder(app.store, scene, grip)) || isUnderSymbol(point)) return null;
  return rowInHand(app, point);
}

export function standLayer(app) {
  const rings = markLayer('stands', 598, 'mg-mark mg-free-stand'), row = markLayer('stand-row', 599, 'mg-mark mg-next-stand');
  let scene = null;
  const clear = () => row.draw(new Map());
  const inHand = () => scene?.editing && scene.tool?.name === 'flight' && app.store;
  paint = () => {
    const flight = dragged ?? (inHand() && flightInHand(app));
    const subject = flight && { state: app.store.state, ...flight };
    const isShown = scene?.editing && subject && app.store.terrain;
    rings.draw(new Map(isShown ? ringsOf(app.store.terrain, subject, ringsAllowed(app, Boolean(dragged))) : []));
  };
  const follow = event => {
    const isOnGround = event.pointerType === 'mouse' && !event.buttons && mode() === 'edit' && !event.target.closest(NOT_GROUND);
    const found = isOnGround && inHand() && previewAt(app, scene, event);
    if (!found) return clear();
    const look = unitLook(flightInHand(app).side);
    return row.draw(new Map(found.stands.map(stand => [`next ${stand.id}`, { at: where(stand).at, ...look }])));
  };
  const container = map().getContainer();
  container.addEventListener('pointermove', follow);
  container.addEventListener('pointerleave', clear);
  return {
    draw(next) {
      scene = next;
      clear();                              // what was under the mouse may be taken now: the next move says it again
      paint();
    },
  };
}
