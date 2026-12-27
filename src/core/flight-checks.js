/**
 * The checks of the flights and of the routes, in the form of those of `checks.js`: what each finds, `[{ params, refs }]`. They ask
 * what the operations ask (`fitness.js`), of what is there: it may come from a file, or have changed around the flight.
 */
import { distance } from './geo.js';
import { hasFrequency, isAircraftStatic, isFlyable } from './fitness.js';
import { isAircraft } from './kinds.js';
import { LANDS } from './route.js';
import { TAKEN_M, fits, standOf } from './stands.js';
import { typeInfo } from './tables.js';
import { airbaseSides, groups, startsFrom } from './views.js';

const groupRef = ({ id }) => ({ kind: 'group', id });
const flightsOf = (ours) => ours.filter((group) => isAircraft(group.category));

/**
 * DCS does not save a mission where the start has no fixed hour, or where another point has neither a fixed hour nor a fixed speed:
 * it could not work the others out. The order of the hours does not matter to it.
 */
export function routeWithoutHours({ ours }) {
  const wrong = ({ route }) => route.length && (!route[0].timeLocked || route.some((point) => !point.timeLocked && !point.speedLocked));
  return ours
    .filter((group) => group.category !== 'static' && wrong(group))
    .map((group) => ({ params: { name: group.name }, refs: [groupRef(group)] }));
}

/** Each aircraft that is on a stand at the start. */
function onStands(group) {
  const airbaseId = startsFrom(group);
  if (airbaseId === null) return [];
  return group.units.filter((unit) => unit.standId !== null || unit.stand !== null).map((unit) => ({ group, unit, airbaseId }));
}

/**
 * Two aircraft on one stand, by the place where they are: several stands of an airfield may have one name painted on the ground, a static
 * has no stand in the file, and the numbers change from one version of the map to the next.
 */
export function standShared({ state, ours }) {
  const all = groups(state),
    mine = new Set(ours),
    flying = all.flatMap(onStands);
  const statics = all
    .filter(({ category, units }) => category === 'static' && isAircraftStatic(units[0]?.kind))
    .map((group) => ({ group, unit: group.units[0] }));
  return flying.flatMap((one, i) => {
    const other = [...flying.slice(i + 1), ...statics].find(
      (o) => (mine.has(one.group) || mine.has(o.group)) && distance(one.unit, o.unit) < TAKEN_M,
    );
    if (!other) return [];
    return [{ params: { stand: one.unit.stand, airbaseId: one.airbaseId }, refs: [groupRef(one.group), groupRef(other.group)] }];
  });
}

/** An aircraft on a stand that is too small, or for another kind: DCS puts it somewhere else. */
export function wrongStand({ terrain, tables, ours }) {
  return ours.flatMap(onStands).flatMap(({ group, unit, airbaseId }) => {
    const stand = standOf(terrain, airbaseId, unit),
      info = typeInfo(tables, group.category, unit.type);
    if (!stand || !info || fits(stand, group.category, info.sizeM)) return [];
    return [{ params: { stand: stand.name, airbaseId, type: unit.type }, refs: [groupRef(group)] }];
  });
}

/** A flight on the airfield of another side. One that came with the file is judged too, if its airfield changed hands since. */
export function airbaseNotFriendly({ state }) {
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

/** A player in something that nobody can fly. A type that our tables do not know may come from a module: it is not judged. */
export function notFlyable({ tables, ours }) {
  return ours.flatMap((group) =>
    group.units
      .filter((unit) => unit.player && typeInfo(tables, group.category, unit.type) && !isFlyable(tables, group.category, unit.type))
      .map((unit) => ({ params: { type: unit.type }, refs: [groupRef(group)] })),
  );
}

export function badFrequency({ tables, ours }) {
  return flightsOf(ours)
    .filter(({ category, units, frequencyMhz }) => frequencyMhz !== null && !hasFrequency(tables, category, units[0]?.type, frequencyMhz))
    .map((group) => ({ params: { frequencyMhz: group.frequencyMhz, type: group.units[0].type }, refs: [groupRef(group)] }));
}

/** A point that lands on no airfield, no pad and no ship. */
export function landsNowhere({ ours }) {
  return flightsOf(ours).flatMap((group) =>
    group.route.flatMap(({ type, airbaseId, padUnitId }, index) =>
      LANDS.includes(type) && airbaseId === null && padUnitId === null ? [{ params: { index }, refs: [groupRef(group)] }] : [],
    ),
  );
}

/** Two aircraft of one side that answer to one callsign. */
export function callsignTwice({ state, ours }) {
  const said = new Map();
  const all = flightsOf(groups(state)).flatMap((group) =>
    group.units.map((unit) => ({ group, key: `${group.side} ${unit.callsign}`, unit })),
  );
  for (const one of all) said.set(one.key, [...(said.get(one.key) ?? []), one]);
  const mine = new Set(ours);
  return [...said.values()]
    .filter((some) => some.length > 1 && some[0].unit.callsign !== null && some.some(({ group }) => mine.has(group)))
    .map((some) => ({
      params: { callsign: some[0].unit.callsign },
      refs: [...new Set(some.map(({ group }) => group.id))].map((id) => ({ kind: 'group', id })),
    }));
}
