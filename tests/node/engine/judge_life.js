/** What the life of the bases must never do, looked at in the mission itself: nothing here comes from the code that puts it. */
import { distance, normalDeg } from '../../../src/core/geo.js';
import { groups, rawGroup } from '../../../src/core/views.js';

const isFlight = ({ category }) => category === 'plane' || category === 'helicopter';
const FLIES = ['Planes', 'Helicopters'];
const FROM_DEPARTURE_M = 25;
const MOST = { light: 40, normal: 100, rich: 200 };
/** The aircraft of a base, half of them where the AI lands. */
const AIRCRAFT = { light: 4, normal: 8, rich: 16 };
const LANDINGS = ['Landing', 'LandingReFuAr'];
const SLACK_M = 0.02;

export const lifeOfMission = (state) => groups(state).filter(({ meta }) => meta?.source === 'life');

/** The flights that come down on an airfield, as the file itself says it: the words of our views are those of the code that is judged. */
export const landingOn = (state, airbaseId) => groups(state).filter(isFlight).filter(({ id }) => rawGroup(state, id).route.points.slice(1)
  .some((point) => LANDINGS.includes(point.action) && point.airdromeId === airbaseId));

/** Where a point is from another one that looks along a heading. */
function seenFrom({ x, y, headingDeg }, p) {
  const angle = headingDeg * Math.PI / 180, [north, east] = [p.x - x, p.y - y];
  return { ahead: north * Math.cos(angle) + east * Math.sin(angle), right: east * Math.cos(angle) - north * Math.sin(angle) };
}

const onRunway = ({ x, y, headingDeg, lengthM, widthM }, p) => {
  const { ahead, right } = seenFrom({ x, y, headingDeg }, p);
  return Math.abs(ahead) < lengthM / 2 && Math.abs(right) < widthM / 2;
};

/** In the box of a stand, whichever way it is turned. */
const isInBox = ({ lengthM, widthM, ...stand }, p) => distance(stand, p) <= Math.hypot(lengthM, widthM) / 2;

/**
 * @param {{ plain: object, lived: object, terrain: object, asked: { level: string, keepFree?: number }, tables: object }} what  `plain`:
 *   the same mission without it
 * @returns {string[]} what is wrong, in words; nothing when all is well
 */
export function judgeLife({ plain, lived, terrain, asked, tables }) {
  const pieces = lifeOfMission(lived), wrong = [], say = (piece, text) => wrong.push(`${piece.name} (${piece.units[0].type}) ${text}`);
  const all = groups(plain), leaving = all.filter((g) => isFlight(g) && g.route[0]?.type !== 'turningPoint').flatMap((g) => g.units);
  const fields = terrain.airfields, standsOf = (p) => fields.flatMap(({ stands }) => stands).filter((stand) => distance(stand, p) < 1);
  if (pieces.length > MOST[asked.level]) wrong.push(`${pieces.length} pieces`);
  const byId = new Map(pieces.map((piece) => [piece.id, piece])), taken = new Map();
  for (const piece of pieces) {
    const [unit] = piece.units, main = byId.get(piece.meta.set), flies = FLIES.includes(unit.kind);
    if (piece.category !== 'static') say(piece, 'is no static');
    if (!piece.hidden) say(piece, 'is on the F10 map');
    const near = leaving.find((one) => distance(one, unit) < FROM_DEPARTURE_M);
    if (near) say(piece, `is ${distance(near, unit).toFixed(1)} m from an aircraft that leaves`);
    const span = flies ? tables.aircraft.types[unit.type].sizeM[1] : 0;
    const isOn = (runway) => runway.lengthM && onRunway({ ...runway, widthM: runway.widthM + span }, unit);
    if (fields.some(({ runways }) => runways.some(isOn))) say(piece, 'is on a runway');
    if (piece.meta.role !== 'stands') continue;
    if (terrain.buildings.near(unit, 0).length) say(piece, 'is in a building');
    const [stand] = flies ? standsOf(unit) : main && FLIES.includes(main.units[0].kind) ? standsOf(main.units[0]) : [];
    if (flies) {
      if (!stand) say(piece, 'is on no stand');
      else if (stand.sheltered) say(piece, 'is under a shelter');
      else if (taken.has(stand.id + stand.name + stand.x)) say(piece, 'is on a stand that another has');
      else taken.set(stand.id + stand.name + stand.x, fields.find(({ stands }) => stands.includes(stand)).id);
    } else if (stand) {
      const { ahead, right } = seenFrom({ ...stand, headingDeg: normalDeg(main.units[0].headingDeg) }, unit);
      if (Math.abs(ahead) > stand.lengthM / 2 + SLACK_M || Math.abs(right) > stand.widthM / 2 + SLACK_M) say(piece, 'is out of its stand');
    } else {
      const yard = fields.flatMap(({ stands }) => stands).find((one) => !one.sheltered && isInBox(one, unit));
      if (yard) taken.set(yard.id + yard.name + yard.x, fields.find(({ stands }) => stands.includes(yard)).id);
      else if (terrain.ground(unit) !== 'free') say(piece, `stands on ${terrain.ground(unit)}`);
      else if (fields.some(({ stands }) => stands.some((one) => distance(one, unit) < 150))) say(piece, 'is beside a stand, not on it');
    }
  }
  for (const id of new Set(taken.values())) wrong.push(...wrongReserve(id));
  return wrong;

  function wrongReserve(id) {
    const field = fields.find((one) => one.id === id), count = [...taken.values()].filter((one) => one === id).length;
    const { most, said, isMet } = mayTake(plain, field, asked.keepFree);
    const isOn = (unit) => field.stands.some((stand) => distance(stand, unit) < 1);
    const parked = pieces.filter(({ units: [unit] }) => FLIES.includes(unit.kind) && isOn(unit));
    const limit = AIRCRAFT[asked.level] / (isMet ? 2 : 1);
    return [...(count > most ? [`${field.name}: ${count} taken of ${said}`] : []),
      ...(parked.length > limit ? [`${field.name}: ${parked.length} aircraft, ${isMet ? 'where the AI lands' : 'at most'} ${limit}`] : [])];
  }
}

/** How many stands life may have: one is kept for each aircraft that lands, then those kept free, and half of the rest at most. */
export function mayTake(plain, { id, stands }, keepFree) {
  const all = groups(plain), flights = landingOn(plain, id), landing = flights.reduce((sum, { units }) => sum + units.length, 0);
  const isParked = (g) => (isFlight(g) ? g.route[0]?.type !== 'turningPoint' : g.category === 'static' && FLIES.includes(g.units[0].kind));
  const held = all.filter(isParked).flatMap(({ units }) => units), isHeld = (stand) => held.some((unit) => distance(unit, stand) < 10);
  const free = stands.filter((stand) => !isHeld(stand)).length, players = all.some((g) => g.players > 0 && g.route[0]?.airbaseId === id);
  return { most: Math.max(0, (free - landing - (keepFree ?? (players ? 4 : 0))) / 2), said: `${free}, ${landing} land there`,
    isMet: flights.some((flight) => !flight.players) };
}

/** What has no business in that year: a type of ours that the tables date later, but for those that somebody flies there. */
export function tooRecent(state, year, tables) {
  const flown = new Set(groups(state).filter(isFlight).flatMap(({ units }) => units.map(({ type }) => type)));
  const firstYear = (type) => tables.serviceYears.aircraft[type]?.[0] ?? tables.serviceYears.vehicles[type]?.[0] ?? 0;
  return [...new Set(lifeOfMission(state).map(({ units: [{ type }] }) => type))]
    .filter((type) => !flown.has(type) && firstYear(type) > year);
}
