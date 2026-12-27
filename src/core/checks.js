/**
 * What is worth a look before the mission goes to DCS. Run after every operation, so it reads only what was put or touched here: a mission
 * that was
 * opened is never judged on what nobody touched.
 */
import { distance } from './geo.js';
import { groundProblem, waterOnLeg } from './ground.js';
import { roadLegs } from './route.js';
import { brokenCitations } from './references.js';
import { airbaseSides, clock, countriesOfSides, groups, startsFrom } from './views.js';
import { indexOf } from './walk.js';
import { typeInfo } from './tables.js';

/**
 * @typedef {{ code: string, ok: boolean, severity: 'blocking' | 'warning', params: object, refs: { kind: string, id: number }[] }} Check
 *   `blocking`: DCS refuses the mission or spoils it; `warning`: it is for the user to decide
 */

const MAX_GROUND_UNITS = 120; // a server starts to feel it above
const AIRFIELD_M = 4000; // a ground unit this close may give the airfield to its side
const SAME_PLACE_M = 4;
const DETOUR = 3;
const ON_ROAD = 'On Road';
const isAircraft = ({ category }) => category === 'plane' || category === 'helicopter';
const isGround = ({ category }) => category === 'vehicle' || category === 'static';
const groupRef = ({ id }) => ({ kind: 'group', id });

/** Each check gives what is wrong: a list of `{ params, refs }`. */
const CHECKS = {
  TWO_WITH_ONE_ID: { blocking: true, find: twoWithOneId },
  COUNTRY_WITHOUT_SIDE: { blocking: true, find: countryWithoutSide },
  UNKNOWN_TYPE: { blocking: true, find: unknownType },
  ROUTE_WITHOUT_HOURS: { blocking: true, find: routeWithoutHours },
  STAND_SHARED: { blocking: true, find: standShared },
  AIRBASE_NOT_FRIENDLY: { blocking: true, find: airbaseNotFriendly },
  BAD_GROUND: { needsTerrain: true, find: badGround },
  WATER_ON_ROUTE: { needsTerrain: true, find: waterOnRoute },
  NO_ROAD_PATH: { needsTerrain: true, find: noRoadPath },
  NEAR_AIRFIELD: { needsTerrain: true, find: nearAirfield },
  SAME_PLACE: { find: samePlace },
  NAMED_BUT_GONE: { find: namedButGone },
  TOO_RECENT: { find: tooRecent },
  MANY_UNITS: { find: manyUnits },
};

const known = new WeakMap();

/**
 * All the checks, each once, with everything it found.
 * @param {import('./state.js').State} state
 * @param {{ terrain: object | null, tables: object }} context
 * @returns {ReadonlyArray<Check>}
 */
export function check(state, { terrain, tables }) {
  const last = known.get(state);
  if (last && last.terrain === terrain && last.tables === tables) return last.checks;
  const ours = groups(state).filter((group) => group.meta),
    ctx = { state, terrain, tables, ours };
  const run = ([code, { blocking = false, needsTerrain = false, find }]) => {
    const found = needsTerrain && !terrain ? [] : find(ctx);
    const refs = found.flatMap((f) => f.refs);
    return { code, ok: !found.length, severity: blocking ? 'blocking' : 'warning', params: { found: found.map((f) => f.params) }, refs };
  };
  const looked = { code: 'GROUND_NOT_LOOKED_AT', ok: Boolean(terrain) || !ours.length, severity: 'warning', params: {}, refs: [] };
  const checks = Object.freeze([...Object.entries(CHECKS).map(run), looked]);
  known.set(state, { terrain, tables, checks });
  return checks;
}

function twoWithOneId({ state, ours }) {
  const { repeated } = indexOf(state.docs.mission.root),
    found = [];
  for (const group of ours) {
    if (repeated.group.has(group.id)) found.push({ params: { kind: 'group', id: group.id }, refs: [groupRef(group)] });
    for (const { id } of group.units) if (repeated.unit.has(id)) found.push({ params: { kind: 'unit', id }, refs: [groupRef(group)] });
  }
  return found;
}

