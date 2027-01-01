/**
 * Places, as a person says them: « Aleppo », « 12 km north of Aleppo », « the objective ». A model that had to give metres would make
 * them up; here it names a place, and the map says where that is. No DOM, so that it runs in Node too.
 *
 * @typedef {{ place: string, towards?: string | number, km?: number, onRoad?: boolean }} Said  `towards`: « NE », or degrees
 * @typedef {{ name: string, kind: string, x: number, y: number, id?: number }} Place  `kind`: 'town', 'landmark', 'airfield', 'group',
 *   'target' or 'zone'
 */
import { distance, headingTo, offset } from '../../core/geo.js';
import { hasGround } from '../../core/ground.js';
import { fields } from '../../core/ops/define.js';
import { Refusal } from '../../core/refusal.js';
import { groups, zones } from '../../core/views.js';
import { nearestPlace } from '../../engine/place.js';
import { isTown } from '../../export/picture.js';
import { fromLatLon, hasProjection } from '../../export/projection.js';
import { rank } from '../search.js';
import { objectiveOf } from '../titles.js';

/** How a place is said, for who writes the input of a tool. */
export const PLACE_HELP = '`{ place, towards?, km?, onRoad? }`: a town, an airfield, "objective", "group 12", "target 3" or "35.48, 35.95" '
  + '(latitude, longitude), and if need be a distance from it, as `{ "place": "Aleppo", "towards": "N", "km": 12 }`; `onRoad: true` '
  + 'takes the nearest road from there';
export const SAID_PLACE = fields({ place: { type: 'string', minLength: 1 }, 'towards?': { type: ['string', 'number'] },
  'km?': { type: 'number', minimum: 0, maximum: 1000 }, 'onRoad?': { type: 'boolean' } });

