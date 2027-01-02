/**
 * What is worth a look before the mission goes to DCS. Run after every operation, so it reads only what was put or touched here: a mission
 * that was opened is never judged on what nobody touched.
 */
import { modelYear } from './roles.js';
import { distance } from './geo.js';
import { isLife } from './life.js';
import { groundProblem, landOnLeg, waterOnLeg, hasGround } from './ground.js';
import { roadLegs } from './route.js';
import { brokenCitations } from './references.js';
import {
  airbaseNotFriendly,
  badFrequency,
  callsignTwice,
  channelApart,
  landsNowhere,
  runwayShort,
  lateForTeam,
  modulationApart,
  noCommonFrequency,
  tooFastForHour,
  notFlyable,
  padNotFriendly,
  routeWithoutHours,
  standShared,
  noCabin,
  taskOutOfPlace,
  withoutTarget,
  deckInTheWay,
  untriedDeck,
  wrongDeck,
  wrongStand,
} from './flight-checks.js';
import {
  baseUnderFire,
  helicopterWind,
  noOneForSam,
  objectiveOffRoute,
  objectivePlace,
  playerFlights,
  routeUnderFire,
  tooFar,
  tooMuchThreat,
} from './player-checks.js';
import { noTanker, tankerOutOfReach } from './refuelling.js';
import { FOREIGN_AIRFIELD_M, MAX_GROUND_UNITS } from './limits.js';
import { isAircraftStatic, staysLike } from './fitness.js';
import { isOnlyLocked } from './locks.js';
import { scriptProblems, sentenceProblems } from './triggers/check.js';
import { airbaseSides, clock, countriesOfSides, groups, weather } from './views.js';
import { ON_ROAD, isAircraft } from './kinds.js';
import { indexOf } from './walk.js';
import { typeInfo } from './tables.js';

/**
 * @typedef {{ code: string, state: 'good' | 'toSee' | 'notLooked', ok: boolean, why: string | null, severity: 'blocking' | 'warning',
 *   params: { found: object[] }, refs: { kind: string, id: number }[] }} Check
 *   `notLooked`: nobody could look, and `why` says what lacked: `noTerrain`, `noGround`, `noTable`, `untouched` (a mission that was opened,
 *   where nothing was changed), `noPlayers`, `noObjective`, `noRoute`, `dynamicWeather`, `drawnHeights`, or `unknownType`: `params.types`
 *   then names the types that the tables do not know. `ok` is true for `good` alone.
 *   `blocking`: DCS refuses the mission or spoils it; `warning`: it is for the user to decide
 */

const SAME_PLACE_M = 4;
const DETOUR = 3;
const isGround = ({ category }) => category === 'vehicle' || category === 'static';
const groupRef = ({ id }) => ({ kind: 'group', id });

/**
 * Each check gives what is wrong: a list of `{ params, refs }`, and what the tables do not know of what it looked at: `{ unknown, refs }`,
 * a list of types. `needs`: what it cannot do without, in the order in which its lack is said;
 * without `everything`, it looks only at what was put or touched here. `sees`: what it sees little without: what it then finds is wrong,
 * but nothing is good. `concerns`: the check is listed only then.
 */
