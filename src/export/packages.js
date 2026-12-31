/** The flights of the players, for HQ, the Flight Configurator and Mission Map: `dcs-flight-package-v2`, all in one or one for each. */
import { briefingOf, typedTexts } from './briefing.js';
import { latLonOf, requireProjection } from './layers.js';
import { packedSupport } from './support.js';
import { targetIn } from './legs.js';
import { pictureOf } from './picture.js';
import { clockText, wordsOf } from './words.js';

const FORMAT = 'dcs-flight-package-v2';
const KMH = 3.6;
/** The label of the hour over the target: the one that Mission Plan keeps, and shows as « TOT ». */
const TARGET = 'TGT';
/** What a package says of a start that it has no word for. */
const STARTS = { runway: 'parkingHot', groundHot: 'ground' };
const ON_STAND = {
  parking: { type: 'TakeOffParking', action: 'From Parking Area' },
  parkingHot: { type: 'TakeOffParkingHot', action: 'From Parking Area Hot' },
};

/**
 * One package with all the flights, in the order of their letters.
 * @param {import('../core/state.js').State} state
 * @param {{ lang?: 'fr' | 'en', createdAt?: string } & import('./picture.js').PictureOptions} [options]  `lang`: of the table of the
 *   flights that work together; `createdAt`: an ISO date, left out when it is not given
 * @returns {{ file: object | null, warnings: import('./picture.js').Warning[] }}  no file without a flight
 */
export function exportPackage(state, options) {
  const { flights, packageOf, warnings } = packing(state, options);
  return { file: flights.length ? packageOf(flights) : null, warnings };
}

/**
 * The same, one package for each flight.
 * @param {import('../core/state.js').State} state
 * @param {Parameters<typeof exportPackage>[1]} [options]
 * @returns {{ files: { flight: string, file: object }[], warnings: import('./picture.js').Warning[] }}
 */
export function exportPackages(state, options) {
  const { flights, packageOf, warnings } = packing(state, options);
  return { files: flights.map((flight) => ({ flight: flight.name, file: packageOf([flight]) })), warnings };
}

function packing(state, { lang = 'fr', createdAt, ...options } = {}) {
  requireProjection(state.theatre);
  const { picture, warnings, namesIn } = pictureOf(state, options),
    { theatre, date, flights, startS } = picture;
  const table = briefingOf(picture, lang, state.meta.briefing).sections.find(({ id }) => id === 'team'),
    team = picture.team && table && packedTeam(picture, table),
    support = packedSupport(picture, wordsOf(lang), (place) => latLonOf(theatre, place));
  const packageOf = (some) => ({
    format: FORMAT,
    ...(createdAt && { createdAt }),
    createdBy: 'Mission Generator',
    theatre,
    missionDate: date,
    flights: some.map((flight) => packedFlight(flight, startS)),
    ...(team && { team }),
    ...(support.length && { support }),
  });
  const typed = typedTexts({ title: '', sections: table ? [table] : [] });
  return { flights, packageOf, warnings: [...warnings, ...flights.flatMap(flightWarnings), ...namesIn(typed)] };
}

/** Who does what: the same table with each flight, so that its leader knows what the others do. The readers of today pass over it. */
function packedTeam({ team: { atS, commonMhz, isOld, members }, startS }, { title, lines }) {
  const hour = (seconds) => (seconds === null ? null : clockText(startS + seconds)),
    hoursOf = (m) => ({
      startUp: hour(m.startS),
      takeOff: hour(m.takeOffS),
      onStation: hour(m.onStationS),
      until: hour(m.untilS),
      overObjective: hour(m.atS),
    });
  // a flight whose line somebody took away is not in the table
  const lineOf = ({ id }) => lines.find(({ key }) => key.endsWith(`.team.${id}`));
  const flights = members.filter(lineOf).map((member) => ({
    groupName: member.name,
    aircraft: member.models,
    role: member.role,
    crew: member.crew,
    ...(member.served && { serves: member.served.name }),
    airdrome: member.base?.name ?? null,
    ...(!member.isOld && hoursOf(member)),
    frequency: member.frequencyMhz,
    modulation: member.modulation,
    text: lineOf(member).text,
  }));
  return flights.length ? { title, hour: isOld ? null : hour(atS), commonFrequency: commonMhz, flights } : null;
}

/** What Mission Plan cannot take of a flight. */
export function flightWarnings({ id, name, start, units, ownChannels, frequencyMhz, modulation }) {
  const refs = [{ kind: 'group', id }],
    unknown = [...new Set(units.filter((u) => !u.known).map((u) => u.type))];
  const lost = (code, radio, channels) => (channels.length ? [{ code, params: { flight: name, radio, channels }, refs }] : []);
  return [
    ...(modulation === 'FM' && frequencyMhz ? [{ code: 'FREQUENCY_FM_LEFT', params: { flight: name, mhz: frequencyMhz }, refs }] : []),
    ...ownChannels.flatMap(({ radio, fm, named }) => [...lost('CHANNEL_FM_LEFT', radio, fm), ...lost('CHANNEL_NAME_LEFT', radio, named)]),
    ...unknown.map((type) => ({ code: 'TYPE_NOT_IN_MISSION_PLAN', params: { flight: name, type }, refs })),
    ...(start === 'runway' ? [{ code: 'RUNWAY_START', params: { flight: name }, refs }] : []),
  ];
}

