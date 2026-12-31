/**
 * Between the metres of a DCS map, latitude and longitude, and MGRS. The parameters and the series (Krüger, transverse Mercator on WGS84)
 * are those of DCS Mission Plan (projection_block.py and the coordinates of build_route_planner.py): both programs name the same place.
 */

/** By theatre: central meridian (degrees), false easting and false northing (metres). From pydcs (LGPL-3.0), through Mission Plan; Iraq and
 * MarianaIslandsWWII, from dcs-retribution/pydcs (LGPL-3.0, commit 4d09061). */
export const PROJECTIONS = {
  Afghanistan: [63, -300150.0, -3759657.0],
  Caucasus: [33, -99516.9999999732, -4998114.999999984],
  Falklands: [-57, 147639.99999997593, 5815417.000000032],
  GermanyCW: [21, 35427.619999985734, -6061633.128000011],
  Iraq: [45, 72290.00000004497, -3680057.0],
  Kola: [21, -62702.00000000087, -7543624.999999979],
  MarianaIslands: [147, 238417.99999989968, -1491840.000000048],
  MarianaIslandsWWII: [147, 238417.99999989968, -1491840.000000048],
  Nevada: [-117, -193996.80999964548, -4410028.063999966],
  Normandy: [-3, -195526.00000000204, -5484812.999999951],
  PersianGulf: [57, 75755.99999999645, -2894933.0000000377],
  SinaiMap: [33, 169221.9999999585, -3325312.9999999693],
  Syria: [39, 282801.00000003993, -3879865.9999999935],
  TheChannel: [3, 99376.00000000288, -5636889.00000001],
};

const RADIANS = Math.PI / 180;
const FLATTENING = 1 / 298.257223563;
const N = FLATTENING / (2 - FLATTENING);
const [N2, N3, N4] = [N ** 2, N ** 3, N ** 4];
/** Metres per radian along the meridian, with the scale of 0.9996 that UTM and DCS share. */
const RADIUS = 0.9996 * (6378137 / (1 + N)) * (1 + N2 / 4 + N4 / 64);
const ECCENTRICITY = (2 * Math.sqrt(N)) / (1 + N);
const ALPHA = [
  N / 2 - (2 * N2) / 3 + (5 * N3) / 16 + (41 * N4) / 180,
  (13 * N2) / 48 - (3 * N3) / 5 + (557 * N4) / 1440,
  (61 * N3) / 240 - (103 * N4) / 140,
  (49561 * N4) / 161280,
];
const BETA = [
  N / 2 - (2 * N2) / 3 + (37 * N3) / 96 - N4 / 360,
  N2 / 48 + N3 / 15 - (437 * N4) / 1440,
  (17 * N3) / 480 - (37 * N4) / 840,
  (4397 * N4) / 161280,
];
const DELTA = [
  2 * N - (2 * N2) / 3 - 2 * N3 + (116 * N4) / 45,
  (7 * N2) / 3 - (8 * N3) / 5 - (227 * N4) / 45,
  (56 * N3) / 15 - (136 * N4) / 35,
  (4279 * N4) / 630,
];

const wrapped = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** Degrees to metres north of the equator and east of a meridian. */
function forward({ lat, lon }, meridian) {
  const sine = Math.sin(lat * RADIANS),
    away = wrapped(lon - meridian) * RADIANS,
    t = Math.sinh(Math.atanh(sine) - ECCENTRICITY * Math.atanh(ECCENTRICITY * sine)),
    xi = Math.atan2(t, Math.cos(away)),
    eta = Math.atanh(Math.sin(away) / Math.sqrt(1 + t * t));
  const sum = (start, term) => ALPHA.reduce((total, a, i) => total + a * term(2 * (i + 1)), start);
  return {
    north: RADIUS * sum(xi, (k) => Math.sin(k * xi) * Math.cosh(k * eta)),
    east: RADIUS * sum(eta, (k) => Math.cos(k * xi) * Math.sinh(k * eta)),
  };
}

/** The other way. */
function inverse({ north, east }, meridian) {
  const xi = north / RADIUS,
    eta = east / RADIUS;
  const less = (start, term) => BETA.reduce((total, b, i) => total - b * term(2 * (i + 1)), start);
  const xi1 = less(xi, (k) => Math.sin(k * xi) * Math.cosh(k * eta)),
    eta1 = less(eta, (k) => Math.cos(k * xi) * Math.sinh(k * eta)),
    chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  const lat = DELTA.reduce((total, d, i) => total + d * Math.sin(2 * (i + 1) * chi), chi);
  return { lat: lat / RADIANS, lon: wrapped(meridian + Math.atan2(Math.sinh(eta1), Math.cos(xi1)) / RADIANS) };
}

