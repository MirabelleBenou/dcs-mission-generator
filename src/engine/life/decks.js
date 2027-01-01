/**
 * The deck of a ship: aircraft where no flight of the mission leaves or comes back, then the tractors and the men along the island. Which
 * places, and on which ships, `life_decks.json` says; whether one is too close to somebody, `deckRoom` does.
 */
import { deckRoom, isDeckOpen, lifeDeckOf, lifePlaces, shipOn } from '../../core/deck-room.js';
import { shipInfo } from '../../core/hulls.js';
import { countryHas } from '../../core/tables.js';
import { pick } from '../random.js';
import { categoryOf, flownAs } from './things.js';

/** Sorts of aircraft on one deck: what flies from it first. One that is never many comes last, where there are enough of the others. */
const SORTS = 2, ENOUGH = 4;

/** @param {import('./index.js').Asked} asked @param {import('./index.js').LifeWorld} world @returns {import('./index.js').Life} */
export function decksLife(asked, world, random) {
  const operations = [], told = [], count = { statics: 0, flights: 0, bases: 0, ships: 0 };
  for (const base of world.bases.filter(({ kind }) => kind === 'ship')) {
    const left = world.room.statics - operations.length, { pieces, said } = furnish(world, random, { base, level: asked.level, left });
    if (said) told.push(said);
    if (pieces.length) count.ships++;
    operations.push(...pieces.map(({ type, x, y, headingDeg, country = base.country, livery }) => world.put(base, 'decks', { type, country,
      onShip: { shipId: base.id, aheadM: x, rightM: y, turnDeg: headingDeg }, ...(livery && { livery }) })));
  }
  return { operations, told, count: { ...count, statics: operations.length } };
}

/** What stands on a deck, and what there is to say of it. */
function furnish({ state, tables, year }, random, { base, level, left }) {
  const ship = shipOn(state, base.id), deck = lifeDeckOf(tables, ship.type), room = deckRoom(state, ship, tables);
  const say = (code, more = {}) => ({ code, params: { ship: base.name, ...more } });
  if (!deck || !room) return { pieces: [], said: say('DECK_UNKNOWN') };
  // nobody knows what DCS shows of things that are tied to a ship that is not there yet
  if (base.group.lateActivation) return { pieces: [], said: say('DECK_LATE') };
  if (room.isOpen && !isDeckOpen(tables, ship.type, room.sort)) return { pieces: [], said: say('DECK_OPEN') };
  if (!isDeckOpen(tables, ship.type, room.sort)) return { pieces: [], said: say('DECK_UNSEEN') };
  const { share, gear, men } = tables.lifeDecks.levels[level], places = lifePlaces(tables, ship.type, room.sort)
    .filter(({ mostBack }) => room.back <= mostBack);
  const { cast, few } = castOf({ tables, year: yearAboard(tables, ship.type, year) }, random, { base, deck, flights: room.flights });
  const pieces = [], wanted = Math.min(Math.ceil(places.length * share), left);
  const isClear = (piece, tried) => room.problemsOf(piece, [...room.statics, ...pieces])
    .every(({ code }) => tried === piece.type && code !== 'flight' && code !== 'static');
  for (const { tried, x, y, headingDeg } of places) {
    if (pieces.length >= wanted) break;
    // the first sort on the first places, then another: a row of one type, as on a real deck
    const first = Math.floor(pieces.length * cast.length / wanted), isLast = wanted >= ENOUGH && pieces.length === wanted - 1;
    const order = [...(isLast ? few : []), ...cast.map((_, i) => cast[(first + i) % cast.length])];
    const one = order.map(({ type, country, livery }) => ({ type, country, livery, x, y, headingDeg })).find((piece) => isClear(piece,
      tried));
    if (one) pieces.push(one);
  }
  const placed = pieces.length, said = placed < wanted ? say(placed ? 'DECK_FEWER' : 'DECK_FULL', { placed, wanted }) : undefined;
  const put = (some, most) => {
    let n = 0;
    for (const piece of some) {
      if (n >= most || pieces.length >= left || !isClear(piece)) continue;
      pieces.push(piece);
      n++;
    }
  };
  if (deck.places[room.sort].bare) return { pieces, said };
  put(gearOf({ tables, year }, deck), gear);
  put(menOf({ tables, year }, random, deck), men);
  return { pieces, said };
}

/** A ship of another time has the aircraft of its own: those of its first year, or of its last one. */
function yearAboard(tables, type, year) {
  const [from, until] = shipInfo(tables, type)?.years ?? [year, year];
  return Math.min(Math.max(year, from), until ?? Infinity);
}

/** What flies from the ship first, then what was aboard such a ship that year. `few`: one that is never many, or nothing. */
function castOf({ tables, year }, random, { base, deck, flights }) {
  const own = [...flights].sort((a, b) => b.players - a.players).map((flight) => flownAs(tables, flight)).filter(Boolean);
  const types = new Map(own.map((one) => [one.type, one]));
  const has = ({ type }) => countryHas(tables, base.country, categoryOf(tables, type), type);
  const cast = [...types.values()].slice(0, 1);
  // nobody knows better than the nearest years what an old ship had aboard
  const awayFrom = ([, from, until]) => Math.max(from - year, year - (until ?? Infinity), 0);
  const least = Math.min(...deck.aircraft.map(awayFrom));
  const known = deck.aircraft.filter((one) => awayFrom(one) === least && !types.has(one[0]))
    .map(([type, , , often]) => ({ type, isRare: often === 'few' })).filter(has);
  const others = known.filter(({ isRare }) => !isRare), rare = known.filter(({ isRare }) => isRare);
  while (others.length && cast.length < SORTS) cast.push(others.splice(others.indexOf(pick(random, others)), 1)[0]);
  return { cast, few: rare.length ? [pick(random, rare)] : [] };
}

const at = ([x, y, headingDeg]) => ({ x, y, headingDeg });

/** The tractors and the fire trucks of a deck, one of each in turn. */
function gearOf({ tables, year }, { kit, gear = [] }) {
  const known = tables.lifeDecks.kit[kit].filter(([, from]) => from <= year);
  return known.length ? gear.map((place, i) => ({ type: known[i % known.length][0], ...at(place) })) : [];
}

/** The men, each in the colour of his trade. */
function menOf({ tables, year }, random, { crew, men = [] }) {
  const { from, men: sorts } = tables.lifeDecks.crews[crew] ?? { from: Infinity, men: [] }, first = Math.floor(random() * sorts.length);
  return from > year ? [] : men.map((place, i) => {
    const [type, livery] = sorts[(first + i) % sorts.length];
    return { type, ...(livery && { livery }), ...at(place) };
  });
}
