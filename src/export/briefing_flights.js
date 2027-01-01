/** The lines of the briefing about the flights of the players: the way, the aircraft, the hours, the frequencies. */
import { SHIP_POINT } from '../core/session.js';
import { carrierFrequencies } from './carriers.js';
import { distance, headingTo } from '../core/geo.js';
import { baseWindLines } from './briefing_weather.js';
import { carriedByAi, stopHours, wayToStops } from './briefing_carried.js';
import { supportFrequencies, supportLines } from './support.js';
import { legsOf, together } from './legs.js';
import { WIRES_M } from './lines_told.js';
import { LINE_M } from '../core/power-lines.js';

const NEAR_BASE_M = 300000;
const LOW_M = 50;
const MOST_WING = 12;
const ENGINES_OFF = ['parking', 'ground'];
/** Less than this before the first leg is no time to start anything. */
const LEAST_START_UP_MIN = 5;
const NEEDS_BASE = ['parking', 'parkingHot', 'runway'];

const namesOf = (words, flights) => words.list(flights.map((f) => f.name));
const pointsText = (words, points) => words.list(points.map((p) => p.name));

// ---------------------------------------------------------------- who does what

/** One line for each flight that works with the others, in the order in which they arrive, each followed by its support. */
export const teamLines = (picture, words) => [...togetherLines(picture, words), ...supportLines(picture, words)];

function togetherLines({ team, startS }, words) {
  if (!team) return [];
  const { atS, commonMhz, isOld, members } = team,
    // H is told as the hour of those who are over the objective then: when they are late, each has its own and no other
    first = members.filter(({ isMain, gapS }) => isMain && Math.abs(gapS) < 60),
    over = words.list(first.map(({ name }) => name)),
    hour = isOld || !first.length ? [] : [['team.hour', words.say('team.hour', { time: words.time(startS + atS), flights: over })]],
    withAi = members.some(({ crew }) => crew === 'ai'), // it hears its own frequency and no other
    said = commonMhz && words.say(withAi ? 'team.commonOfPlayers' : 'team.common', { mhz: words.number(commonMhz, 3), modulation: 'AM' }),
    common = said ? [['team.common', said]] : [];
  return [...hour, ...common, ...members.map((member) => [`team.${member.id}`, memberText(words, member, startS)])];
}

/** « FLT-02 : 2 F-16C, SEAD, de Hama. Décollage à 7 h 41, sur zone de 7 h 58 à 8 h 20. Cible : le site SA-6. 305,000 MHz AM. » */
function memberText(words, member, startS) {
  const { name, models, role, crew, served, base, takeOffS, onStationS, untilS, atS, aim, isOld, frequencyMhz, modulation } = member,
    time = (seconds) => words.time(startS + seconds);
  const who = words.say(crew === 'ai' ? 'team.byAi' : 'team.one', {
    flight: name,
    aircraft: words.list(models.map(({ model, count }) => `${count} ${model}`)),
    role: served ? words.say(`team.serves.${role}`, { flight: served.name }) : words.text('roles', role),
    base: base ? words.say('team.base', { fromBase: words.from(base.name) }) : '',
  });
  const hours = { takeOff: time(takeOffS), from: time(onStationS), to: time(untilS), over: atS === null ? '' : time(atS) };
  const parts = [
    who,
    !isOld && words.say(atS === null ? 'team.station' : aim === 'other' ? 'team.overTarget' : 'team.over', hours),
    targetText(words, member),
    frequencyMhz && words.say('team.frequency', { mhz: words.number(frequencyMhz, 3), modulation }),
  ];
  return parts.filter(Boolean).join(' ');
}

/** What it goes for: a site that the players are told of, else what its role says; those that keep the sky go for nothing. */
export function targetText(words, { role, target, aim, atS, isOld }) {
  if (target) {
    const at = target.place.mgrs ? words.say('at', { mgrs: target.place.mgrs }) : '';
    return words.say('team.target', { target: words.ofThing(target.thing, 'the', { system: target.system }), at });
  }
  if (aim === 'objective' && atS !== null && !isOld) return ''; // its hour has just said it
  const what = aim === 'objective' ? 'team.objective' : !aim ? null : role === 'sead' ? 'team.radars' : 'team.defences';
  return what ? words.say('team.target', { target: words.say(what), at: '' }) : '';
}

