/** What each stand of an airfield is for one aircraft of a flight, and which stands the flight then asks for. No page here. */
import { distance } from '../../core/geo.js';
import { byStandName, fits, holdersOf, standOf, standRef } from '../../core/stands.js';
import { typeInfo } from '../../core/tables.js';

/**
 * @typedef {'own' | 'flight' | 'free' | 'taken' | 'small'} Kind  the stand of this aircraft; of another one of its flight; free and big
 *   enough; held by another group; not for this type
 * @typedef {{ stand: Object, kind: Kind, n: number | null, holders: number[] }} Seen  `n`: the number of the aircraft of the flight that
 *   is there, from 1; `holders`: the other groups that have it, at any hour
 */

/** The stand of each aircraft of the flight, or null. */
export const standsOfFlight = (terrain, { units, route: [{ airbaseId }] }) => units.map(unit => standOf(terrain, airbaseId, unit));

const takes = (tables, { category, units: [{ type }] }) => {
  const sizeM = typeInfo(tables, category, type)?.sizeM;
  return stand => fits(stand, category, sizeM);
};

/**
 * Every stand of the base of the flight, in the order of their names.
 * @param {{ state: object, terrain: object, tables: object }} ctx
 * @param {import('../../core/views.js').GroupView} flight
 * @param {number} index  of the aircraft in the flight
 * @returns {Seen[]}
 */
export function standsSeen(ctx, flight, index) {
  const { id, route: [{ airbaseId }] } = flight, holders = holdersOf(ctx, airbaseId, id), mine = standsOfFlight(ctx.terrain, flight);
  const field = ctx.terrain.airfields.find(one => one.id === airbaseId), isFit = takes(ctx.tables, flight);
  return [...field.stands].sort(byStandName).map(stand => {
    const of = mine[index]?.id === stand.id ? index : mine.findIndex(one => one?.id === stand.id), others = holders.get(stand.id);
    const kind = of === index ? 'own' : of >= 0 ? 'flight' : !isFit(stand) ? 'small' : others.length ? 'taken' : 'free';
    return { stand, kind, n: of >= 0 ? of + 1 : null, holders: others };
  });
}

/** The free stands that fit, the closest to `from` first, but for those of `kept`. */
function closestFree(seen, from, kept) {
  return seen.filter(({ stand, holders, kind }) => kind !== 'small' && !holders.length && !kept.has(stand.id))
    .map(({ stand }) => stand).sort((a, b) => distance(a, from) - distance(b, from));
}

/**
 * What `set_start` is told so that the aircraft `index` takes `target`: the others keep their stand. One that is on none that we know is
 * given the free stand closest to it. Null when there is not one for each.
 * @returns {string[] | null}
 */
export function standsToTake(ctx, flight, index, target, mine = standsOfFlight(ctx.terrain, flight)) {
  const seen = standsSeen(ctx, flight, index);
  const chosen = flight.units.map((unit, i) => (i === index ? target : mine[i]));
  const used = new Set();
  chosen.forEach((stand, i) => {
    if (stand && !used.has(stand.id)) used.add(stand.id);
    else chosen[i] = null;
  });
  chosen.forEach((stand, i) => {
    if (stand) return;
    chosen[i] = closestFree(seen, flight.units[i], used)[0] ?? null;
    if (chosen[i]) used.add(chosen[i].id);
  });
  return refs(ctx.terrain, flight, chosen);
}

/**
 * What `set_start` is told when the aircraft `index` is put down on `target`: one of its flight that is there takes the stand it leaves.
 * @returns {{ stands: string[], isSwap: boolean } | { code: 'STAND_TAKEN' | 'NO_STAND' }}  `code`: why it cannot go there
 */
export function standsDropped(ctx, flight, index, target) {
  const mine = standsOfFlight(ctx.terrain, flight), other = mine.findIndex((stand, i) => i !== index && stand?.id === target.id);
  if (other >= 0 && !mine[index]) return { code: 'STAND_TAKEN' };                   // on no stand that we know, it has none to give
  if (other >= 0) mine[other] = mine[index];
  const stands = standsToTake(ctx, flight, index, target, mine);
  return stands ? { stands, isSwap: other >= 0 } : { code: 'NO_STAND' };
}

/** The aircraft `index` stays, the others go on the free stands closest to it. Null without its stand, or without enough room. */
export function standsBeside(ctx, flight, index) {
  const own = standsOfFlight(ctx.terrain, flight)[index];
  if (!own) return null;
  const free = closestFree(standsSeen(ctx, flight, index), own, new Set([own.id]));
  return refs(ctx.terrain, flight, flight.units.map((unit, i) => (i === index ? own : free.shift() ?? null)));
}

function refs(terrain, { route: [{ airbaseId }] }, stands) {
  const field = terrain.airfields.find(one => one.id === airbaseId);
  return stands.every(Boolean) ? stands.map(stand => standRef(field, stand)) : null;
}