const M_PER_KM = 1000;
const MOST_FOUND = 8;
/** A town and its airfield have one name: nobody who says « near Aleppo » has to choose between them. */
const SAME_PLACE_M = 25000;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const IN_FULL = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
const RE_THING = /^(group|target|zone)[ :#]+(.+)$/i;
const RE_LAT_LON = /^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/;

/** Degrees from « NE », « north-east » or 45; undefined when it says nothing. */
export function headingOf(towards) {
  if (typeof towards === 'number') return towards;
  const word = String(towards ?? '').trim(), at = COMPASS.indexOf(word.toUpperCase().replace('O', 'W'));
  if (at >= 0) return at * 45;
  const full = IN_FULL[word.toLowerCase().replace(/[\s-]/g, '')];
  if (full !== undefined) return full;
  return word !== '' && Number.isFinite(Number(word)) ? Number(word) : undefined;
}

/** « NE » from 47 degrees. @param {number} deg */
export const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/**
 * The places that answer to a name, the best first: towns and airfields of the map, then the things of the mission.
 * @param {{ state: object, terrain: object | null, language: 'fr' | 'en' }} where
 * @returns {(Place & { rank: number })[]}
 */
export function findPlaces({ state, terrain, language }, name) {
  const towns = (terrain?.towns ?? []).map((town) => ({ kind: isTown(town) ? 'town' : 'landmark', ...town }));
  const airfields = (terrain?.airfields ?? []).map(({ id, name: called, x, y }) => ({ kind: 'airfield', id, name: called, x, y }));
  const thing = (kind) => ({ id, name: called, x, y }) => ({ kind, id, name: called, x, y });
  const all = [...towns, ...airfields, ...groups(state).map(thing('group')), ...zones(state).map(thing('zone'))];
  const ranks = rank(name, all.map((one) => one.name), language);
  return all.map((one, i) => ({ ...one, rank: ranks[i] })).filter((one) => one.rank < Infinity)
    .sort((a, b) => a.rank - b.rank || a.name.length - b.name.length).slice(0, MOST_FOUND);
}

/**
 * Where a name is. Refused: PLACE_NOT_FOUND, with what looks like it; PLACE_NOT_SURE, when several places far from each other answer as
 * well; NO_OBJECTIVE.
 * @returns {Place}
 */
export function placeNamed(where, name) {
  const { state } = where, text = name.trim();
  if (/^(the )?objective$/i.test(text)) {
    const objective = objectiveOf(state);
    if (!objective) throw new Refusal('NO_OBJECTIVE');
    where.aims?.push('objective', `${objective.ref.kind} ${objective.ref.id}`);
    return { name: 'objective', kind: objective.ref.kind, id: objective.ref.id, x: objective.x, y: objective.y };
  }
  const [, kind, which] = RE_THING.exec(text) ?? [];
  if (kind) {
    const thing = thingNamed(state, kind.toLowerCase(), which.replace(/^["'«“]\s*|\s*["'»”]$/g, ''));
    where.aims?.push(`${thing.kind} ${thing.id}`);
    return thing;
  }
  const [, lat, lon] = RE_LAT_LON.exec(text) ?? [];
  if (lat !== undefined && hasProjection(state.theatre)) {
    return { name: text, kind: 'town', ...fromLatLon(state.theatre, { lat: Number(lat), lon: Number(lon) }) };
  }
  const found = findPlaces(where, text), [best] = found;
  if (!best) throw new Refusal('PLACE_NOT_FOUND', { place: text });
  const exact = found.filter((one) => one.name.toLowerCase() === text.toLowerCase());
  const rivals = (exact.length ? exact : found.filter((one) => one.rank === best.rank)).filter((one) => distance(one, best) > SAME_PLACE_M);
  const chosen = exact[0] ?? best;
  if (rivals.length && (!exact.length || exact.length > 1))
    throw new Refusal('PLACE_NOT_SURE', { place: text, found: [chosen, ...rivals].map((one) => told(where, one)) });
  if (['group', 'zone'].includes(chosen.kind)) where.aims?.push(`${chosen.kind} ${chosen.id}`);
  return chosen;
}

function thingNamed(state, kind, which) {
  const all = { group: () => groups(state), zone: () => zones(state), target: () => state.meta.targets }[kind]();
  const found = all.find((one) => one.id === Number(which)) ?? all.find((one) => one.name === which);
  if (!found) throw new Refusal('NOT_FOUND', { kind, name: which });
  return { kind, id: found.id, name: found.name ?? `${kind} ${found.id}`, x: found.x, y: found.y };
}

/** The point that is meant, in metres. @param {Said | { x: number, y: number }} said */
export function pointOf(where, said) {
  if (said.place === undefined) return { x: said.x, y: said.y };
  const from = placeNamed(where, String(said.place)), { km = 0 } = said, headingDeg = headingOf(said.towards);
  if (km && headingDeg === undefined) throw new Refusal('BAD_VALUE', { field: 'towards', allowed: COMPASS });
  const spot = km ? offset(from, headingDeg, km * M_PER_KM) : from, { x, y } = said.onRoad ? roadAt(where, spot, said) : spot;
  return { x: Math.round(x), y: Math.round(y) };
}

/** Further than that, it would be another place. */
const ROAD_WITHIN_M = 10000;

/** The nearest road, which is no track. Refused: NO_ROAD_NEAR. */
function roadAt({ terrain }, spot, { place }) {
  const road = hasGround(terrain) && terrain.roads.nearest(spot, ROAD_WITHIN_M, { tracks: false });
  if (!road) throw new Refusal('NO_ROAD_NEAR', { place });
  return road;
}

const SAID = ['place', 'towards', 'km', 'onRoad'];
const isSaid = (value) => typeof value.place === 'string'
  && Object.keys(value).every((key) => SAID.includes(key));

/** The input of an operation with every `{ place, towards, km }` in it turned into metres. */
export function withPoints(where, value) {
  if (Array.isArray(value)) return value.map((item) => withPoints(where, item));
  if (typeof value !== 'object' || value === null) return value;
  if (isSaid(value)) return pointOf(where, value);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withPoints(where, item)]));
}

/** A town says more than a helipad that is nearer; past that, an airfield is better than nothing. */
const TOWN_WITHIN_M = 20000;

/** What one names to say where a point is: `{ name, distanceM, headingDeg }`, or null where no place is known. */
export function landmarkOf(terrain, point) {
  const { towns = [], airfields = [] } = terrain ?? {}, town = nearestPlace({ towns, airfields: [] }, point);
  return town && town.distanceM <= TOWN_WITHIN_M ? town : nearestPlace({ towns, airfields }, point);
}

/** « 12 km NE of Aleppo », or nothing where no place is known. */
export function whereabouts(terrain, point) {
  const near = landmarkOf(terrain, point);
  if (!near) return undefined;
  const km = Math.round(near.distanceM / 100) / 10;
  return km < 1 ? `at ${near.name}` : `${km} km ${compass(near.headingDeg)} of ${near.name}`;
}

/** A place as a model reads it. */
export const told = ({ terrain }, { kind, id, name, x, y }) => ({ name, kind, ...(id !== undefined && { id }),
  x: Math.round(x), y: Math.round(y), ...(kind !== 'town' && kind !== 'airfield' && { where: whereabouts(terrain, { x, y }) }) });

const AROUND_KM = 15;

/** What is at a point and around it: the ground, the road, the airfields, the groups of the mission. */
export function spotReport({ state, terrain }, point, aroundKm = AROUND_KM) {
  const radiusM = aroundKm * M_PER_KM;
  const near = (all) => all.map((one) => ({ ...one, distanceM: distance(point, one) })).filter((one) => one.distanceM <= radiusM)
    .sort((a, b) => a.distanceM - b.distanceM).slice(0, MOST_FOUND);
  const way = (one) => ({ km: Math.round(one.distanceM / 100) / 10, towards: compass(headingTo(point, one)) });
  const road = hasGround(terrain) ? terrain.roads.nearest(point) : null;
  return { x: Math.round(point.x), y: Math.round(point.y), where: whereabouts(terrain, point),
    ...(terrain && { ground: terrain.ground(point) }),
    ...(hasGround(terrain) && { slopeDeg: terrain.slopeDeg(point), altitudeM: round(terrain.altitudeM(point)),
      nearestRoadM: road ? Math.round(road.distanceM) : null }),
    airfields: near(terrain?.airfields ?? []).map((one) => ({ id: one.id, name: one.name, ...way(one) })),
    groups: near(groups(state)).map((one) => ({ id: one.id, name: one.name, side: one.side, ...way(one) })) };
}

const round = (value) => (value === null ? null : Math.round(value));

/** How far something is from a place: `{ km, towards }`. */
export const awayFrom = (place, spot) => ({ km: Math.round(distance(place, spot) / 100) / 10, towards: compass(headingTo(place, spot)) });

/** How far it is from one place to another, straight and by the roads that DCS drives its columns on. */
export function wayReport({ terrain }, from, to) {
  const straightKm = Math.round(distance(from, to) / 100) / 10, towards = compass(headingTo(from, to));
  if (!hasGround(terrain)) return { straightKm, towards, byRoadKm: null, why: 'the roads of this map are not known' };
  const path = terrain.roads.path(from, to, { longestM: Math.max(20000, distance(from, to) * 4) });
  return { straightKm, towards, byRoadKm: path && Math.round((path.lengthM + path.offRoadM[0] + path.offRoadM[1]) / 100) / 10,
    ...(!path && { why: 'no road goes from one to the other' }) };
}
