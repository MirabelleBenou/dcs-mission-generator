/** The work file of DCS Mission Plan, `dcs-mission-plan-work-v1`: the briefing filled in, the flights, their routes, the map layer. */
import { labelIn } from './systems.js';
import { loadTables } from '../core/tables.js';
import { briefingOf, levelWarnings, readableBriefingOf, theObjective, typedTexts } from './briefing.js';
import { metarOf } from './briefing_weather.js';
import { idOf } from './dice.js';
import { latLonOf, layersKey, requireProjection } from './layers.js';
import { flightWarnings, packedTimes, plainRoute, setHours, startOf } from './packages.js';
import { pictureOf } from './picture.js';
import { legsOf, passesAtM, together } from './legs.js';
import { targetText, togetherInTime } from './briefing_flights.js';
import { fieldsOf, radioPlanOf, targetsOf } from './work_tables.js';
import { clockText, wordsFor } from './words.js';

const FORMAT = 'dcs-mission-plan-work-v1';
/** What the Route Planner keeps; it drops the rest without a word. */
const MAX_POINTS = 30;
const MAX_ROUTES = 12;
/** Beyond this, a missile is a threat that the route must reckon with, not only the last kilometres. */
const FAR_M = 6000;

/**
 * The file has only what we know: Mission Plan makes the datacards from the flights, and clears what is not there. The settings of whoever
 * opens it (units, headings) stay as they are.
 * @param {import('../core/state.js').State} state
 * @param {{ lang?: 'fr' | 'en', seed?: string, createdAt?: string, version?: string,
 *   maps?: { cover?: string, sitac?: string } }
 *   & import('./picture.js').PictureOptions} [options]
 *   `seed` makes the ids, `createdAt` is an ISO date, left out when it is not given, `version` that of this page; `maps`: those of
 *   the briefing (`theatreMap` and `mapOf`), as the addresses of pictures, that only a browser can draw
 * @returns {{ file: object, warnings: import('./picture.js').Warning[] }}
 */
export function exportWork(state, { lang = 'fr', seed = '', createdAt, version = 'MG', maps = {}, ...options } = {}) {
  requireProjection(state.theatre);
  const { picture, warnings, namesIn } = pictureOf(state, options),
    words = wordsFor(picture, lang),
    briefing = briefingOf(picture, lang, state.meta.briefing),
    { theatre } = picture;
  const { routes, flights, warnings: limits } = flightKeys(picture, seed),
    radio = radioPlanOf(picture, words, seed);
  const keys = {
    mp_theatre_v1: { theatre },
    briefing_state_v2: briefingKey(picture, briefing, words, { radio, maps, corrections: state.meta.briefing }),
    route_layers_v1: layersKey(state, picture, words, seed),
    ...(flights.length && {
      flight_set_v1: { format: 'dcs-flight-set-v1', theatre, flights },
      route_set_v1: { format: 'dcs-route-set-v1', active: 0, routes },
    }),
  };
  const file = {
    format: FORMAT,
    ...(createdAt && { createdAt }),
    version,
    theatre,
    keys: Object.fromEntries(Object.entries(keys).map(([key, value]) => [key, JSON.stringify(value)])),
  };
  const typed = typedTexts(briefing),
    channels = radio.names.map((text) => ({ key: 'channel', text }));
  return { file, warnings: [...warnings, ...limits, ...namesIn([...typed, ...channels]), ...levelWarnings(state, picture, typed)] };
}

// ---------------------------------------------------------------- flights and routes

function flightKeys(picture, seed) {
  const warnings = picture.flights.flatMap(flightWarnings),
    routes = [],
    routed = picture.flights.filter((f) => f.route.length > 1);
  const flights = picture.flights.map((flight, i) => {
    const points = keptPoints(flight, warnings),
      listed = routed.indexOf(flight),
      rid = listed >= 0 && listed < MAX_ROUTES ? idOf(seed, `route ${i}`) : null;
    if (rid) routes.push(routeOf(picture, flight, points, rid, seed));
    return flightOf(picture, flight, points, rid, idOf(seed, `flight ${i}`));
  });
  const left = routed.slice(MAX_ROUTES);
  if (left.length)
    warnings.push({
      code: 'TOO_MANY_ROUTES',
      params: { kept: MAX_ROUTES, flights: left.map((f) => f.name) },
      refs: left.map(({ id }) => ({ kind: 'group', id })),
    });
  return { routes, flights, warnings };
}

/** The first points and the last one: a flight whose route is too long still goes home. */
function keptPoints({ id, name, route }, warnings) {
  if (route.length <= MAX_POINTS) return route;
  const left = route.length - MAX_POINTS;
  warnings.push({ code: 'TOO_MANY_POINTS', params: { flight: name, kept: MAX_POINTS, left }, refs: [{ kind: 'group', id }] });
  return [...route.slice(0, MAX_POINTS - 1), route.at(-1)];
}

