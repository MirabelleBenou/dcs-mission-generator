/** While a flight is to be put, with an aircraft that goes on ships: those of its side that take it stand out, with the places left. */
import { deckTakes } from '../../core/hulls.js';
import { placesOnDeck } from '../../core/deck-places.js';
import { roomOnPad } from '../../core/starts.js';
import { groups } from '../../core/views.js';
import { flightInHand } from './tools/flight.js';
import { markLayer } from './marks.js';
import { inside, sight, where } from './where.js';

const SIZE_PX = 58;

/** The ships that take the aircraft in hand, each with how many places it has for it. */
export function decksFor(state, tables, { side, type, category }) {
  return groups(state).filter(group => group.category === 'ship' && group.side === side && !group.dead)
    .flatMap(({ units }) => units).filter(unit => deckTakes(tables, unit.type, category, type))
    .map(unit => ({ unit, places: roomOnPad({ state, tables }, unit.id, { category }),
      isAtLeast: placesOnDeck(tables, unit.type, category).isAtLeast }));
}

export function deckLayer(app) {
  const layer = markLayer('decks', 600, 'mg-mark mg-deck-mark');
  return {
    draw({ editing, tool, tables }) {
      const flight = editing && app.store && tool?.name === 'flight' && flightInHand(app), frame = sight(SIZE_PX);
      const decks = flight ? decksFor(app.store.state, tables, flight).filter(({ unit }) => inside(frame, where(unit))) : [];
      layer.draw(new Map(decks.map(({ unit, places, isAtLeast }) => [`deck ${unit.id}`, { at: where(unit).at, size: SIZE_PX,
        html: `<span class="mg-takes${places ? '' : ' mg-no'}"><b>${places}${isAtLeast && places ? '+' : ''}</b></span>` }])));
    },
  };
}