/** Does the map have a known projection? Every map of DCS that we know has one. */
export function hasProjection(theatre) {
  return Object.hasOwn(PROJECTIONS, theatre);
}

/** @param {string} theatre @param {{ x: number, y: number }} point @returns {{ lat: number, lon: number }} degrees */
export function toLatLon(theatre, { x, y }) {
  const [meridian, falseEast, falseNorth] = PROJECTIONS[theatre];
  return inverse({ north: x - falseNorth, east: y - falseEast }, meridian);
}

/** @param {string} theatre @param {{ lat: number, lon: number }} place @returns {{ x: number, y: number }} metres of the map */
export function fromLatLon(theatre, place) {
  const [meridian, falseEast, falseNorth] = PROJECTIONS[theatre],
    { north, east } = forward(place, meridian);
  return { x: north + falseNorth, y: east + falseEast };
}

// ---------------------------------------------------------------- MGRS

const FALSE_EAST = 500000,
  SOUTH_NORTHING = 10000000;
const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
const COLUMNS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const ROWS = 'ABCDEFGHJKLMNPQRSTUV';
const KM = 1000,
  SQUARE = 100000;
/** A position at a whole metre must not fall in the square before because of the last digit of a double. */
const TOLERANCE = 1e-5;

/** The zone of a place; Norway and Svalbard have their own. */
function zoneOf({ lat, lon }) {
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) return 32;
  if (lat >= 72 && lat < 84 && lon >= 0 && lon < 42) return lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37;
  return Math.min(60, Math.floor((lon + 180) / 6) + 1);
}

const meridianOf = (zone) => zone * 6 - 183;

function toUtm(place) {
  const zone = zoneOf(place),
    { north, east } = forward(place, meridianOf(zone));
  return { zone, southern: place.lat < 0, east: east + FALSE_EAST, north: north + (place.lat < 0 ? SOUTH_NORTHING : 0) };
}

/** « 37S CV 45198 57865 »; with 2 digits, « 37S CV 45 57 »: the square of one kilometre. */
function nameOf({ zone, east, north }, lat, digits) {
  const [e, n] = [Math.floor(east + TOLERANCE), Math.floor(north + TOLERANCE)],
    band = BANDS[Math.min(19, Math.floor((lat + 80) / 8))];
  const column = COLUMNS[(((zone - 1) % 3) * 8 + Math.floor(e / SQUARE) - 1) % 24],
    row = ROWS[((zone % 2 ? 0 : 5) + Math.floor(n / SQUARE)) % 20];
  const part = (metres) => String(metres % SQUARE).padStart(5, '0').slice(0, digits);
  return `${String(zone).padStart(2, '0')}${band} ${column}${row} ${part(e)} ${part(n)}`;
}

/**
 * The MGRS name of a point, written as Mission Plan does.
 * @param {string} theatre
 * @param {{ x: number, y: number }} point
 * @param {number} [digits]  5 for a metre, 3 for a hundred, 2 for a kilometre
 */
export function mgrsOf(theatre, point, digits = 5) {
  const place = toLatLon(theatre, point);
  return nameOf(toUtm(place), place.lat, digits);
}

/** The square of one kilometre that a point is in: its name and its middle. Every point of the square gives the same answer. */
export function squareOf(theatre, point) {
  const place = toLatLon(theatre, point),
    utm = toUtm(place),
    middle = (metres) => Math.floor((metres + TOLERANCE) / KM) * KM + KM / 2;
  const north = middle(utm.north) - (utm.southern ? SOUTH_NORTHING : 0),
    centre = inverse({ north, east: middle(utm.east) - FALSE_EAST }, meridianOf(utm.zone));
  return { ...fromLatLon(theatre, centre), mgrs: nameOf(utm, place.lat, 2) };
}

/** The true heading of the way from a place to another one, both in degrees. */
export function headingFrom(from, to) {
  const [lat, next, east] = [from.lat, to.lat, to.lon - from.lon].map((deg) => (deg * Math.PI) / 180);
  const across = Math.sin(east) * Math.cos(next),
    ahead = Math.cos(lat) * Math.sin(next) - Math.sin(lat) * Math.cos(next) * Math.cos(east);
  return ((Math.atan2(across, ahead) * 180) / Math.PI + 360) % 360;
}