// ---------------------------------------------------------------- execution

export function executionLines(picture, words) {
  const { flights } = picture;
  const ways = flights.length ? wayLines(picture, words) : withoutFlights(picture, words);
  const wires = wiresText(picture, words);
  return [...ways, ...(picture.team ? [] : waveLines(picture, words)), ...wingLines(picture, words),
    ...(wires ? [['execution.wires', wires]] : [])];
}

/** The power lines beside the places where one lands, and across the way; on a map whose lines nobody knows, only that DCS has some. */
function wiresText({ flights, powerLines }, words) {
  if (!powerLines) return flights.some(({ route }) => route.some(isAmongWires)) ? words.say('execution.wires') : null;
  const far = (metres) => words.distance(metres < 1000 ? Math.max(100, Math.round(metres / 100) * 100) : Math.round(metres / 1000) * 1000);
  const stops = powerLines.stops.map(({ stop, distanceM, towardsDeg }) => (
    words.say(`execution.wires.${stop === 'pick' ? 'byPick' : 'byDrop'}`,
      { distance: far(distanceM), towards: words.towards(towardsDeg) })));
  const legs = powerLines.legs.map(({ from, to, n, distanceM }) => (
    words.say(`execution.wires.${n > 1 ? 'many' : 'one'}`, { n, from, to, ofFrom: words.of(from), distance: far(distanceM) })));
  if (!stops.length && !legs.length) return null;
  const { heightM, isMeasured } = powerLines, places = [...stops, ...legs].join(words.say('execution.wires.and'));
  return [words.say(`execution.wires.${isMeasured ? 'known' : 'supposed'}`, { places, height: words.metres(heightM) }),
    legs.length && words.say('execution.wires.above', { height: words.metres(LINE_M.crossM) })].filter(Boolean).join(' ');
}

function wayLines(picture, words) {
  return together(picture.flights, isLow).flatMap((group) => {
    const [{ id }] = group,
      legs = legsOf(group[0].route);
    if (!legs) return stillLines(picture, words, group);
    const lines = [[`execution.${id}.out`, outText(words, group, legs)]];
    if (legs.attack) lines.push([`execution.${id}.attack`, attackText(words, legs, group.some(({ attacks }) => attacks))]);
    const low = lowText(words, group[0].route);
    if (low) lines.push([`execution.${id}.low`, low]);
    const ship = shipText(words, group[0]);
    return [...lines, [`execution.${id}.back`, backText(words, group[0], legs)], ...(ship ? [[`execution.${id}.ship`, ship]] : [])];
  });
}

/** Flights without a route: those that carry somebody know where to go all the same. */
function stillLines(picture, words, group) {
  const ways = new Map(group.map((flight) => [flight, wayToStops(picture, words, flight, startText(words, flight))])),
    others = group.filter((flight) => !ways.get(flight));
  return [
    ...group.filter((flight) => ways.get(flight)).map((flight) => [`execution.${flight.id}.out`, ways.get(flight)]),
    ...(others.length ? [[`execution.${others[0].id}.out`, words.say('execution.toDraw', { flights: namesOf(words, others) })]] : []),
  ];
}

/** Where the ship will be by then, when the route has a point for it: it has not waited where they left it. */
function shipText(words, { landsOnPad, route }) {
  const there = landsOnPad && route.at(-2), start = route[0];
  if (there?.name !== SHIP_POINT) return null;
  return words.say('execution.shipMoves', { point: there.name,
    distance: words.distance(Math.round(distance(start, there) / 1000) * 1000), towards: words.towards(headingTo(start, there)) });
}

/** Under the height of the pylons, away from where it takes off and lands. */
const isAmongWires = (p, i) => i > 0 && p.baseId === null && p.altM < WIRES_M;

