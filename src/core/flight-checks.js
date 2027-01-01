/**
 * The checks of the flights and of the routes, in the form of those of `checks.js`: what each finds, `[{ params, refs }]`. They ask what
 * the operations ask (`fitness.js`), of what is there: it may come from a file, or have changed around the flight.
 */
import { aircraftFacts } from './budget.js';
import { distance } from './geo.js';
import { followers, isSameMhz, misheard, radiosOfFlight } from './radios.js';
import { hasFrequency, isAircraftStatic, isFlyable } from './fitness.js';
import { isAircraft } from './kinds.js';
import { hasStood, neverStood, placesOnDeck, triedOn } from './deck-places.js';
import { deckRoom } from './deck-room.js';
import { deckTakes, shipInfo } from './hulls.js';
import { LANDS } from './route.js';
import { isRunwayUnknown, shortRunwayM } from './runways.js';
import { TAKEN_M, fits, standOf } from './stands.js';
import { typeInfo } from './tables.js';
import { teamOf } from './team.js';
import { commonOf } from './team-radio.js';
import { airbaseSides, groupById, groupOfUnit, groups, startsFrom, tasksAt } from './views.js';
import { indexOf } from './walk.js';
import { mayDo, withoutRoom } from './jobs.js';

const groupRef = ({ id }) => ({ kind: 'group', id });
const flightsOf = (ours) => ours.filter((group) => isAircraft(group.category));

/**
 * DCS does not save a mission where the start has no fixed hour, or where another point has neither a fixed hour nor a fixed speed: it
 * could not work the others out. The order of the hours does not matter to it.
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

/**
 * A plane that leaves from a runway too short for it, or comes down on one: whoever chose it keeps it. One line for each airfield. Where no
 * runway is known (`why`: 'unknown'), that is said instead.
 */
export function runwayShort({ terrain, tables, ours }) {
  return flightsOf(ours).flatMap((group) => {
    const [{ type }] = group.units, ids = [...new Set(group.route.map(({ airbaseId }) => airbaseId))];
    return terrain.airfields.filter(({ id }) => ids.includes(id)).flatMap((airfield) => {
      const flight = { type, category: group.category }, lengthM = shortRunwayM(airfield, flight, tables);
      if (isRunwayUnknown(airfield, flight)) return [{ params: { base: airfield.name, type, why: 'unknown' }, refs: [groupRef(group)] }];
      return lengthM === null ? [] : [{ params: { base: airfield.name, lengthM, type }, refs: [groupRef(group)] }];
    });
  });
}

/** A flight on the airfield of another side. One that came with the file is judged too, if its airfield changed hands since. */
export function airbaseNotFriendly({ state, ours }) {
  const mine = new Set(ours),
    sides = airbaseSides(state),
    before = state.archive ? airbaseSides(state.archive) : sides;
  const wrong = (group) => {
    const id = startsFrom(group);
    return id !== null && (mine.has(group) || sides[id] !== before[id]) && (sides[id] ?? group.side) !== group.side;
  };
  return groups(state)
    .filter(wrong)
    .map((group) => ({ params: { airbaseId: startsFrom(group), side: group.side }, refs: [groupRef(group)] }));
}

/** A flight on a pad of another side: the DCS editor offers each side its own alone. One of the file is judged if its pad changed hands. */
export function padNotFriendly({ state, ours }) {
  const mine = new Set(ours),
    sideOf = (from, padId) => groupOfUnit(from, padId)?.side;
  return groups(state).flatMap((group) => {
    const padId = group.route[0]?.padUnitId ?? null,
      side = padId !== null && isAircraft(group.category) && sideOf(state, padId);
    if (!side || side === group.side) return [];
    if (!mine.has(group) && (!state.archive || sideOf(state.archive, padId) === side)) return [];
    return [{ params: { padId, side: group.side }, refs: [groupRef(group)] }];
  });
}

/** The type of each ship of the mission, by the id of its unit. */
const shipsOf = (state) => new Map(groups(state).filter(({ category }) => category === 'ship')
  .flatMap(({ units }) => units.map(({ id, type }) => [id, type])));

/**
 * A flight on a deck, or coming down on one, that does not take it, or where DCS put none of its type when it was tried (`never`); or one
 * with a number that DCS knows no place for (`number`). A type that our tables do not know may be one that the deck takes.
 */
export function wrongDeck({ state, tables }) {
  const ships = shipsOf(state);
  if (!ships.size) return [];
  return flightsOf(groups(state)).flatMap((group) => {
    const decks = [...new Set(group.route.map(({ padUnitId }) => ships.get(padUnitId)))].filter((ship) => shipInfo(tables, ship)),
      types = [...new Set(group.units.map(({ type }) => type))].filter((type) => typeInfo(tables, group.category, type));
    const refusing = (type) => decks.filter((ship) => !deckTakes(tables, ship, group.category, type)),
      wrong = types.flatMap((type) =>
        refusing(type).map((ship) => ({ type, ship, ...(neverStood(tables, ship, type) && { why: 'never' }) }))),
      [first] = wrong.length ? wrong : wrongNumbers(tables, group, ships.get(group.route[0]?.padUnitId));
    return first ? [{ params: { name: group.name, ...first }, refs: [groupRef(group)] }] : [];
  });
}

