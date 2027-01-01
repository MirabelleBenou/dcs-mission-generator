/**
 * What the plan of a deck offers to somebody who puts things on it: where an aircraft, a tractor or a man may stand, and why it would not
 * stand well elsewhere. No page here.
 */
import { deckRoom, lifeDeckOf, lifePlaces, INBOARD_DEG } from '../../core/deck-room.js';
import { distance } from '../../core/geo.js';
import { typeInfo } from '../../core/tables.js';

/** Two places closer than that are one: those of the helicopters are beside those of the planes here and there. */
const SAME_M = 8;
const isFlying = (tables, type) => Boolean(tables.aircraft.types[type]);

/** The gear and the men of such a deck. @returns {{ type: string, livery: string | null }[]} */
export function deckHands({ lifeDecks }, shipType) {
  const deck = lifeDeckOf({ lifeDecks }, shipType), kit = lifeDecks.kit[deck?.kit ?? 'any'], crew = lifeDecks.crews[deck?.crew];
  return [...kit.map(([type]) => ({ type, livery: null })), ...(crew?.men ?? []).map(([type, livery]) => ({ type, livery }))];
}

/** What was usual aboard, and what flies from the ship, first. @returns {string[]} */
export function usualAboard({ state, tables }, ship) {
  const flown = deckRoom(state, ship, tables).flights.flatMap(({ units }) => units.map(({ type }) => type));
  return [...new Set([...flown, ...(lifeDeckOf(tables, ship.type)?.aircraft ?? []).map(([type]) => type)])]
    .filter((type) => typeInfo(tables, 'plane', type) || typeInfo(tables, 'helicopter', type));
}

/** The places for a sort of thing: those of the aircraft, or those along the island. */
function placesFor({ tables }, ship, plan, type) {
  const deck = lifeDeckOf(tables, ship.type);
  if (!isFlying(tables, type)) {
    const isMan = tables.statics.types[type]?.role === 'crew', list = (isMan ? deck?.men : deck?.gear) ?? deck?.gear ?? [];
    if (list.length) return list.map(([x, y, headingDeg], i) => ({ spot: String(i + 1), x, y, headingDeg }));
  }
  const ours = new Map((deck ? lifePlaces(tables, ship.type, 'none') : []).map((one) => [one.spot, one.headingDeg]));
  const all = [...plan.plane.map(([spot, x, y, , headingDeg = INBOARD_DEG]) => ({ spot, x, y, headingDeg })),
    ...plan.helicopter.map(([spot, x, y]) => ({ spot, x, y, headingDeg: 0 }))];
  return all.filter((one, i) => all.slice(0, i).every((other) => distance(one, other) >= SAME_M))
    .map((one) => ({ ...one, headingDeg: ours.get(one.spot) ?? one.headingDeg }));
}

/** The marks of what stands on a deck. @param {ReturnType<typeof import('../../core/deck-room.js').staticsOn>} statics */
export const thereAlready = (statics) => statics.map(({ group, x, y }) => ({ kind: 'static', n: null, holders: [group.id],
  stand: { id: `static ${group.id}`, name: '', sheltered: false, x, y } }));

/**
 * The places of a deck for a thing: free, or `small` with its `problems`; and what stands there already, `taken`.
 * @param {{ state: object, tables: object }} ctx @param {import('../../core/views.js').UnitView} ship @param {string} type
 * @returns {(import('./model.js').Seen & { place?: object, problems?: import('../../core/deck-room.js').Problem[] })[]}
 */
export function placesToPut(ctx, ship, type) {
  const room = deckRoom(ctx.state, ship, ctx.tables);
  const open = placesFor(ctx, ship, room.plan, type).filter((place) => room.statics.every((one) => distance(one, place) >= 1));
  return [...open.map((place) => {
    const problems = room.problemsOf({ type, ...place }), { spot, x, y } = place;
    return { stand: { id: spot, name: spot, sheltered: false, x, y }, kind: problems.length ? 'small' : 'free', n: null, holders: [], place,
      problems };
  }), ...thereAlready(room.statics)];
}
