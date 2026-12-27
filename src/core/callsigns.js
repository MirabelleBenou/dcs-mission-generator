/**
 * The callsigns of the flights, in the form their country uses: the name of a flight, its number and the place in it (« Enfield11 »), or
 * a number for each aircraft.
 */
import { get, list } from './lua.js';
import { indexOf, memo } from './walk.js';
import { isAircraft } from './kinds.js';
import { countryInfo, typeInfo } from './tables.js';
import { Refusal } from './refusal.js';

const USUAL_FLIGHTS = 9; // after that, the DCS editor counts on: Enfield10
const FIRST_NUMBER = 101;
const RE_CALLSIGN = /^(.*?\D)(\d{1,3})([1-9])$/;
const RE_NUMBER = /^[1-9]\d{0,2}$/; // the box of the DCS editor takes three figures

/** The names that the flights of a country can take, or null where a callsign is a number. */
export function callsignNames(tables, country, category, type) {
  const place = countryInfo(tables, country)?.callsigns;
  return place === null || place === undefined
    ? null
    : tables.countries.callsigns[place][typeInfo(tables, category, type)?.callsigns ?? 'air'];
}

/** What a piece of the mission uses: the flights, « Enfield1 », and the numbers. */
const usedIn = memo(({ category, all }) => {
  const said = isAircraft(category) ? all.flatMap(({ table }) => list(get(table, 'units')).map((unit) => get(unit, 'callsign'))) : [];
  return {
    flights: new Set(
      said.map((callsign) => get(callsign, 'name')).flatMap((name) => (typeof name === 'string' ? [name.slice(0, -1)] : [])),
    ),
    highest: said.reduce((top, callsign) => (Number.isSafeInteger(callsign) ? Math.max(top, callsign) : top), 0),
  };
});

const flight = (names, name, number) => ({ rank: names.indexOf(name) + 1, number, name: `${name}${number}` });

/**
 * A flight that nobody has yet, in the whole mission if there is one, else in its country, as the DCS editor counts.
 * @param {string[]} names
 */
function freeFlight(state, country, names) {
  const { pieces } = indexOf(state.docs.mission.root),
    isFree =
      (some) =>
      ({ name }) =>
        !some.some((piece) => usedIn(piece).flights.has(name));
  const numbered = (from) => names.flatMap((name) => Array.from({ length: USUAL_FLIGHTS }, (_, i) => flight(names, name, from + i)));
  const own = pieces.filter(({ where }) => where.country === country);
  for (let from = 1; ; from += USUAL_FLIGHTS) {
    const found = (from === 1 && numbered(from).find(isFree(pieces))) || numbered(from).find(isFree(own));
    if (found) return found;
  }
}

/** The flight that a text names. Refused: BAD_CALLSIGN. */
function namedFlight(names, text) {
  const found = names
    .flatMap((name) => (text.startsWith(name) ? [[name, text.slice(name.length)]] : []))
    .find(([, rest]) => RE_NUMBER.test(rest));
  if (!found) throw new Refusal('BAD_CALLSIGN', { callsign: text, names });
  return flight(names, found[0], Number(found[1]));
}

function requireNumber(text) {
  if (!RE_NUMBER.test(text)) throw new Refusal('BAD_CALLSIGN', { callsign: text, names: null });
  return Number(text);
}

const inFlight = ({ rank, number, name }, place) => ({ 1: rank, 2: number, 3: place, name: `${name}${place}` });

const nextNumber = (state) =>
  1 + indexOf(state.docs.mission.root).pieces.reduce((top, piece) => Math.max(top, usedIn(piece).highest), FIRST_NUMBER - 1);

/**
 * The callsigns of the units of a new flight.
 * @param {string} [wanted]  « Enfield1 », or « 101 » for the first unit. Refused: BAD_CALLSIGN
 */
export function callsignsOfFlight(tables, state, { country, type, category, count }, wanted) {
  const names = callsignNames(tables, country, category, type),
    places = Array.from({ length: count }, (_, i) => i);
  if (!names) {
    const first = wanted === undefined ? nextNumber(state) : requireNumber(wanted);
    return places.map((i) => first + i);
  }
  const chosen = wanted === undefined ? freeFlight(state, country, names) : namedFlight(names, wanted);
  return places.map((i) => inFlight(chosen, i + 1));
}

/**
 * The callsigns of the units of a flight, after one of them was given another, as the DCS editor does it. Where they are numbers, that of
 * the unit alone changes. Where they are names, « Enfield12 » is the second of a flight: all take its name and its number, each keeps its
 * place.
 * @param {(object | number)[]} said  those they have now
 * @param {number} at  which one, from 0
 * @returns {(object | number)[]} Refused: BAD_CALLSIGN, with `place` when the last figure is not that of the aircraft
 */
export function withCallsign(tables, { country, category, type }, said, at, text) {
  const names = callsignNames(tables, country, category, type);
  if (!names) return said.with(at, requireNumber(text));
  const [, name, number, place] = RE_CALLSIGN.exec(text) ?? [];
  if (!names.includes(name) || Number(number) < 1) throw new Refusal('BAD_CALLSIGN', { callsign: text, names });
  if (Number(place) !== at + 1) throw new Refusal('BAD_CALLSIGN', { callsign: text, names, why: 'place', place: at + 1 });
  const chosen = flight(names, name, Number(number));
  return said.map((_, i) => inFlight(chosen, i + 1));
}

/** The callsign of one more aircraft in a flight: the first place that nobody has in it, or the first number that nobody has at all. */
export function nextCallsign(state, units) {
  const said = units.map((unit) => get(unit, 'callsign')),
    lead = said.find((callsign) => typeof get(callsign, 'name') === 'string');
  if (!lead) return nextNumber(state);
  const taken = said.map((callsign) => get(callsign, 3));
  let place = 1;
  while (taken.includes(place)) place++;
  return { 1: get(lead, 1) ?? 1, 2: get(lead, 2) ?? 1, 3: place, name: `${get(lead, 'name').slice(0, -1)}${place}` };
}