const isLow = (p) => p.altRef === 'AGL' && p.altM <= LOW_M && p.baseId === null;

/** The stretch that is flown under the radars, from the first low point to the one where the flight climbs again. */
function lowText(words, route) {
  const first = route.findIndex((p, i) => i > 0 && isLow(p)),
    last = route.findLastIndex(isLow);
  if (first < 1 || last === first) return null;
  const { name, altM } = route[first];
  return words.say('execution.low', { from: name, to: route[last].name, height: words.metres(Math.round(altM)) });
}

/** Who goes first, and how long after the others come. */
function waveLines({ flights, story }, words) {
  const [first, ...others] = story?.waves ?? [],
    say = (key, ids, values) => {
      const wave = flights.filter((f) => ids.includes(f.id));
      return words.say(`${key}.${wave.length > 1 ? 'many' : 'one'}`, { flights: namesOf(words, wave), ...values });
    };
  if (!first) return [];
  return [
    ['execution.first', say('execution.first', first.ids)],
    ...others.map(({ ids, afterS }, i) => [`execution.then.${i + 1}`, say('execution.then', ids, { minutes: Math.round(afterS / 60) })]),
  ];
}

/** What the AI does on our side, one sentence a flight; those that work with the players are told with them. */
function wingLines(picture, words) {
  const { wing, team } = picture;
  const others = wing.filter(({ id }) => !team?.members.some((member) => member.id === id)),
    left = others.length - MOST_WING;
  const lines = others.slice(0, MOST_WING).map((flight) => [`execution.${flight.id}.ai`, wingText(picture, words, flight)]);
  return left > 0 ? [...lines, ['execution.ai', words.say(`wing.more.${words.plural(left)}`, { n: left })]] : lines;
}

/** « RHINO (2 F-4E, IA) attaque l’objectif à 6 h 25. Départ de Hama. 305,000 MHz AM. » */
function wingText(picture, words, flight) {
  const { startS } = picture, { name, models, doing, isLate, aim, target, escorted, base, frequencyMhz, modulation } = flight,
    at = target?.place.mgrs ? words.say('at', { mgrs: target.place.mgrs }) : '',
    other = target ? words.ofThing(target.thing, 'the', { system: target.system }) : words.say('wing.other');
  const aircraft = words.list(models.map(({ model, count }) => `${count} ${model}`)),
    carries = !isLate && carriedByAi(picture, words, flight, aircraft);
  const parts = [
    carries || words.say(isLate ? 'wing.later' : `wing.${doing}`, {
      ...{ flight: name, aircraft, at },
      ...{ target: aim === 'objective' ? words.say('team.objective') : other, escorted: escorted ?? words.say('wing.another') },
      when: busyText(words, flight, startS, doing === 'attack' && at),
    }),
    base && words.say('wing.base', { fromBase: words.from(base.name) }),
    frequencyMhz && words.say('team.frequency', { mhz: words.number(frequencyMhz, 3), modulation }),
  ];
  return parts.filter(Boolean).join(' ');
}

function busyText(words, { atS, fromS, untilS }, startS, isAfterPlace) {
  const time = (seconds) => words.time(startS + seconds);
  if (atS !== null) return words.say(isAfterPlace ? 'wing.afterPlace' : 'wing.at', { time: time(atS) });
  if (fromS === null) return '';
  if (untilS === null) return words.say('wing.from', { time: time(fromS) });
  return words.say('wing.during', { from: time(fromS), to: time(untilS) });
}

function withoutFlights({ objective, bases }, words) {
  const lines = [['execution.toCreate', words.say('execution.toCreate')]];
  const near = objective ? bases.filter((b) => distance(b, objective.place) < NEAR_BASE_M) : [];
  if (!near.length) return lines;
  const base = near.reduce((a, b) => (distance(b, objective.place) < distance(a, objective.place) ? b : a)),
    away = Math.round(distance(base, objective.place) / 1000) * 1000;
  return [...lines, ['execution.base', words.say('execution.nearestBase', { base: base.name, distance: words.distance(away) })]];
}