const CHECKS = {
  TWO_WITH_ONE_ID: { blocking: true, find: twoWithOneId },
  COUNTRY_WITHOUT_SIDE: { blocking: true, find: countryWithoutSide },
  UNKNOWN_TYPE: { blocking: true, find: unknownType },
  ROUTE_WITHOUT_HOURS: { blocking: true, find: routeWithoutHours },
  STAND_SHARED: { blocking: true, find: standShared },
  WRONG_STAND: { blocking: true, needs: ['terrain'], find: wrongStand },
  AIRBASE_NOT_FRIENDLY: { blocking: true, everything: true, find: airbaseNotFriendly },
  PAD_NOT_FRIENDLY: { blocking: true, everything: true, find: padNotFriendly },
  WRONG_DECK: { everything: true, find: wrongDeck },
  DECK_UNTRIED: { find: untriedDeck },
  DECK_IN_THE_WAY: { find: deckInTheWay },
  NOT_FLYABLE: { blocking: true, find: notFlyable },
  BAD_FREQUENCY: { blocking: true, find: badFrequency },
  LANDS_NOWHERE: { find: landsNowhere },
  RUNWAY_SHORT: { needs: ['terrain', 'ground', 'ranges'], find: runwayShort },
  CHANNEL_APART: { find: channelApart },
  MODULATION_APART: { everything: true, find: modulationApart },
  NO_COMMON_FREQUENCY: { find: noCommonFrequency },
  LATE_FOR_TEAM: { find: lateForTeam },
  TOO_FAST_FOR_HOUR: { needs: ['ranges'], find: tooFastForHour },
  CALLSIGN_TWICE: { find: callsignTwice },
  TASK_OUT_OF_PLACE: { find: taskOutOfPlace },
  NO_CABIN: { everything: true, find: noCabin },
  TARGET_GONE: { everything: true, find: targetGone },
  WITHOUT_TARGET: { find: withoutTarget },
  NO_TANKER: { everything: true, find: noTanker },
  TANKER_OUT_OF_REACH: { everything: true, find: tankerOutOfReach },
  BASE_UNDER_FIRE: { needs: ['ranges', 'players'], find: baseUnderFire },
  ROUTE_UNDER_FIRE: { needs: ['ranges', 'players', 'route'], find: routeUnderFire },
  TOO_MUCH_THREAT: { needs: ['ranges', 'players'], find: tooMuchThreat },
  NO_ONE_FOR_SAM: { needs: ['ranges', 'players'], find: noOneForSam },
  TOO_FAR: { needs: ['ranges', 'players', 'route'], find: tooFar },
  OBJECTIVE_OFF_ROUTE: { needs: ['objective', 'players', 'route'], find: objectiveOffRoute },
  HELICOPTER_WIND: { needs: ['players', 'steadyWeather'], find: helicopterWind },
  BAD_GROUND: { needs: ['terrain'], sees: 'ground', find: badGround },
  WATER_ON_ROUTE: { needs: ['terrain'], sees: 'ground', find: waterOnRoute },
  LAND_ON_ROUTE: { needs: ['terrain'], sees: 'ground', find: landOnRoute },
  NO_ROAD_PATH: { needs: ['terrain', 'ground'], find: noRoadPath },
  FORCES_IN_SIGHT: { concerns: mayNotSee, needs: ['sureHeights'], find: () => [] },
  NEAR_AIRFIELD: { needs: ['terrain'], find: nearAirfield },
  SAME_PLACE: { find: samePlace },
  NAMED_BUT_GONE: { everything: true, find: namedButGone },
  TOO_RECENT: { needs: ['years'], find: tooRecent },
  NEEDS_MODULE: { find: needsModule },
  MANY_UNITS: { find: manyUnits },
  TRIGGER_TO_SEE: { everything: true, find: sentenceProblems },
  SCRIPT_TO_SEE: { everything: true, find: scriptProblems },
};

/** What a check may need, and what is said when it is not there. `first`: said even of a mission where nothing was changed. */
const NEEDS = {
  terrain: { why: 'noTerrain', first: true, has: ({ terrain }) => Boolean(terrain) },
  ground: { why: 'noGround', first: true, has: ({ terrain }) => hasGround(terrain) },
  sureHeights: { why: 'drawnHeights', has: ({ terrain }) => !terrain.heightsWithinM },
  years: { why: 'noTable', first: true, has: ({ tables }) => Boolean(tables.serviceYears) },
  ranges: { why: 'noTable', first: true, has: ({ tables }) => Boolean(tables.threatWeights && tables.templates) },
  objective: { why: 'noObjective', has: ({ state }) => objectivePlace(state) !== null },
  players: { why: 'noPlayers', has: ({ flights }) => flights.length > 0 },
  route: { why: 'noRoute', has: ({ flights }) => flights.some(({ route }) => route.length > 1) },
  steadyWeather: { why: 'dynamicWeather', has: ({ state }) => !weather(state).dynamic },
};

const known = new WeakMap();

/**
 * All the checks, each once, with everything it found. None is good when nobody looked.
 * @param {import('./state.js').State} state
 * @param {{ terrain: object | null, tables: object, untold?: import('./triggers/check.js').Untold | null }} context  `untold`: the names
 *   that the players must not read
 * @returns {ReadonlyArray<Check>}
 */
