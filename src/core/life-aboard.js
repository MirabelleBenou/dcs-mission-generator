/**
 * The life of the decks gives way, as that of the stands does: when a flight comes to use a ship, when it has another deck, when it goes
 * away. Nobody is asked, and the operation says how many pieces went.
 */
import { deckRoom, isDeckOpen, lifeDeckOf, shipOn } from './deck-room.js';
import { isLife, makesWay } from './life.js';
import { get } from './lua.js';
import { pointsOf } from './route.js';
import { groupById } from './views.js';
import { indexOf, memo } from './walk.js';

/** The statics of a piece of the mission that are tied to something: `[id of the group, id of the unit]`. */
const tiedIn = memo(({ category, all }) => (category === 'static' ? all : [])
  .map(({ id, table }) => [id, get(pointsOf(table)[0], 'linkUnit')]).filter(([, on]) => on !== undefined));

/** The life that is on the decks: the ids of its groups, by that of the unit of the ship. */
function lifeByShip(state) {
  const tied = indexOf(state.docs.mission.root).pieces.flatMap(tiedIn);
  return Map.groupBy(tied.filter(([id]) => isLife(groupById(state, id))), ([, on]) => on);
}

/**
 * The pieces that an operation has put in the way: those of a deck that is no more the same, of one that nothing may stand on as it is
 * used now, or those that are too close to a place where somebody is expected.
 * @param {object} before @param {object} after @param {{ kind: string, id: number }[]} changed @param {object} tables
 * @returns {number[]} ids of groups
 */
export function inTheWayAboard(before, after, changed, tables) {
  const { groups } = indexOf(after.docs.mission.root);
  const isStatic = ({ kind, id }) => kind === 'group' && groups.get(id)?.category === 'static';
  if (changed.every(isStatic)) return [];
  return [...lifeByShip(after)].flatMap(([shipId, tied]) => {
    const ship = shipOn(after, shipId), was = shipOn(before, shipId), ids = tied.map(([id]) => id).filter((id) => makesWay(after, id));
    if (!ship) return [];
    if (was && was.type !== ship.type) return ids;
    const room = lifeDeckOf(tables, ship.type) && deckRoom(after, ship, tables);
    if (!room) return [];
    if (!isDeckOpen(tables, ship.type, room.sort)) return ids;
    const isMet = (piece) => room.problemsOf(piece, []).some(({ code }) => code === 'flight');
    return room.statics.filter(({ group }) => ids.includes(group.id)).filter(isMet).map(({ group }) => group.id);
  });
}

/** The pieces that go away with these ships. @param {number[]} shipIds  the ids of their units @returns {number[]} ids of groups */
export const lifeAboard = (state, shipIds) => (shipIds.length ? [...lifeByShip(state)] : []).filter(([on]) => shipIds.includes(on))
  .flatMap(([, tied]) => tied.map(([id]) => id)).filter((id) => makesWay(state, id));