/** The aircraft whose number is that of no place of the deck, for a type that was seen there: DCS left those out. */
function wrongNumbers(tables, { category, units }, ship) {
  const { numbers } = ship ? placesOnDeck(tables, ship, category) : {};
  return units.filter(({ type, stand }) => numbers && stand !== null && hasStood(tables, ship, type) && !numbers.includes(stand))
    .map(({ type, stand }) => ({ type, ship, stand, why: 'number' }));
}

/** Helicopters that somebody put on a deck where nobody saw their type stand: a larger one was left out of some of them. */
export function untriedDeck({ state, tables, ours }) {
  const ships = shipsOf(state);
  return flightsOf(ours).filter(({ category }) => category === 'helicopter').flatMap((group) => {
    const ship = ships.get(group.route[0]?.padUnitId),
      { type } = group.units[0] ?? {};
    if (!shipInfo(tables, ship) || !typeInfo(tables, group.category, type) || triedOn(tables, ship, type)) return [];
    return [{ params: { name: group.name, type, ship }, refs: [groupRef(group)] }];
  });
}

/** A thing on a deck that hinders a flight there, when one or the other was put or changed here. */
export function deckInTheWay({ state, tables, ours }) {
  const mine = new Set(ours.map(({ id }) => id)), all = groups(state);
  const loaded = new Set(all.filter(({ category }) => category === 'static').map(({ units: [unit] }) => unit?.linkedTo));
  const ships = all.filter(({ category }) => category === 'ship').flatMap(({ units }) => units).filter(({ id }) => loaded.has(id));
  return ships.flatMap((ship) => {
    const room = deckRoom(state, ship, tables);
    return (room?.statics ?? []).flatMap((piece) => {
      const met = room.problemsOf(piece, []).find(({ code, groupIds }) => code === 'flight' && groupIds.length
        && [piece.group.id, ...groupIds].some((id) => mine.has(id)));
      const names = met?.groupIds.map((id) => groupById(state, id).name).join(', ');
      return met ? [{ params: { name: piece.group.name, ship: ship.name, spot: met.spot, names },
        refs: [groupRef(piece.group), ...met.groupIds.map((id) => ({ kind: 'group', id }))] }] : [];
    });
  });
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

/**
 * The channel that follows the frequency of the flight was set to another one: the players start on a channel where nobody of the flight
 * is. `fix` is the operation that puts it back.
 */
export function channelApart({ state, tables, ours }) {
  return flightsOf(ours).flatMap(({ id, name, players }) => {
    if (!players) return [];
    const { flightMhz, aircraft } = radiosOfFlight(state, tables, id);
    const apart = aircraft.flatMap(({ id: unitId, radios }) =>
      followers(radios ?? [], flightMhz)
        .filter(({ mhz }) => !isSameMhz(mhz, flightMhz))
        .map((one) => ({ ...one, unitId })),
    );
    if (!apart.length) return [];
    const [{ radio, channel, shown, mhz }] = apart,
      unitIds = apart.filter((one) => one.radio === radio).map(({ unitId }) => unitId),
      fix = { op: 'set_radio', input: { unitIds, radio, channels: [{ channel, mhz: flightMhz }] } };
    return [{ params: { name, frequencyMhz: flightMhz, mhz, channel: shown, fix }, refs: [groupRef({ id })] }];
  });
}

/**
 * A channel of a player is in AM where its radio is in FM alone, or the other way round. Those of the file are looked at too: the page does
 * not offer it, so it comes from there. `fix` puts right the first radio of the flight, and the next one is said after it.
 */
export function modulationApart({ state, tables }) {
  return flightsOf(groups(state)).flatMap(({ id, name, players }) => {
    if (!players) return [];
    const apart = radiosOfFlight(state, tables, id).aircraft.flatMap(({ id: unitId, radios }) =>
      (radios ?? []).map((one) => ({ unitId, one, wrong: alike(misheard(one)) })).filter(({ wrong }) => wrong.length),
    );
    if (!apart.length) return [];
    const [{ one, wrong }] = apart,
      channels = wrong.map(({ channel, mhz, wanted }) => ({ channel, mhz, modulation: wanted })),
      isSame = (other) => other.one.radio === one.radio && JSON.stringify(other.wrong) === JSON.stringify(wrong),
      unitIds = apart.filter(isSame).map(({ unitId }) => unitId),
      fix = { op: 'set_radio', input: { unitIds, radio: one.radio, channels } };
    const [{ modulation, wanted }] = wrong,
      params = { name, radio: one.name ?? String(one.radio), channels: wrong.map(({ shown }) => shown), modulation, wanted, fix };
    return [{ params, refs: [groupRef({ id })] }];
  });
}

/** Those that are wrong as the first one is: one sentence and one button say one modulation. The others are said after it. */
const alike = (wrong) => wrong.filter(({ modulation, wanted }) => modulation === wrong[0].modulation && wanted === wrong[0].wanted);

/** The flights of players that no longer have the frequency that their team shares, each with the operation that gives it back. */
export function noCommonFrequency({ state, tables }) {
  const { mhz, without = [] } = commonOf(state, tables, teamOf(state, groups(state))) ?? {};
  return without.map(({ group, unitIds, radio, channel }) => ({
    params: { name: group.name, mhz, fix: { op: 'set_radio', input: { unitIds, radio, channels: [{ channel, mhz }] } } },
    refs: [groupRef(group)],
  }));
}

const MINUTE = 60;

/** The flights that are not in their place when the others of their team count on them: H may be put where they can be there. */
export function lateForTeam({ state }) {
  const late = (teamOf(state, groups(state))?.members ?? []).filter(({ gapS }) => Math.abs(gapS) >= MINUTE);
  return late.map(({ group, gapS }) => ({
    params: {
      ...{ why: gapS > 0 ? 'late' : 'early', name: group.name, minutes: Math.round(Math.abs(gapS) / MINUTE) },
      fix: { op: 'set_team_hour', input: { groupId: group.id } },
    },
    refs: [groupRef(group)],
  }));
}

/** So much more than its cruise, and an aircraft no longer keeps the hour. */
const PUSHED = 1.35;

/** A point whose hour is fixed, and that the flight would have to come to faster than it flies: `fix` gives it its speed back. */
export function tooFastForHour({ tables, ours }) {
  return flightsOf(ours).flatMap((group) => {
    const { cruiseKmh } = aircraftFacts(group.units[0]?.type, tables, group.category),
      index = group.route.findIndex(({ timeLocked, speedKmh }, i) => i > 0 && timeLocked && speedKmh > cruiseKmh * PUSHED);
    if (index < 0) return [];
    const params = { name: group.name, index, speedKmh: Math.round(group.route[index].speedKmh), cruiseKmh },
      fix = { op: 'set_waypoint', input: { groupId: group.id, index, speedKmh: cruiseKmh } };
    return [{ params: { ...params, fix }, refs: [groupRef(group)] }];
  });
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

/** Everything that a flight is told along its route: `[{ index, … }]`, as `tasksAt` says it. */
const toldTo = (state, { id, route }) =>
  route.flatMap(({ tasks }, index) => (tasks ? tasksAt(state, id, index).map((told) => ({ index, ...told })) : []));

/** What a flight is told that its task does not allow: the DCS editor takes it away when it opens the mission. */
export function taskOutOfPlace({ state, ours }) {
  return flightsOf(ours).flatMap((group) =>
    toldTo(state, group)
      .filter(({ task }) => task && !mayDo(task, group.category, group.task))
      .map(({ index, task }) => ({ params: { index, task, has: group.task }, refs: [groupRef(group)] })),
  );
}

/** What a helicopter without a cabin is told all the same: DCS lets nobody aboard, and its editor takes the task away without a word. */
export function noCabin({ state, tables }) {
  return indexOf(state.docs.mission.root).all.flatMap((placement) => {
    const found = withoutRoom(tables, placement);
    if (!found.length) return [];
    const [{ index, type }] = found,
      // the last first: the others keep their places
      operations = found.toReversed().map((one) => ({
        op: 'remove_task',
        input: { groupId: placement.id, index: one.index, taskIndex: one.taskIndex },
      }));
    const fix = { op: 'apply_batch', input: { label: 'op.fix', operations } };
    return [{ params: { index, type, fix }, refs: [groupRef(placement)] }];
  });
}

/** The tasks of DCS with which a flight attacks nobody by itself, and what gives it somebody. */
const WAITS = ['Ground Attack', 'Pinpoint Strike', 'Runway Attack', 'Intercept', 'Escort'];
const GIVES_A_TARGET = /^(?:attack|bomb|engage|escort)/;

/** A flight without a player that has weapons, and nothing to use them on. */
export function withoutTarget({ state, ours }) {
  return flightsOf(ours)
    .filter((group) => !group.players && WAITS.includes(group.task))
    .filter((group) => !toldTo(state, group).some(({ task, enabled }) => enabled && GIVES_A_TARGET.test(task ?? '')))
    .map((group) => ({ params: { name: group.name, has: group.task }, refs: [groupRef(group)] }));
}