export function check(state, { terrain, tables, untold = null }) {
  const last = known.get(state);
  if (last && last.terrain === terrain && last.tables === tables && last.untold === untold) return last.checks;
  const all = groups(state),
    ours = all.filter((group) => group.meta && !isOnlyLocked(group.meta)),
    ctx = { state, terrain, tables, untold, ours, flights: playerFlights(all) };
  const isUntouched = !ours.length && all.length > 0;
  const lacks = ({ needs = [], everything = false }) => {
    const missing = needs.find((need) => !NEEDS[need].has(ctx));
    if (isUntouched && !everything && !NEEDS[missing]?.first) return 'untouched';
    return missing ? NEEDS[missing].why : null;
  };
  const run = ([code, row]) => {
    const lack = lacks(row),
      items = lack ? [] : row.find(ctx),
      found = items.filter(({ unknown }) => !unknown),
      types = [...new Set(items.flatMap(({ unknown = [] }) => unknown))];
    // what is wrong is said first; without it, nothing is good as long as there is a type that the tables do not know
    const isHalfBlind = row.sees && !NEEDS[row.sees].has(ctx),
      why = lack ?? (found.length ? null : types.length ? 'unknownType' : isHalfBlind ? NEEDS[row.sees].why : null),
      judged = why ? 'notLooked' : found.length ? 'toSee' : 'good',
      about = found.length ? found : items;
    const severity = row.blocking ? 'blocking' : 'warning';
    return {
      code,
      state: judged,
      ok: judged === 'good',
      why,
      severity,
      params: { found: found.map(({ params }) => params), ...(types.length && { types }) },
      refs: about.flatMap(({ refs }) => refs),
    };
  };
  const checks = Object.freeze(Object.entries(CHECKS).filter(([, { concerns }]) => !concerns || concerns(ctx)).map(run));
  known.set(state, { terrain, tables, untold, checks });
  return checks;
}

/** The two forces of a close support were placed in sight of each other by heights that are not those of the game to the metre. */
function mayNotSee({ state, terrain, ours }) {
  const { friendsId } = state.meta.generator?.summary?.success ?? {};
  return Boolean(terrain?.heightsWithinM) && ours.some(({ id }) => id === friendsId);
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
  // a static says itself what DCS draws it with
  const strange = (group, { type, look }) => group.category !== 'ship' && !typeInfo(tables, group.category, type) && !look;
  return ours
    .flatMap((group) =>
      group.units.filter((unit) => strange(group, unit)).map((unit) => ({ params: { type: unit.type }, refs: [groupRef(group)] })),
    );
}

