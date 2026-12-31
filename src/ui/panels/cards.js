/**
 * The flights of an order, in one list: those of the players, all of the same rank, each with those of the AI that serve it, and those of
 * the AI that serve nobody.
 *
 * @typedef {{ type: string | null, count: number, airfieldId: number | null, padId?: number,
 *   ship?: import('./order_base.js').Wish, role?: import('../../core/roles.js').FlightRole, crew?: 'ai',
 *   for?: number, placed?: number, cast?: true }} Card  `type` null: left to the draw; `role` left out: that of the kind of mission;
 *   `for`: the place in the list of the flight that this one serves; `cast`: its aircraft was drawn, nobody chose it
 */

/** What the AI can do for a flight, in the order in which it is proposed. */
export const SUPPORTS = ['cap', 'sead', 'escort'];

export const isPiloted = ({ crew }) => crew !== 'ai';
export const isSupport = card => card.for !== undefined;
/** One of the AI that serves nobody in particular. */
export const isOther = card => !isPiloted(card) && !isSupport(card);

/** The places in the list of the cards of a sort. @param {Card[]} flights @param {(card: Card) => boolean} test @returns {number[]} */
export const placesOf = (flights, test) => flights.flatMap((card, i) => (test(card) ? [i] : []));

/** The support of one flight, by what it does. @returns {number} its place in the list, or -1 */
export const supportOf = (flights, index, role) => flights.findIndex(card => card.for === index && card.role === role);

/**
 * Some of the cards alone. Whoever serves one that goes goes with it.
 * @param {Card[]} flights
 * @param {(card: Card, index: number) => boolean} stays
 */
export function onlyThose(flights, stays) {
  const kept = flights.map(stays), isLeft = (card, i) => kept[i] && (!isSupport(card) || kept[card.for]);
  const places = placesOf(flights, () => true).filter(i => isLeft(flights[i], i));
  return places.map(i => (isSupport(flights[i]) ? { ...flights[i], for: places.indexOf(flights[i].for) } : flights[i]));
}

/** @param {Card[]} flights @param {number} index  the one that goes, with all that served it */
export const withoutFlight = (flights, index) => onlyThose(flights, (_, i) => i !== index);
