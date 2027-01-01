/**
 * What our side carries: the men that a flight takes somewhere, and the crates to deliver. The crews have a mark for each place on their
 * map of DCS, so every level of intelligence tells them, to the hundred metres; nothing of it is about the enemy.
 *
 * @typedef {import('./picture.js').Place} Place
 * @typedef {{ key: string, flightId: number, flight: string, byPlayers: boolean, men: number, groups: number, each: number,
 *   aircraft: number, trips: number, from: Place | null, to: Place | null, atS: number | null, kg: number | null, enough: number | null,
 *   marks: { from?: string, to?: string }, waitS: { from: number, to: number } | null }} Transport  `each`: how many an aircraft takes at
 *   most, and `kg` what they weigh; `enough`: how many groups make a success, null for all of them; `atS`: when the AI comes for them;
 *   what only a sentence of the triggers says is null for a flight of the AI
 * @typedef {{ key: string, name: { fr: string, en: string }, massKg: number, from: Place, to: Place, radiusM: number,
 *   mark: string | null }} Load
 */
import { carriages } from '../core/carriage.js';
import { distance } from '../core/geo.js';
import { typeInfo } from '../core/tables.js';
import { sentencesOf } from '../core/triggers/ours.js';
import { groupById } from '../core/views.js';

/** A point of a route that is this close to a place is there for it. */
const AT_STOP_M = 1000;

/** The hour at which a route comes to a place, by the closest of its points, or null. */
export function hourAt(route, place) {
  const near = route.slice(1).filter((point) => distance(point, place) < AT_STOP_M);
  return near.toSorted((a, b) => distance(a, place) - distance(b, place))[0]?.etaS || null;
}

/** @param {(point: { x: number, y: number }) => Place} placeOf @returns {Transport[]} */
export function transportsOf({ state, tables }, side, placeOf) {
  const sentences = new Map(sentencesOf(state, tables).map((one) => [one.id, one]));
  return carriages(state, tables).flatMap(({ flightId, troops, from, to, sentenceId }, i) => {
    const flight = groupById(state, flightId),
      sizes = troops.map((id) => groupById(state, id).units.length);
    if (flight.side !== side || !sizes.length) return [];
    const { values, made } = sentences.get(sentenceId) ?? {},
      each = Math.max(...sizes);
    const told = values && {
      ...{ kg: made.men * values.manKg, enough: values.enough ?? null, waitS: { from: values.boardS, to: values.leaveS } },
      marks: { from: values.fromMark, to: values.toMark },
    };
    return [
      {
        ...{ key: values ? String(sentenceId) : `ai.${flightId}.${i}`, flightId, flight: flight.name, byPlayers: Boolean(values) },
        ...{ men: sizes.reduce((sum, n) => sum + n, 0), groups: sizes.length, each, aircraft: flight.units.length },
        ...{ trips: Math.ceil(sizes.length / flight.units.length), from: from && placeOf(from), to: to && placeOf(to) },
        ...(told ?? { atS: from && hourAt(flight.route, from), kg: null, enough: null, waitS: null, marks: {} }),
      },
    ];
  });
}

/** @param {(point: { x: number, y: number }) => Place} placeOf @returns {Load[]} */
export function loadsOf({ state, tables }, side, placeOf) {
  return sentencesOf(state, tables)
    .filter(({ recipe, values }) => recipe === 'loadDelivered' && values.side === side && groupById(state, values.loadId))
    .map(({ id, values: { loadId, to, distanceM, toMark } }) => {
      const [unit] = groupById(state, loadId).units,
        { name, massKg = 0 } = typeInfo(tables, 'static', unit.type) ?? {};
      return {
        ...{ key: String(id), name: name ?? { fr: unit.type, en: unit.type }, massKg: Math.round(unit.look.mass ?? massKg) },
        ...{ from: placeOf(unit), to: placeOf(to), radiusM: distanceM, mark: toMark ?? null },
      };
    });
}
