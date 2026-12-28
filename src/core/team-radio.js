/**
 * The frequency that the flights of players of a team share. The draw notes which one it is, and puts it in their channels; somebody may
 * have taken it out since. It is only one as long as they all have it.
 */
import { isSameMhz, radiosOfFlight } from './radios.js';

/**
 * @typedef {{ group: import('./views.js').GroupView, unitIds: number[], radio: number, channel: number }} Lack  a flight that lost it, or
 *   some of its aircraft, and the channel where it goes
 * @param {import('./state.js').State} state
 * @param {object} tables
 * @param {import('./team.js').Team | null} team
 * @returns {{ mhz: number, without: Lack[] } | null}  null when nobody shares one: fewer than two flights of players, or none that all
 *   their radios take. Whoever has no channel for it turns a knob, and is not told to have lost it
 */
export function commonOf(state, tables, team) {
  const mhz = team?.commonMhz ?? null,
    flights = (team?.members ?? []).filter(({ crew }) => crew === 'players').map(({ group }) => group);
  if (mhz === null || flights.length < 2) return null;
  return { mhz, without: flights.flatMap((group) => lackOf(state, tables, group, mhz)) };
}

function lackOf(state, tables, group, mhz) {
  const without = radiosOfFlight(state, tables, group.id)
    .aircraft.filter(({ radios }) => radios && !radios.some(({ channels }) => channels.some((one) => isSameMhz(one.mhz, mhz))))
    .map(({ id, radios }) => ({ id, place: placeIn(radios, mhz) }))
    .filter(({ place }) => place);
  if (!without.length) return [];
  const [{ place }] = without,
    isThere = (other) => other.radio === place.radio && other.channel === place.channel;
  return [{ group, unitIds: without.filter((one) => isThere(one.place)).map(({ id }) => id), ...place }];
}

/**
 * Where a shared frequency goes: the second channel of the first radio that takes it, since the first is that of the flight.
 * @param {{ radio: number, bandsMhz: number[][], channels: { channel: number }[] }[]} radios
 * @returns {{ radio: number, channel: number } | null}
 */
export function placeIn(radios, mhz) {
  const found = radios.find(({ bandsMhz, channels }) => channels.length > 1 && bandsMhz.some(([low, high]) => mhz >= low && mhz <= high));
  return found ? { radio: found.radio, channel: found.channels[1].channel } : null;
}