/** How a flight starts, in the words of the package and of the work file; without a base it is on the ground, or in the air. */
export function startOf({ start, base }) {
  const said = STARTS[start] ?? start;
  return !base && said in ON_STAND ? 'ground' : said;
}

function packedFlight(flight, startS) {
  const { name, side, frequencyMhz, units, route } = flight,
    start = startOf(flight),
    times = packedTimes(route, startS);
  return {
    groupName: name,
    coalition: side,
    groupFrequency: frequencyMhz, // a number: HQ takes nothing else when it creates the group
    route: { points: packedRoute(flight), ...(times && { times }) },
    departure: departureOf(flight, start),
    units: units.map(packedUnit),
  };
}

const packedStand = (stand) => stand && { parking: stand.number, parking_id: stand.name, x: stand.x, y: stand.y };

/** Its own stands are all that the mission says of the base: HQ takes them when they are free. */
function departureOf({ base, route, units }, start) {
  if (!(start in ON_STAND)) return { start, airdromeId: null, airdrome: null, x: null, y: null, stands: [] };
  const stands = units.map((u) => u.stand).filter(Boolean),
    { x, y } = route[0];
  return { start, airdromeId: base.id, airdrome: base.name, x, y, stands: stands.map(packedStand) };
}

function packedUnit({ name, type, rawCallsign, livery, radios, payload, properties, onboard, stand }) {
  return {
    name,
    type,
    callsign: rawCallsign,
    liveryId: livery || null,
    radios: Object.entries(radios).map(([radio, channels]) => ({ radioIndex: Number(radio), channels })),
    payload,
    ...(onboard && { onboardNum: onboard }),
    stand: packedStand(stand),
    ...(properties && { AddPropAircraft: properties }),
  };
}

/** The points of a route as the Route Planner packs them, from 1, each of them a plain one; the last one lands. */
export const plainRoute = (points) => Object.fromEntries(points.map((point, i) => [i + 1, packedPoint(point)]));

/** The same for a mission: a flight on its base takes off at its first point. The copy that a work file keeps has only plain points. */
function packedRoute(flight) {
  const points = plainRoute(flight.route),
    start = startOf(flight);
  if (!(start in ON_STAND)) return points;
  const { id: airdromeId, name } = flight.base;
  return { ...points, 1: { ...points[1], ...ON_STAND[start], airdromeId, ...(name && { name }) } };
}

/**
 * The hours of a route that somebody set, by the place of their point: those that the mission holds, and that of the target, which has its
 * label. Without any, that of the first point on the way: Mission Plan works out the others from the speeds, and needs one. Never that of
 * the start: whoever waits on the ground is there from the start of the mission, and that is not when he leaves.
 * @param {import('./flights.js').RoutePoint[]} points
 * @returns {Map<number, { etaS: number, label?: string }>}
 */
export function setHours(points) {
  const target = targetIn(points),
    isSet = ({ etaS, isTimed }, i) => i > 0 && etaS > 0 && (isTimed || i === target);
  const first = points.findIndex(({ etaS }, i) => i > 0 && etaS > 0),
    hours = points.flatMap((point, i) => (isSet(point, i) ? [[i, { etaS: point.etaS, ...(i === target && { label: TARGET }) }]] : []));
  return new Map(hours.length || first < 0 ? hours : [[first, { etaS: points[first].etaS }]]);
}

/** `route.times`: only what was set, the readers work out the rest; null when nothing was. */
export function packedTimes(points, startS) {
  const times = [...setHours(points)].map(([i, { etaS, label }]) => [
    i + 1,
    { t: clockText(startS + etaS), fixed: 'locked', ...(label && { label }) },
  ]);
  return times.length ? Object.fromEntries(times) : null;
}

function packedPoint({ name, x, y, altM, altRef, speedKmh, baseId }) {
  return {
    type: 'Turning Point',
    action: 'Turning Point',
    x,
    y,
    alt: altM,
    alt_type: altRef === 'MSL' ? 'BARO' : 'RADIO',
    speed: speedKmh / KMH,
    name,
    ETA: 0,
    ETA_locked: false,
    speed_locked: true,
    formation_template: '',
    task: { id: 'ComboTask', params: { tasks: {} } },
    ...(baseId !== null && { type: 'Land', action: 'Landing', airdromeId: baseId }),
  };
}