function countryWithoutSide({ state, ours }) {
  const sides = countriesOfSides(state);
  return ours
    .filter((group) => !sides[group.side].includes(group.countryId))
    .map((group) => ({ params: { country: group.country, side: group.side }, refs: [groupRef(group)] }));
}

function unknownType({ tables, ours }) {
  const strange = (group, { type }) =>
    group.category !== 'ship' &&
    !typeInfo(tables, group.category, type) &&
    !(group.category === 'static' && (typeInfo(tables, 'plane', type) || typeInfo(tables, 'helicopter', type)));
  return ours
    .filter((group) => group.category !== 'static' || group.meta.source)
    .flatMap((group) =>
      group.units.filter((unit) => strange(group, unit)).map((unit) => ({ params: { type: unit.type }, refs: [groupRef(group)] })),
    );
}

/** DCS does not save a mission whose first point has no fixed hour, or whose hours go backwards. */
function routeWithoutHours({ ours }) {
  const wrong = ({ route }) => route.length && (!route[0].timeLocked || route.some((p, i) => i && !(p.etaS >= route[i - 1].etaS)));
  return ours
    .filter((group) => group.category !== 'static' && wrong(group))
    .map((group) => ({ params: { name: group.name }, refs: [groupRef(group)] }));
}

function standShared({ state, ours }) {
  const parked = (group) =>
    isAircraft(group) && group.route[0]?.airbaseId !== null
      ? group.units.map((unit) => ({ group, unit, field: group.route[0]?.airbaseId }))
      : [];
  const mine = ours.flatMap(parked),
    all = groups(state).flatMap(parked);
  return mine.flatMap(({ group, unit, field }) => {
    const other = all.find(
      (o) =>
        o.unit.id !== unit.id &&
        o.field === field &&
        unit.stand !== null &&
        o.unit.stand === unit.stand &&
        !(o.group.meta && o.unit.id < unit.id),
    );
    return other ? [{ params: { stand: unit.stand, airbaseId: field }, refs: [groupRef(group), groupRef(other.group)] }] : [];
  });
}

/** A flight on the airfield of another side. One that came with the file is judged too, if its airfield changed hands since. */
function airbaseNotFriendly({ state }) {
  const sides = airbaseSides(state),
    before = state.archive ? airbaseSides(state.archive) : sides;
  const wrong = (group) => {
    const id = startsFrom(group);
    return id !== null && (group.meta || sides[id] !== before[id]) && (sides[id] ?? group.side) !== group.side;
  };
  return groups(state)
    .filter(wrong)
    .map((group) => ({ params: { airbaseId: startsFrom(group), side: group.side }, refs: [groupRef(group)] }));
}

function badGround({ terrain, ours }) {
  return ours
    .filter((group) => isGround(group) || group.category === 'ship')
    .flatMap((group) => {
      const road = group.route[0]?.formation === ON_ROAD;
      return group.units
        .filter((unit) => unit.linkedTo === null)
        .flatMap((unit) => {
          const why = groundProblem(terrain, group.category, unit, { road, aircraft: ['Planes', 'Helicopters'].includes(unit.kind) });
          return why ? [{ params: { why, type: unit.type }, refs: [{ kind: 'unit', id: unit.id }] }] : [];
        });
    });
}

function legsOf(ours, terrain) {
  return ours
    .filter((group) => group.category === 'vehicle')
    .flatMap((group) =>
      roadLegs(group.route, terrain).map((leg) => ({ group, leg, from: group.route[leg.from], to: group.route[leg.to] })),
    );
}

function waterOnRoute({ terrain, ours }) {
  return legsOf(ours, terrain)
    .filter(({ leg }) => leg.kind === 'offRoad')
    .flatMap(({ group, leg, from, to }) => {
      const wet = waterOnLeg(terrain, from, to);
      return wet ? [{ params: { from: leg.from, to: leg.to, ...wet }, refs: [groupRef(group)] }] : [];
    });
}