/** A route of the Route Planner, with the hours that were set: it works out the others from the speeds. */
function routeOf({ theatre, date, startS }, { name }, points, rid, seed) {
  const hours = setHours(points);
  const hourOf = (i) => {
    const { etaS, label } = hours.get(i) ?? {};
    return etaS === undefined ? {} : { t: clockText(startS + etaS), tLock: true, ...(label && { tl: label }) };
  };
  return {
    rid,
    name,
    points: points.map((point, i) => ({
      name: point.name,
      ...latLonOf(theatre, point),
      alt: point.altM,
      altRef: point.altRef,
      pid: idOf(seed, `${rid} ${i}`),
      ...(i > 0 && point.speedKmh > 0 && { gs: Math.round(point.speedKmh) }),
      ...hourOf(i),
    })),
    flight: null,
    theatre,
    missionDate: date,
  };
}

function flightOf({ theatre, date, startS }, flight, points, rid, fcId) {
  const { name, side, base, units } = flight,
    start = startOf(flight),
    times = packedTimes(points, startS),
    parked = base && start !== 'air' && start !== 'ground';
  return {
    fcId,
    name,
    coalition: side,
    route: { points: plainRoute(points), missionDate: date, ...(times && { times }) },
    ...(rid && { routeLink: { rid, name } }),
    base: parked ? base.id : null,
    baseTh: parked ? theatre : '',
    start,
    units: units.map(unitOf),
  };
}

/** An aircraft that Mission Plan does not know has no type there: with one, it would drop the whole flight. */
function unitOf({ name, type, known, callsign, rawCallsign, onboard, livery, radios, payload, properties, stand }) {
  const text = (channels) => Object.fromEntries(Object.entries(channels).map(([n, mhz]) => [n, mhz.toFixed(3)]));
  return {
    type: known ? type : '',
    name,
    callsign,
    csRaw: rawCallsign,
    onboard,
    livery,
    radios: known ? Object.fromEntries(Object.entries(radios).map(([radio, channels]) => [radio, text(channels)])) : {},
    loadout: null,
    ...(known && payload && { payloadIn: payload }),
    ...(known && properties && { addPropIn: properties }),
    stand: stand?.number ?? null,
    folded: false,
  };
}

// ---------------------------------------------------------------- briefing

/** Nothing for a section that this mission has not. */
const textOf = ({ sections }, id, keep = () => true) =>
  sections
    .filter((s) => s.id === id)
    .flatMap(({ lines }) => lines.filter(keep))
    .map((line) => line.text);

/**
 * The short form of the Briefing Generator, which has two lists of sentences: the situation and the mission. The long form also shows what
 * each flight does, from `phases`: there, each has its lines, however many they are; it opens on `cover`, and has the channels of each
 * aircraft. What is not said here takes its usual value there: the operation, the squadrons and the names of the crews, that no mission
 * knows, and the classification.
 */
function briefingKey(picture, briefing, words, { radio, maps, corrections }) {
  const { title } = briefing,
    { date, startS } = picture,
    read = readableBriefingOf(picture, words.lang, corrections);
  return {
    meta: { operation: '', mission: title, date, time: clockText(startS).slice(0, 5), format: 'simple' },
    cover: {
      title: picture.title,
      narrative: ['context', 'situation'].flatMap((id) => textOf(read, id)).join('\n'),
      ...(maps.cover && { mapImage: maps.cover }),
    },
    sitac: {
      date: date.split('-').reverse().join('-'),
      points: [...['context', 'situation', 'enemy', 'weather'].flatMap((id) => textOf(read, id)), ...typedElsewhere(read)],
      metar: metarOf({ ...picture, weather: picture.onBase }),
      ...(maps.sitac && { mapImage: maps.sitac }),
    },
    mission: {
      objectives: ['objective', 'team', 'execution', 'timings'].flatMap((id) => textOf(read, id)),
      farp: fieldsOf(picture),
      threats: threatCells(picture, words, textOf(briefing, 'enemy', isUntold)),
      targets: targetsOf(picture, words, picture.objective && theObjective(words, picture.objective)),
    },
    phases: picture.flights.map((flight) => phaseOf(picture, briefing, words, flight)),
    radioPlan: radio.plan,
  };
}

const isWind = ({ key }) => key.includes('.flights.wind.');
/** Mission Plan makes its own table of the flights and of the frequencies: a line there is what somebody corrected, or the wind. */
const typedElsewhere = (briefing) =>
  ['flights', 'frequencies'].flatMap((id) => textOf(briefing, id, (line) => line.corrected || isWind(line)));

/** What the briefing says in the place of the threats, when the players are told nothing of them. */
const isUntold = ({ key }) => key.endsWith('.enemy.unknown');