function startText(words, { start, onPad, pad, base, deck }) {
  if (deck && pad) {
    const key = start === 'runway' && deck === 'catapult' ? 'execution.fromCatapult' : 'execution.fromDeck';
    return words.say(key, { ofShip: words.of(pad) });
  }
  if (pad) return words.say('execution.fromBase', { fromBase: words.from(pad) });
  if (onPad) return words.say('execution.fromPad');
  if (base) return words.say('execution.fromBase', { fromBase: words.from(base.name) });
  return words.say(start === 'air' ? 'execution.fromAir' : 'execution.fromGround');
}

function outText(words, group, { out, target, headingDeg }) {
  const values = { flights: namesOf(words, group), start: startText(words, group[0]), heading: words.heading(headingDeg) };
  if (out.length) return words.say('execution.out', { ...values, points: pointsText(words, out) });
  return words.say(target ? 'execution.straight' : 'execution.direct', values);
}

function attackText(words, { attack: { from, headingDeg }, target }, isAttack) {
  return words.say(isAttack ? 'execution.attack' : 'execution.arrival', {
    point: from.name,
    distance: words.distance(Math.round(distance(target, from) / 1000) * 1000),
    towards: words.towards(headingTo(target, from)),
    heading: words.heading(headingDeg),
  });
}

/** The way back, or where the route ends when it does not land. */
function backText(words, { base, landsAt, pad, landsOnPad, lengthM }, { back, end, target }) {
  const length = words.distance(Math.round(lengthM / 1000) * 1000);
  if (!landsAt && !landsOnPad) return words.say('execution.end', { point: end.name, distance: length });
  const home = landsAt ? base && landsAt.id === base.id : landsOnPad === pad,
    name = landsAt ? landsAt.name : landsOnPad,
    values = { atBase: words.at(name), toBase: words.to(name), distance: length };
  if (!home || !target) return words.say('execution.land', values);
  return back.length
    ? words.say('execution.back', { ...values, points: pointsText(words, back) })
    : words.say('execution.backDirect', values);
}

// ---------------------------------------------------------------- flights

/** `flightsLeft`: how many others there are, when the briefing would be too long with them. */
export function flightLines(picture, words) {
  const { flights, flightsLeft: left = 0 } = picture;
  if (!flights.length) return [['flights.none', words.say('flights.none')]];
  const lines = flights.map((flight) => {
    const values = { flight: flight.name, aircraft: aircraftText(words, flight.units), start: parkedText(words, flight) };
    return [`flights.${flight.id}`, words.say('flights.one', values)];
  });
  const more = left > 0 ? [['flights.more', words.say(`flights.more.${words.plural(left)}`, { n: left })]] : [];
  return [...lines, ...more, ...baseWindLines(picture, words)];
}

/** « 2 Mi-24P et 1 Mi-8MTV2 ». */
function aircraftText(words, units) {
  const names = units.map((u) => u.model),
    types = [...new Set(names)];
  return words.list(types.map((type) => `${names.filter((n) => n === type).length} ${type}`));
}

/** A start from a ship, in its own words. */
function deckText(words, { start, deck, pad }) {
  const way = start === 'runway' ? (deck === 'catapult' ? 'catapult' : 'ready') : start;
  return words.say(`flights.deck.${way}`, { ofShip: words.of(pad) });
}

function parkedText(words, flight) {
  const { start, onPad, pad, base, units } = flight;
  if (flight.deck && pad) return deckText(words, flight);
  const isHot = start === 'parkingHot';
  if (pad && !onPad) return words.say(start === 'groundHot' ? 'flights.besidePadHot' : 'flights.besidePad', { pad, ofPad: words.of(pad) });
  if (pad) return words.say(isHot ? 'flights.padOfHot' : 'flights.padOf', { ofPad: words.of(pad) });
  if (onPad) return words.say(isHot ? 'flights.padHot' : 'flights.pad');
  if (!base) return words.say(`flights.${NEEDS_BASE.includes(start) ? 'ground' : start}`);
  const stands = units.filter((u) => u.stand).map((u) => u.stand.name),
    places = stands.length ? words.say(`flights.stands.${stands.length > 1 ? 'many' : 'one'}`, { list: words.list(stands) }) : '';
  return words.say(`flights.${start}`, { ofBase: words.of(base.name), atBase: words.at(base.name), stands: places });
}

