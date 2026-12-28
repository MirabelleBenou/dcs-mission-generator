/** The work file of DCS Mission Plan, `dcs-mission-plan-work-v1`: the briefing filled in, the flights, their routes, the map layer. */
import { loadTables } from '../core/tables.js';
import { briefingOf, levelWarnings, readableBriefingOf, theObjective, typedTexts } from './briefing.js';
import { metarOf } from './briefing_weather.js';
import { idOf } from './dice.js';
import { latLonOf, layersKey, requireProjection } from './layers.js';
import { flightWarnings, packedRoute, startOf } from './packages.js';
import { pictureOf } from './picture.js';
import { legsOf, passesAtM, together } from './legs.js';
import { togetherInTime } from './briefing_flights.js';
import { clockText, wordsOf } from './words.js';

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
 * @param {{ lang?: 'fr' | 'en', seed?: string, createdAt?: string } & import('./picture.js').PictureOptions} [options]  `seed` makes the
 *   ids, `createdAt` is an ISO date, left out when it is not given
 * @returns {{ file: object, warnings: import('./picture.js').Warning[] }}
 */
export function exportWork(state, { lang = 'fr', seed = '', createdAt, ...options } = {}) {
  requireProjection(state.theatre);
  const { picture, warnings, namesIn } = pictureOf(state, options),
    words = wordsOf(lang),
    briefing = briefingOf(picture, lang, state.meta.briefing),
    { theatre } = picture;
  const { routes, flights, warnings: limits } = flightKeys(picture, seed);
  const keys = {
    mp_theatre_v1: { theatre },
    briefing_state_v2: briefingKey(picture, briefing, words, { seed, corrections: state.meta.briefing }),
    route_layers_v1: layersKey(state, picture, words, seed),
    ...(flights.length && {
      flight_set_v1: { format: 'dcs-flight-set-v1', theatre, flights },
      route_set_v1: { format: 'dcs-route-set-v1', active: 0, routes },
    }),
  };
  const file = {
    format: FORMAT,
    ...(createdAt && { createdAt }),
    version: 'Mission Generator',
    theatre,
    keys: Object.fromEntries(Object.entries(keys).map(([key, value]) => [key, JSON.stringify(value)])),
  };
  const typed = typedTexts(briefing);
  return { file, warnings: [...warnings, ...limits, ...namesIn(typed), ...levelWarnings(state, picture, typed)] };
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

/**
 * A route of the Route Planner. One fixed hour is enough: it works out the others from the speeds. That of the target, else that of the
 * first point on the way: whoever waits on the ground is there from the start of the mission, and that is not when he leaves.
 */
function routeOf({ theatre, date, startS }, { name }, points, rid, seed) {
  const target = points.findIndex((p) => p.isTarget),
    timed = target > 0 && points[target].etaS ? target : Math.max(0, points.findIndex((p, i) => i > 0 && p.etaS > 0));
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
      ...(i === timed && { t: clockText(startS + point.etaS), tLock: true }),
      ...(i === target && { tl: 'TGT' }),
    })),
    flight: null,
    theatre,
    missionDate: date,
  };
}

function flightOf({ theatre, date }, flight, points, rid, fcId) {
  const { name, side, base, units } = flight,
    start = startOf(flight),
    parked = base && start !== 'air' && start !== 'ground';
  return {
    fcId,
    name,
    coalition: side,
    route: { points: packedRoute(flight, points), missionDate: date },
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
 * each flight does, from `phases`: there, each has its lines, however many they are. What is not said here takes its usual value there.
 */
function briefingKey(picture, briefing, words, { seed, corrections }) {
  const { title } = briefing,
    { date, startS } = picture,
    read = readableBriefingOf(picture, words.lang, corrections);
  return {
    meta: { operation: '', mission: title, date, time: clockText(startS).slice(0, 5), format: 'simple' },
    sitac: {
      date: date.split('-').reverse().join('-'),
      points: [...['context', 'situation', 'enemy', 'weather'].flatMap((id) => textOf(read, id)), ...typedElsewhere(read)],
      metar: metarOf({ ...picture, weather: picture.onBase }),
    },
    mission: {
      objectives: ['objective', 'team', 'execution', 'timings'].flatMap((id) => textOf(read, id)),
      farp: fieldsOf(picture),
      threats: threatCells(picture, words, textOf(briefing, 'enemy', isUntold)),
      targets: targetsOf(picture, words),
    },
    phases: picture.flights.map((flight) => phaseOf(picture, briefing, words, flight)),
    radioPlan: {
      items: picture.flights
        .filter((f) => f.frequencyMhz)
        .map(({ name, frequencyMhz, modulation }, i) => ({
          id: idOf(seed, `radio ${i}`),
          label: name,
          frequency: frequencyMhz.toFixed(3),
          modulation,
          showOnOverview: i < 6,
        })),
      aircraftPlans: [],
    },
  };
}

const isWind = ({ key }) => key.includes('.flights.wind.');
/** Mission Plan makes its own table of the flights and of the frequencies: a line there is what somebody corrected, or the wind. */
const typedElsewhere = (briefing) =>
  ['flights', 'frequencies'].flatMap((id) => textOf(briefing, id, (line) => line.corrected || isWind(line)));

/** The bases and the pads that the flights leave from or land on. */
function fieldsOf({ flights }) {
  const named = (names) => [...new Set(names.filter(Boolean))],
    bases = named(flights.flatMap((f) => [f.base?.name, f.landsAt?.name])),
    pads = named(flights.flatMap((f) => [f.pad, f.landsOnPad]));
  return [
    ...bases.map((name) => ({ icao: '', name, isFarp: false, rwy: '', atc: true })),
    ...pads.map((name) => ({ icao: '', name, isFarp: true, rwy: '', atc: false })),
  ];
}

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
      .map(({ label, fireM }) => words.typeset(fireM ? `${label} (${words.distance(fireM)})` : label))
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
    sam: cell('site', 'shoulder'),
    note: words.typeset(note),
  };
}

const radarsText = (systems, words) =>
  words.list(systems.filter((s) => s.kind === 'radar').map(({ label }) => words.say('enemy.sees', { label })));

const ARTICLE = /^(l’|l[ea]s? |the )/;

function targetsOf({ objective, intel }, words) {
  if (!objective) return [];
  const { place, radiusM, ours } = objective,
    nature = theObjective(words, objective).replace(ARTICLE, ''),
    within = words.say('work.within', { radius: words.distance(radiusM) });
  const remark = ours || intel === 'exact' ? '' : intel === 'none' ? within : words.say('work.precision');
  return [{ num: 'T1', nature: nature[0].toUpperCase() + nature.slice(1), position: place.mgrs ?? '', remark: words.typeset(remark) }];
}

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
    objective: order ?? '',
    execution: mine('execution', leader(together(picture.flights))).map((text) => ({ text, subtasks: [] })),
    flightPlan: route.map((p) => p.name).join(' – '),
    threatLevel: threatLevel(picture, flight),
    notes: [
      ...mine('team', flight.id),
      ...mine('flights', flight.id),
      ...mine('timings', leader(togetherInTime(picture.flights, words))),
    ].join(' '),
    images: [],
    squadron: '',
    aircraft: units[0].type,
    subgroup: name,
    count: String(units.length),
    departure: base?.name ?? pad ?? '',
  };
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
  return met.some(({ system }) => system.kind === 'site' && system.fireM > FAR_M) ? 'high' : 'moderate';
}