function badGround({ terrain, ours }) {
  return ours
    .filter((group) => isGround(group) || group.category === 'ship')
    .flatMap((group) => {
      const road = group.route[0]?.formation === ON_ROAD;
      return group.units
        .filter((unit) => unit.linkedTo === null)
        .flatMap((unit) => {
          const why = groundProblem(terrain, group.category, unit, { road, ...staysLike(unit.kind) });
          // an airfield is a place like another: DCS takes a unit there
          return why && why !== 'airfield' ? [{ params: { why, type: unit.type }, refs: [{ kind: 'unit', id: unit.id }] }] : [];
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

/** DCS sends a ship across an island without a word. */
function landOnRoute({ terrain, ours }) {
  return ours
    .filter((group) => group.category === 'ship')
    .flatMap((group) =>
      group.route.slice(1).flatMap((to, i) => {
        const dry = landOnLeg(terrain, group.route[i], to);
        return dry ? [{ params: { from: i, to: i + 1, ...dry }, refs: [groupRef(group)] }] : [];
      }),
    );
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
        .filter(
          (field) =>
            (sides[field.id] ?? 'neutrals') !== group.side && group.units.some((unit) => distance(unit, field) < FOREIGN_AIRFIELD_M),
        )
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
  return units(ours).flatMap(({ group, unit }) =>
    around(unit)
      .filter(
        (o) =>
          o.unit.id !== unit.id &&
          distance(o.unit, unit) < SAME_PLACE_M &&
          o.unit.linkedTo === null &&
          unit.linkedTo === null &&
          !isOnPad(o.unit, unit) &&
          !isOnPad(unit, o.unit) &&
          // a ladder leans on its aircraft
          !(isLife(group) && isLife(o.group)) &&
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

/** An aircraft on a pad is where it should be. */
const isOnPad = (aircraft, pad) => isAircraftStatic(aircraft.kind) && pad.kind === 'Heliports';

const brokenBefore = new WeakMap();

/** What a group names in its tasks or its links and that is gone: the flight has to be told something else, and no trigger is to blame. */
function targetGone(ctx) {
  return goneSince(ctx)
    .filter(({ by }) => by.kind === 'group')
    .map(({ kind, id, as, what, index, by }) => ({
      params: { kind, id, name: by.name, ...(index !== null && { what, index, why: 'atPoint' }), ...(as === 'link' && { why: 'link' }) },
      refs: [{ kind: 'group', id: by.id }],
    }));
}

/** What a trigger or a stock names and that is gone. */
function namedButGone(ctx) {
  return goneSince(ctx)
    .filter(({ by }) => by.kind !== 'group')
    .map(({ kind, id, field, by: { name, ...by } }) => ({
      params: { kind, id, field, by, name, ...(name && { why: 'named' }) },
      refs: [],
    }));
}

/** The names of what went away since the mission was opened: those that its author had left behind are his. */
function goneSince({ state }) {
  const { archive } = state,
    keyOf = ({ kind, id, field, by }) => `${kind} ${id} ${field} ${by.kind} ${by.id}`;
  if (archive && !brokenBefore.has(archive)) {
    brokenBefore.set(archive, new Set(brokenCitations({ ...state, docs: archive.docs }).map(keyOf)));
  }
  const before = archive ? brokenBefore.get(archive) : new Set();
  return brokenCitations(state).filter((citation) => !before.has(keyOf(citation)));
}

/** Types that were not in service yet in the year of the mission, and those whose year nobody knows. A building has no year. */
function tooRecent({ state, tables, ours }) {
  const { vehicles = {} } = tables.serviceYears,
    year = Number(clock(state).date.slice(0, 4));
  const atSea = Object.entries(tables.ships?.types ?? {}).map(([type, { years }]) => [type, years]),
    ships = Object.fromEntries(atSea);
  // of an aircraft that somebody chose, the year of the very model; of what stands or sails, and of the aircraft that a draw puts there to
  // stand for their family (parked, enemy patrols, plane guard), the first year of that family
  const standsIn = ({ category, meta }) => meta?.source === 'generated'
    && (category === 'static' || meta.role === 'fighters' || Boolean(meta.rescueOf));
  const firstYearOf = (group, { kind, type }) => {
    if (isAircraft(group.category) || isAircraftStatic(kind)) {
      return (standsIn(group) && tables.serviceYears.aircraft?.[type]?.[0]) || modelYear(tables, type);
    }
    const table = group.category === 'ship' ? ships : vehicles;
    return Object.hasOwn(table, type) ? table[type][0] : undefined;
  };
  // what is only there for the eye was chosen for the year, or is what the players fly, which is said of them
  return ours.filter((group) => !isLife(group)).flatMap((group) => {
    const dated = group.category === 'static' ? group.units.filter(({ kind }) => isAircraftStatic(kind)) : group.units,
      byType = new Map(dated.map((unit) => [unit.type, firstYearOf(group, unit)]));
    return [...byType].flatMap(([type, from]) => {
      if (from === undefined) return [{ unknown: [type], refs: [groupRef(group)] }];
      return from > year ? [{ params: { type, from, year }, refs: [groupRef(group)] }] : [];
    });
  });
}

const modulesOfFile = new WeakMap();

/** The modules that the mission already needed when it was opened, by what is not ours: whoever made it has them. */
function modulesAsked(state, tables) {
  const { archive } = state;
  if (!archive) return new Set();
  if (!modulesOfFile.has(archive)) {
    const theirs = groups({ ...state, docs: archive.docs, meta: archive.meta }).filter(({ meta }) => !meta?.source);
    modulesOfFile.set(archive, new Set(theirs.flatMap(({ units }) => units.map(({ type }) => moduleOf(tables, type)))));
  }
  return modulesOfFile.get(archive);
}

const moduleOf = (tables, type) => typeInfo(tables, 'vehicle', type)?.module ?? null;

/** Types that DCS only has with a module: for whoever has not got it, it puts another unit there and says nothing. */
function needsModule({ state, tables, ours }) {
  const byType = new Map();
  for (const group of ours) {
    for (const { type } of group.units) {
      const module = group.category === 'vehicle' ? moduleOf(tables, type) : null;
      if (module) byType.set(type, { module, groups: new Set([...(byType.get(type)?.groups ?? []), group]) });
    }
  }
  const asked = byType.size ? modulesAsked(state, tables) : null;
  return [...byType]
    .filter(([, { module }]) => !asked.has(module))
    .map(([type, { module, groups: who }]) => ({ params: { type, module }, refs: [...who].map(groupRef) }));
}

function manyUnits({ ours }) {
  const count = ours.filter((group) => group.category === 'vehicle').reduce((n, group) => n + group.units.length, 0);
  return count > MAX_GROUND_UNITS ? [{ params: { count, usual: MAX_GROUND_UNITS }, refs: [] }] : [];
}