// ---------------------------------------------------------------- timings

/** The flights that go the same way at the same hours: as many minutes, that is what is told. */
export const togetherInTime = (flights, words) => together(flights, (point) => words.time(point.etaS));

export function timingLines(picture, words) {
  const { flights, startS, story, team } = picture;
  const lines = [['timings.start', words.say('timings.start', { time: words.time(startS) })]];
  const enginesAt = (flight) => team?.members.find((member) => member.id === flight.id && !member.isOld)?.startS;
  for (const group of togetherInTime(flights, words)) {
    const engines = enginesAt(group[0]),
      ready = engines === undefined ? [] : [words.say('timings.engine', { time: words.time(startS + engines) })],
      stops = stopHours(picture, words, group[0], startS),
      points = [...stops, ...hoursOf(words, group[0], startS, stops)].toSorted((a, b) => a.etaS - b.etaS),
      hours = [...ready, ...points.map(({ text }) => text)],
      values = { flights: namesOf(words, group), list: words.list(hours) };
    if (hours.length) lines.push([`timings.${group[0].id}`, words.say('timings.flight', values)]);
  }
  const cold = flights.filter((f) => ENGINES_OFF.includes(f.start) && enginesAt(f) === undefined);
  if (lines.length === 1 || !cold.length) return lines;
  const least = Math.min(...cold.map(waitMin)),
    minutes = story?.startUpMin ?? (least >= LEAST_START_UP_MIN ? least : null);
  return [...lines, ['timings.engines', minutes ? words.say('timings.enginesIn', { minutes }) : words.say('timings.engines')]];
}

/** How long a flight has on the ground, from the hour of its first point and the way there. */
function waitMin({ route: [start, first] }) {
  if (!first?.etaS || !(first.speedKmh > 0)) return 0;
  return Math.floor((first.etaS - start.etaS - (distance(start, first) / 1000 / first.speedKmh) * 3600) / 60);
}

/**
 * The hours of the points that matter: the one before the objective, the objective, the end unless it is one of `stops`, which are told
 * already. A route without hours has none to tell.
 */
function hoursOf(words, { route, landsAt, landsOnPad }, startS, stops = []) {
  const legs = legsOf(route),
    time = (point) => words.time(startS + point.etaS);
  if (!legs) return [];
  const { attack, target, end } = legs,
    hours = [];
  const isStop = ({ etaS }) => stops.some((stop) => stop.etaS === etaS), say = ({ etaS }, text) => hours.push({ etaS, text });
  if (attack?.from.etaS && !isStop(attack.from))
    say(attack.from, words.say('timings.point', { point: attack.from.name, time: time(attack.from) }));
  if (target?.etaS && !isStop(target)) say(target, words.say('timings.target', { time: time(target) }));
  if (end.etaS && end !== target && !isStop(end)) {
    const at = { point: end.name, time: time(end) };
    say(end, words.say(landsAt || landsOnPad ? 'timings.landing' : 'timings.point', at));
  }
  return hours;
}

// ---------------------------------------------------------------- frequencies

export function frequencyLines({ flights, team, carriers, support }, words) {
  const isSaid = ({ id }) => team?.members.some((member) => member.id === id),
    tuned = flights.filter((f) => f.frequencyMhz && !isSaid(f));
  const ships = [...supportFrequencies({ support }, words), ...carrierFrequencies({ carriers }, words)];
  if (!tuned.length && (team || ships.length)) return ships;
  if (!tuned.length) return [['frequencies.none', words.say('frequencies.none')]];
  const told = tuned.map(({ id, name, frequencyMhz, modulation }) => [
    `frequencies.${id}`,
    words.say('frequencies.one', { flight: name, mhz: words.number(frequencyMhz, 3), modulation }),
  ]);
  return [...told, ...ships];
}