/** A column that must follow the roads and finds none does not start; one that goes a long way round is not what was meant. */
function noRoadPath({ terrain, ours }) {
  return legsOf(ours, terrain).flatMap(({ group, leg, from, to }) => {
    const detour = leg.kind === 'road' ? leg.lengthM / Math.max(1, distance(from, to)) : 0;
    if (leg.kind !== 'unknown' && detour <= DETOUR) return [];
    return [{ params: { from: leg.from, to: leg.to, detour: detour ? Math.round(detour * 10) / 10 : null }, refs: [groupRef(group)] }];
  });
}

function nearAirfield({ state, terrain, ours }) {
  const sides = airbaseSides(state);
  return ours
    .filter((group) => group.category === 'vehicle')
    .flatMap((group) =>
      terrain.airfields
        .filter((field) => (sides[field.id] ?? 'neutrals') !== group.side && group.units.some((unit) => distance(unit, field) < AIRFIELD_M))
        .map((field) => ({ params: { airbaseId: field.id, name: field.name }, refs: [groupRef(group)] })),
    );
}

/** Two things on the ground in one place. The ground is cut in squares, so that a big mission does not cost the square of its size. */
function samePlace({ state, ours }) {
  const square = (x, y) => `${Math.round(x / SAME_PLACE_M)} ${Math.round(y / SAME_PLACE_M)}`,
    squares = new Map();
  const units = (list0) => list0.filter(isGround).flatMap((group) => group.units.map((unit) => ({ group, unit })));
  for (const item of units(groups(state))) {
    const key = square(item.unit.x, item.unit.y);
    squares.set(key, [...(squares.get(key) ?? []), item]);
  }
  const around = ({ x, y }) =>
    [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => squares.get(square(x + i * SAME_PLACE_M, y + j * SAME_PLACE_M)) ?? []));
  return units(ours).flatMap(({ unit }) =>
    around(unit)
      .filter(
        (o) =>
          o.unit.id !== unit.id &&
          distance(o.unit, unit) < SAME_PLACE_M &&
          o.unit.linkedTo === null &&
          unit.linkedTo === null &&
          !(o.group.meta && o.unit.id < unit.id),
      )
      .map((o) => ({
        params: {},
        refs: [
          { kind: 'unit', id: unit.id },
          { kind: 'unit', id: o.unit.id },
        ],
      })),
  );
}

const brokenBefore = new WeakMap();

/** What a trigger, a task or a stock names and that is gone since the mission was opened. */
function namedButGone({ state }) {
  const { archive } = state,
    keyOf = ({ kind, id, field, by }) => `${kind} ${id} ${field} ${by.kind} ${by.id}`;
  if (archive && !brokenBefore.has(archive)) {
    brokenBefore.set(archive, new Set(brokenCitations({ ...state, docs: archive.docs }).map(keyOf)));
  }
  const before = archive ? brokenBefore.get(archive) : new Set();
  return brokenCitations(state)
    .filter((citation) => !before.has(keyOf(citation)))
    .map(({ kind, id, field, by }) => ({ params: { kind, id, field, by }, refs: by.kind === 'group' ? [by] : [] }));
}

/** Types that were not in service yet in the year of the mission. Without the table of the years, nobody knows. */
function tooRecent({ state, tables, ours }) {
  const years = tables.serviceYears?.vehicles ?? {},
    year = Number(clock(state).date.slice(0, 4));
  return ours
    .filter((group) => group.category === 'vehicle')
    .flatMap((group) => {
      const types = [...new Set(group.units.map((unit) => unit.type))].filter(
        (type) => Object.hasOwn(years, type) && years[type][0] > year,
      );
      return types.map((type) => ({ params: { type, from: years[type][0], year }, refs: [groupRef(group)] }));
    });
}

function manyUnits({ ours }) {
  const count = ours.filter((group) => group.category === 'vehicle').reduce((n, group) => n + group.units.length, 0);
  return count > MAX_GROUND_UNITS ? [{ params: { count, usual: MAX_GROUND_UNITS }, refs: [] }] : [];
}
