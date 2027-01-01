/**
 * What our side carries: the men that a flight takes somewhere, and the crates to deliver. The crews have a mark for each place on their
 * map of DCS, so every level of intelligence tells them, to the hundred metres; nothing of it is about the enemy.
 *
 * @typedef {import('./picture.js').Place} Place
 * @typedef {{ key: string, flightId: number, flight: string, byPlayers: boolean, men: number, groups: number, each: number,
 *   aircraft: number, crews: number, trips: number, byS?: number | null, from: Place | null, to: Place | null, atS: number | null,
 *   toS: number | null, kg: number | null, enough: number | null,
 *   team?: { groups: number, enough: number } | null, marks: { from?: string, to?: string },
 *   waitS: { from: number, to: number } | null }} Transport  `each`: how many an aircraft takes at most, and `kg` what they weigh;
 *   `crews`: how many of its aircraft go; `byS`: the hour by which the men have to be on the ground; `enough`: how many groups make a
 *   success, null for all of them; `atS` and `toS`: when the AI lands for them, and to put them down; what only a sentence of the triggers
 *   says is null for a flight of the AI
 * @typedef {{ key: string, name: { fr: string, en: string }, massKg: number, from: Place, to: Place, radiusM: number,
 *   mark: string | null }} Load
 */
import { carriages, crewsOf } from '../core/carriage.js';
import { distance } from '../core/geo.js';
import { typeInfo } from '../core/tables.js';
import { sentencesOf } from '../core/triggers/ours.js';
import { groupById } from '../core/views.js';

/** How many groups make a success, and of how many, when the flights of players are counted together; null for a flight that is alone. */
function teamOf(sentences, { countedIn }) {
  const values = sentences.get(countedIn)?.values;
  return values ? { groups: values.groups, enough: values.enough } : null;
}

/** @param {(point: { x: number, y: number }) => Place} placeOf @returns {Transport[]} */
export function transportsOf({ state, tables }, side, placeOf) {
  const sentences = new Map(sentencesOf(state, tables).map((one) => [one.id, one]));
  return carriages(state, tables).flatMap(({ flightId, troops, from, to, sentenceId, hours }, i) => {
    const flight = groupById(state, flightId),
      sizes = troops.map((id) => groupById(state, id).units.length);
    if (flight.side !== side || !sizes.length) return [];
    const { values, made } = sentences.get(sentenceId) ?? {},
      each = Math.max(...sizes),
      crews = crewsOf(state, flight, sizes.length);
    const told = values && {
      ...{ kg: made.men * values.manKg, enough: values.enough ?? null, team: teamOf(sentences, values) },
      waitS: { from: values.boardS, to: values.leaveS },
      byS: (sentences.get(values.countedIn)?.values ?? values).beforeS ?? null,
      marks: { from: values.fromMark, to: values.toMark },
    };
    return [
      {
        ...{ key: values ? String(sentenceId) : `ai.${flightId}.${i}`, flightId, flight: flight.name, byPlayers: Boolean(values) },
        ...{ men: sizes.reduce((sum, n) => sum + n, 0), groups: sizes.length, each, aircraft: flight.units.length },
        ...{ crews, trips: Math.ceil(sizes.length / crews), from: from && placeOf(from), to: to && placeOf(to) },
        ...{ atS: hours?.fromS ?? null, toS: hours?.toS ?? null },
        ...(told ?? { kg: null, enough: null, waitS: null, marks: {} }),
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
