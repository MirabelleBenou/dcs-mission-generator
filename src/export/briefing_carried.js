/** The lines of the briefing about what our side carries: who waits and where, what the crews do, when it is a success. */
import { distance, headingTo } from '../core/geo.js';
import { atOf, whereOf } from './briefing_places.js';
import { hourAt } from '../core/lift-hour.js';

/** Our own places are told as they are, whatever is told of the enemy; without a town around, the square is said once. */
function placed(picture, words, place) {
  const where = whereOf({ ...picture, intel: 'exact' }, words, place),
    isSquare = Boolean(place.mgrs) && where.includes(place.mgrs);
  return { where, at: isSquare ? '' : atOf(words, place) };
}

const countsText = (words, { men }) => words.count('infantry', men);
const groupsText = (words, { groups }) => (groups > 1 ? words.say('men.groups', { n: groups }) : '');

// ---------------------------------------------------------------- the situation

/** « 16 fantassins, en 2 groupes, attendent un hélicoptère à 12 km au nord de Homs, en 37S BU 1 2. » */
export function waitingLines(picture, words) {
  const { transports, loads } = picture;
  const men = transports
    .filter(({ from }) => from)
    .map((one) => [
      `situation.men.${one.key}`,
      words.say(`situation.men.${words.plural(one.men)}`, {
        ...{ counts: countsText(words, one), groups: groupsText(words, one) },
        ...placed(picture, words, one.from),
      }),
    ]);
  const crateText = (load) => words.say('situation.load', crateValues(picture, words, load, load.from));
  return [...men, ...loads.map((load) => [`situation.load.${load.key}`, crateText(load)])];
}

const crateValues = (picture, words, { name, massKg }, place) => ({
  ...{ what: name[words.lang], kg: words.number(massKg) },
  ...placed(picture, words, place),
});

// ---------------------------------------------------------------- what the players do

/**
 * What a flight of players carries, and the crates: what to do, how, and when it is done. What the AI carries is told with the AI; it is
 * told here too when the mission has nothing else to be about.
 */
export function carryLines(picture, words) {
  const { transports, loads, objective } = picture;
  const ours = [
    ...transports.filter(({ byPlayers, to }) => byPlayers && to).flatMap((one) => menLines(picture, words, one)),
    ...loads.flatMap((load) => loadLines(picture, words, load)),
  ];
  if (ours.length || objective) return ours;
  return transports.filter(({ to }) => to).map((one) => [`objective.men.${one.key}`, orderText(picture, words, one)]);
}

const orderText = (picture, words, one) =>
  words.say(one.byPlayers ? 'objective.men' : 'objective.men.ai', {
    ...{ flight: one.flight, counts: countsText(words, one), groups: groupsText(words, one) },
    ...placed(picture, words, one.to),
  });

const markText = (words, mark, where) => (mark ? words.say('men.mark', { mark }) : words.say(`men.noMark.${where}`));

function menLines(picture, words, one) {
  const { key, each, kg, waitS, marks, groups, crews, aircraft, trips, byS } = one,
    name = `objective.men.${key}`;
  const how = {
    ...{ atPickUp: markText(words, marks.from, 'from'), board: waitS.from, each: words.count('infantry', each), kg: words.number(kg) },
    ...{ atDrop: markText(words, marks.to, 'to'), leave: waitS.to },
  };
  const tripsText = () => words.say(crews < aircraft ? 'objective.men.crews' : 'objective.men.trips',
    { groups, aircraft: words.count('aircraft', crews), trips });
  return [
    [name, orderText(picture, words, one)],
    [`${name}.how`, words.say('objective.men.how', how)],
    ...(trips > 1 ? [[`${name}.trips`, tripsText()]] : []),
    [`${name}.success`, successText(words, one)],
    ...(byS ? [[`${name}.before`, words.say('success.men.before', { time: words.time(picture.startS + byS) })]] : []),
  ];
}

function successText(words, { groups, enough, team }) {
  if (team) return words.say(`success.men.team${team.enough === team.groups ? '.all' : ''}`, { n: team.groups, enough: team.enough });
  const key = groups === 1 ? 'one' : enough === null ? 'all' : enough === 1 ? 'first' : 'some';
  return words.say(`success.men.${key}`, { n: groups, enough });
}

function loadLines(picture, words, load) {
  const { key, radiusM, mark, to } = load,
    name = `objective.load.${key}`,
    ofMark = mark ? words.say('load.mark', { mark }) : words.say('load.noMark');
  return [
    [name, words.say('objective.load', crateValues(picture, words, load, to))],
    [`${name}.how`, words.say('objective.load.how', { radius: words.distance(radiusM), ofMark })],
    [`${name}.success`, words.say('success.load')],
  ];
}

// ---------------------------------------------------------------- the flights

const ofFlight = ({ transports }, { id }) => transports.filter(({ flightId, from, to }) => flightId === id && from && to);
const AT_PICKUP_M = 300;

/** Where a flight that has no route yet has to go: to the men, and on with them; null when it takes nobody. */
export function wayToStops(picture, words, flight, start) {
  const [one] = ofFlight(picture, flight),
    [here] = flight.route;
  if (!one) return null;
  const leg = (from, to) => ({ heading: words.heading(headingTo(from, to)), far: words.distance(distance(from, to)) }),
    [first, next] = [leg(here, one.from), leg(one.from, one.to)];
  const values = { flights: flight.name, start, heading: first.heading, distance: first.far, onward: next.heading, further: next.far };
  return words.say(distance(here, one.from) < AT_PICKUP_M ? 'execution.fromMen' : 'execution.toMen', values);
}

/** « prise à 6 h 12, dépose à 6 h 25 »: the hours of the points that are there for it. @returns {{ text: string, etaS: number }[]} */
export function stopHours(picture, words, flight, startS) {
  return ofFlight(picture, flight).flatMap(({ from, to, atS: fromS, toS, byPlayers }) =>
    [
      ['timings.pickUp', byPlayers ? hourAt(flight.route, from) : fromS],
      ['timings.dropOff', byPlayers ? hourAt(flight.route, to) : toS],
    ]
      .filter(([, atS]) => atS !== null)
      .map(([key, etaS]) => ({ etaS, text: words.say(key, { time: words.time(startS + etaS) }) })),
  );
}

/** What a flight of the AI carries, in one sentence, or null. */
export function carriedByAi(picture, words, { id, name }, aircraft) {
  const ours = picture.transports.filter(({ flightId, from, byPlayers }) => flightId === id && from && !byPlayers);
  const texts = ours.map((one) => {
    const { from, to, atS } = one,
      place = (at) => {
        const said = placed(picture, words, at);
        return `${said.where}${said.at}`;
      };
    const values = { flight: name, aircraft, counts: countsText(words, one), from: place(from), to: to ? place(to) : '',
      when: atS === null ? '' : words.say('wing.at', { time: words.time(picture.startS + atS) }) };
    return words.say(to ? 'wing.carries' : 'wing.takes', values);
  });
  return texts.length ? texts.join(' ') : null;
}
