/**
 * From close, a finger on the map means a stand, not only its airfield: which one, and where a flight would stand from there. Close is when
 * two stands side by side are far enough on the screen to be told apart; from further, nothing of this applies.
 */
import { distance } from '../../core/geo.js';
import { isAircraft } from '../../core/kinds.js';
import { chooseStands, standSpacingM } from '../../core/stands.js';
import { loadTables } from '../../core/tables.js';
import { airbaseSides, groupOfUnit } from '../../core/views.js';
import { map, toLatLng } from '../rp.js';
import { pixelsPerMetre } from './where.js';

const CLOSE_PX = 16;          // between two stands side by side
const ACROSS_M = 8000;        // no stand is further from the place of its airfield

/** Is the view close enough to this airfield to tell its stands apart? */
export const isClose = field => standSpacingM(field) * pixelsPerMetre(field) >= CLOSE_PX;

/** Is this side at home on this airfield, or can it be? */
export const isFriendly = (state, { id }, side) => [undefined, side, 'neutrals'].includes(airbaseSides(state)[id]);

/** Is this point under the symbol or the name of an airfield or a town, as drawn? A click takes that before the ground. */
export function isUnderSymbol(point) {
  const { left, top } = map().getContainer().getBoundingClientRect(), { x, y } = map().latLngToContainerPoint(toLatLng(point));
  return document.elementsFromPoint(left + x, top + y).some(element => element.closest('.af-icon, .tw-icon'));
}

/** The airfield where a flight under this mark is parked, or undefined. @param {Object | null} scene  what is drawn: see map.js */
export function airfieldUnder({ state, terrain }, scene, grip) {
  const [kind, number] = grip.split(' '), lead = scene?.leads.find(({ thing }) => thing.key === grip);
  const views = kind === 'unit' ? [groupOfUnit(state, Number(number))] : lead ? [lead.thing, ...lead.under].map(({ view }) => view) : [];
  const base = views.map(({ category, route }) => isAircraft(category) && route[0]?.airbaseId).find(Boolean);
  return terrain?.airfields.find(({ id }) => id === base);
}

/**
 * The stand that a point means: the closest one within half of what separates two of them, from close. Null for none.
 * @param {{ airfields: Object[] } | null} terrain @param {{ x: number, y: number }} point
 * @returns {{ field: Object, stand: Object } | null}
 */
export function aimedAt(terrain, point) {
  let best = null, least = Infinity;
  for (const field of (terrain?.airfields ?? []).filter(one => distance(one, point) < ACROSS_M)) {
    const half = standSpacingM(field) / 2;
    for (const stand of field.stands) {
      const far = distance(stand, point);
      if (far < half && far < least && isClose(field)) [best, least] = [{ field, stand }, far];
    }
  }
  return best;
}

/**
 * Where a flight stands when its first aircraft is put on the stand that a point means, on an airfield of its side or of nobody. Null when
 * the point means none, or when there is no room for all of it.
 * @param {{ state: Object, terrain: Object }} at  the store, or the state from before a gesture with its terrain
 * @param {{ side: string, category: string, type: string, count: number, movingId?: number }} flight
 * @param {{ x: number, y: number }} point
 * @returns {{ field: Object, asked: Object, stands: Object[], isTaken: boolean } | null}  `asked`: the stand that is pointed at, `isTaken`
 *   when the first aircraft cannot take it
 */
export function rowAt({ state, terrain }, { side, category, type, count, movingId }, point) {
  const aimed = aimedAt(terrain, point);
  if (!aimed || !isFriendly(state, aimed.field, side)) return null;
  const { field, stand } = aimed, ctx = { state, terrain, tables: loadTables() };
  try {
    const stands = chooseStands(ctx, field.id, category, type, count, { at: stand.id, from: point, movingId });
    return { field, asked: stand, stands, isTaken: stands[0].id !== stand.id };
  } catch (error) {
    if (error.code !== 'NO_STAND') throw error;
    return null;
  }
}
