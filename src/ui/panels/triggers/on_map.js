/** A sentence on the map: the zone that it watches, and the groups that it names. */
import { offset } from '../../../core/geo.js';
import { groupById, zones } from '../../../core/views.js';
import { map, showOnMap, toLatLng } from '../../rp.js';

const HEADINGS = [0, 90, 180, 270];
const NEAREST_ZOOM = 13;
const isWide = () => matchMedia('(min-width: 1024px)').matches;

/** Its zone is drawn as long as it is the thing in hand; a sentence without one puts nothing in hand. */
export function showZone({ session }, sentence) {
  const chosen = session.selection.get(), zoneId = sentence?.zoneId;
  if (zoneId) session.selection.set({ kind: 'zone', id: zoneId });
  else if (chosen?.kind === 'zone') session.selection.set(null);
}

/** The edges of the zone, and where the groups and the places are. */
function pointsOf({ store: { state } }, { zoneId, values }) {
  const zone = zones(state).find(({ id }) => id === zoneId), { targets } = state.meta;
  const thing = ({ kind, id }) => (kind === 'group' ? groupById(state, id) : kind === 'target' ? targets.find(one => one.id === id) : null);
  const named = Object.entries(values).flatMap(([field, value]) => (field.endsWith('Id') ? groupById(state, value)
    : Array.isArray(value) ? value.map(id => groupById(state, id)) : value?.kind ? thing(value) : null));
  return [...(zone ? HEADINGS.map(deg => offset(zone, deg, zone.radiusM)) : []), ...named.filter(Boolean)].map(({ x, y }) => ({ x, y }));
}

/** Beside the panel, the map goes to the sentence that opens; what is seen already does not move it. */
export function frameSentence(app, sentence) {
  if (!isWide()) return;
  const points = pointsOf(app, sentence), seen = map().getBounds();
  if (!points.every(point => seen.contains(toLatLng(point)))) showOnMap(points, NEAREST_ZOOM);
}

/** The map comes to the front on a phone, and goes there. */
export function showSentence(app, sentence) {
  showZone(app, sentence);
  showPlaces(app, pointsOf(app, sentence));
}

/** The same for some places. @param {{ x: number, y: number }[]} points */
export function showPlaces(app, points) {
  if (!isWide()) app.show('map');
  if (points.length) showOnMap(points, NEAREST_ZOOM);
}