/** The four boxes of the threats. Armour is that of the objective, and of everything else when everything is told. */
function threatCells(picture, words, [untold = '']) {
  const { intel, objective, threats, seen } = picture,
    all = [...(objective?.defences ?? []), ...threats.map((t) => t.system)],
    unique = [...new Map(all.map((s) => [s.id, s])).values()];
  const cell = (...kinds) =>
    unique
      .filter((s) => kinds.includes(s.kind))
      .map((system) => {
        const label = labelIn(system, words.lang);
        return words.typeset(system.fireM ? `${label} (${words.distance(system.fireM)})` : label);
      })
      .join(', ');
  const radars = cell('radar'),
    note = intel === 'none' ? untold : radars && radarsText(unique, words);
  const { types } = loadTables().vehicles,
    ground = [...new Set([...(objective?.types ?? []), ...seen.flatMap((g) => g.types)])],
    ofFamily = (family) => ground.filter((t) => types[t]?.family === family).map((t) => types[t].name?.[words.lang] ?? t);
  return {
    tanks: ofFamily('tank').join(', '),
    apc: ofFamily('carrier').join(', '),
    aaa: cell('guns'),
    sam: cell('site', 'shoulder', 'ship'),
    note: words.typeset(note),
  };
}

const radarsText = (systems, words) =>
  words.list(systems.filter((s) => s.kind === 'radar').map(({ label }) => words.say('enemy.sees', { label })));

function phaseOf(picture, briefing, words, flight) {
  const { objective } = picture,
    { name, task, units, base, pad, route } = flight,
    legs = legsOf(route),
    leader = (groups) => groups.find((group) => group.includes(flight))[0].id;
  const mine = (section, id) => textOf(briefing, section, (line) => `${line.key}.`.includes(`.${section}.${id}.`));
  // the order as the briefing gives it: once somebody has taken it away, nothing here says it in other words
  const [order] = objective && legs?.target ? mine('objective', 'order') : [],
    the = order && theObjective(words, objective);
  return {
    title: order ? words.say(objective.ours ? 'work.protect' : 'work.strike', { the }) : (words.text('tasks', task) ?? ''),
    objective: order ?? (mine('team', flight.id).length ? aimText(picture, words, flight) : ''),
    execution: mine('execution', leader(together(picture.flights))).map((text) => ({ text, subtasks: [] })),
    flightPlan: route.map((p) => p.name).join(' – '),
    threatLevel: threatLevel(picture, flight),
    notes: [
      ...mine('team', flight.id),
      ...mine('flights', flight.id),
      ...mine('timings', leader(togetherInTime(picture.flights, words))),
      ...crewText(words, units),
    ].join(' '),
    images: [],
    // no squadron is known; whoever chooses « guest » there finds the rest of the card filled in
    squadron: '',
    guestSquadron: { name: '', subgroup: name, aircraft: units[0].type },
    aircraft: units[0].type,
    subgroup: name,
    count: String(units.length),
    departure: base?.name ?? pad ?? '',
  };
}

/** What a flight that does not go for the objective is there for: its own target, the flight that it serves, or what its role says. */
function aimText({ team }, words, { id }) {
  const member = team.members.find((one) => one.id === id),
    { target, served, role } = member;
  if (target) {
    const at = target.place.mgrs ? words.say('at', { mgrs: target.place.mgrs }) : '',
      order = words.ofThing(target.thing, 'order', { system: target.system });
    return words.typeset(words.say('objective.order', { order, at }));
  }
  if (!served) return words.typeset(targetText(words, member));
  const text = words.say(`team.serves.${role}`, { flight: served.name });
  return words.typeset(`${text[0].toUpperCase()}${text.slice(1)}.`);
}

/** « Indicatifs : Enfield 11 (41) et Enfield 12 (42). »: who sits there, by what the mission knows of him. */
function crewText(words, units) {
  const seats = units.filter(({ callsign }) => callsign).map(({ callsign, onboard }) => (onboard ? `${callsign} (${onboard})` : callsign));
  return seats.length ? [words.typeset(words.say('work.crew', { list: words.list(seats) }))] : [];
}

/** `low` without a known threat on the way, `high` when a missile reaches the route from afar. Untold, it is neither. */
function threatLevel({ intel, objective, threats }, { route }) {
  if (intel === 'none') return 'moderate';
  const all = [
    ...(objective?.defences ?? []).map((system) => ({ system, places: [objective.place] })),
    ...threats,
  ];
  const met = all.filter(({ system, places }) => places.some((place) => passesAtM(route, place) < system.fireM));
  if (!met.length) return 'low';
  return met.some(({ system }) => ['site', 'ship'].includes(system.kind) && system.fireM > FAR_M) ? 'high' : 'moderate';
}
