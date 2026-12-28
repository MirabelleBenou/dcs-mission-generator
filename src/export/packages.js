/** One flight package per player flight, for HQ, the Flight Configurator and Mission Map: `dcs-flight-package-v2`. */
import { briefingOf, typedTexts } from './briefing.js';
import { requireProjection } from './layers.js';
import { pictureOf } from './picture.js';
import { clockText } from './words.js';

const FORMAT = 'dcs-flight-package-v2';
const KMH = 3.6;
/** What a package says of a start that it has no word for. */
const STARTS = { runway: 'parkingHot', groundHot: 'ground' };
const ON_STAND = {
  parking: { type: 'TakeOffParking', action: 'From Parking Area' },
  parkingHot: { type: 'TakeOffParkingHot', action: 'From Parking Area Hot' },
};

/**
 * @param {import('../core/state.js').State} state
 * @param {{ lang?: 'fr' | 'en', createdAt?: string } & import('./picture.js').PictureOptions} [options]  `lang`: of the table of the
 *   flights that work together; `createdAt`: an ISO date, left out when it is not given
 * @returns {{ files: { flight: string, file: object }[], warnings: import('./picture.js').Warning[] }}
 */
export function exportPackages(state, { lang = 'fr', createdAt, ...options } = {}) {
  requireProjection(state.theatre);
  const { picture, warnings, namesIn } = pictureOf(state, options),
    { theatre, date, flights } = picture;
  const table = briefingOf(picture, lang, state.meta.briefing).sections.find(({ id }) => id === 'team'),
    team = picture.team && table && packedTeam(picture, table);
  const files = flights.map((flight) => ({
    flight: flight.name,
    file: {
      format: FORMAT,
      ...(createdAt && { createdAt }),
      createdBy: 'Mission Generator',
      theatre,
      missionDate: date,
      flights: [packedFlight(flight)],
      ...(team && { team }),
    },
  }));
  const typed = typedTexts({ title: '', sections: table ? [table] : [] });
  return { files, warnings: [...warnings, ...flights.flatMap(flightWarnings), ...namesIn(typed)] };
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
    airdrome: member.base?.name ?? null,
    ...(!member.isOld && hoursOf(member)),
    frequency: member.frequencyMhz,
    modulation: member.modulation,
    text: lineOf(member).text,
  }));
  return flights.length ? { title, hour: isOld ? null : hour(atS), commonFrequency: commonMhz, flights } : null;
}

/** What Mission Plan cannot take of a flight. */
export function flightWarnings({ id, name, start, units }) {
  const refs = [{ kind: 'group', id }],
    unknown = [...new Set(units.filter((u) => !u.known).map((u) => u.type))];
  return [
    ...unknown.map((type) => ({ code: 'TYPE_NOT_IN_MISSION_PLAN', params: { flight: name, type }, refs })),
    ...(start === 'runway' ? [{ code: 'RUNWAY_START', params: { flight: name }, refs }] : []),
  ];
}

/** How a flight starts, in the words of the package and of the work file; without a base it is on the ground, or in the air. */
export function startOf({ start, base }) {
  const said = STARTS[start] ?? start;
  return !base && said in ON_STAND ? 'ground' : said;
}

function packedFlight(flight) {
  const { name, side, frequencyMhz, units } = flight,
    start = startOf(flight);
  return {
    groupName: name,
    coalition: side,
    groupFrequency: frequencyMhz,
    route: { points: packedRoute(flight) },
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

/** The points of a route as the Route Planner packs them, from 1; the first one stands on its base, the last one lands. */
export function packedRoute(flight, points = flight.route) {
  const start = startOf(flight);
  return Object.fromEntries(
    points.map((point, i) => {
      const packed = packedPoint(point);
      if (i > 0 || !(start in ON_STAND)) return [i + 1, packed];
      const { id: airdromeId, name } = flight.base;
      Object.assign(packed, ON_STAND[start], { airdromeId, ...(name && { name }) });
      return [i + 1, packed];
    }),
  );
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
