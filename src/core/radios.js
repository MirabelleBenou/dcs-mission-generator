/**
 * The frequency of a flight and the channels of its aircraft. The DCS editor ties a channel of most types to the frequency of the flight:
 * it writes that frequency there, and does it again when the frequency changes. So do we, as long as nobody has set the channel to
 * something else. `equipment.json` says which channel (`tied`); a type that DCS ties nothing for keeps its channels.
 */
import { get, isTable, list, setIn } from './lua.js';
import { isPlayer } from './kinds.js';
import { modulationAfter, modulationsAt, radiosOf } from './equipment.js';
import { indexOf } from './walk.js';

/** Frequencies go by the kilohertz. */
export const isSameMhz = (a, b) => Math.abs(a - b) < 0.0005;

/** Can this radio be set there? One whose bands nobody knows is not judged. */
const takes = ({ bandsMhz }, mhz) => !bandsMhz.length || bandsMhz.some(([low, high]) => mhz >= low && mhz <= high);

/** The radios of a type that follow this frequency. */
const tiedTo = (tables, type, mhz) =>
  typeof mhz === 'number' ? radiosOf(tables, type).filter((radio) => radio.tied !== null && takes(radio, mhz)) : [];

/** The channels of a new aircraft, by radio: those of the DCS editor, and the frequency of its flight in the one that follows it. */
export function usualChannels(tables, type, flightMhz) {
  const tied = new Map(tiedTo(tables, type, flightMhz).map((radio) => [radio.radio, radio.tied]));
  return Object.fromEntries(
    radiosOf(tables, type).map(({ radio, channels }) => [
      radio,
      tied.has(radio) ? { ...channels, [tied.get(radio)]: flightMhz } : channels,
    ]),
  );
}

/**
 * The aircraft after the frequency of its flight went from one to another. A channel that somebody set stays: it holds neither the old
 * frequency of the flight nor what the DCS editor gives to the type. A radio that cannot be set to the new one goes back to the latter, and
 * will follow again.
 * @param {object} unit  the Lua table of an aircraft; without radios of its own, as with the AI, nothing changes
 * @param {{ from: number | null, to: number }} change  in MHz
 */
export function followed(tables, unit, { from, to }) {
  if (!isTable(get(unit, 'Radio')) || typeof to !== 'number') return unit;
  const tied = radiosOf(tables, get(unit, 'type')).filter((radio) => radio.tied !== null);
  return tied.reduce((next, radio) => {
    const path = ['Radio', radio.radio, 'channels', radio.tied],
      usual = radio.channels[radio.tied],
      now = get(unit, ...path),
      wanted = takes(radio, to) ? to : usual,
      isFree = typeof now === 'number' && [from, usual].some((mhz) => typeof mhz === 'number' && isSameMhz(now, mhz));
    if (!isFree || isSameMhz(now, wanted)) return next;
    const said = ['Radio', radio.radio, 'modulations', radio.tied],
      modulation = get(unit, ...said) === undefined ? undefined : modulationAfter(radio, now, wanted),
      moved = setIn(next, path, wanted);
    return modulation === undefined ? moved : setIn(moved, said, modulation === 'FM' ? 1 : 0);
  }, unit);
}

/**
 * @typedef {{ channel: number, shown: number, mhz: number, modulation?: 'AM' | 'FM', name?: string, tied: boolean }} Channel
 *   `channel`: its number in the file; `shown`: what the cockpit calls it; `tied`: it follows the frequency of the flight
 * @typedef {{ radio: number, name: string | null, bandsMhz: number[][], modulations: (string | null)[], first: number,
 *   channels: Channel[] }} Radio
 * @typedef {{ flightMhz: number | null, aircraft: { id: number, type: string, player: boolean, radios: Radio[] | null }[],
 *   shared: number[] | null }} FlightRadios
 */

/** The radios of an aircraft of a player, as its file sets them; what the file does not say is what the DCS editor would write. */
function radiosIn(tables, unit, flightMhz) {
  const type = get(unit, 'type'),
    usual = usualChannels(tables, type, flightMhz);
  return radiosOf(tables, type).map(({ radio, tied, first, ...more }) => {
    const own = (field, channel) => get(unit, 'Radio', radio, field, channel);
    const channels = Object.entries(usual[radio]).map(([key, usualMhz]) => {
      const channel = Number(key),
        modulation = { 0: 'AM', 1: 'FM' }[own('modulations', channel)],
        name = own('channelsNames', channel);
      return {
        ...{ channel, shown: channel - 1 + first, mhz: own('channels', channel) ?? usualMhz },
        ...(modulation && { modulation }),
        ...(name && { name }),
        tied: channel === tied,
      };
    });
    return { radio, first, ...more, channels };
  });
}

/**
 * Which frequencies a flight has in its aircraft: the one reading of it, for the screen, the checks and the briefing.
 * @param {number} groupId  a flight
 * @returns {FlightRadios}  `flightMhz`: that of the group, the only one that the AI hears; `radios`: empty for the AI, and for a type that
 *   the mission sets no channel for; null for a type that our tables do not know; `shared`: the frequencies that every player of the
 *   flight finds in a channel, whatever the radio: none without a player, null when one of them flies a type that we do not know
 */
export function radiosOfFlight(state, tables, groupId) {
  const table = indexOf(state.docs.mission.root).groups.get(groupId)?.table,
    said = get(table, 'frequency'),
    flightMhz = typeof said === 'number' ? said : null;
  const aircraft = list(get(table, 'units')).map((unit) => {
    const type = get(unit, 'type'),
      player = isPlayer(get(unit, 'skill')),
      isKnown = Object.hasOwn(tables.aircraft.types, type);
    return { id: get(unit, 'unitId'), type, player, radios: player ? (isKnown ? radiosIn(tables, unit, flightMhz) : null) : [] };
  });
  return { flightMhz, aircraft, shared: sharedBy(aircraft.filter(({ player }) => player)) };
}

/** The channels that follow this frequency, out of the radios of an aircraft. @param {Radio[]} radios @param {number | null} flightMhz */
export const followers = (radios, flightMhz) =>
  flightMhz === null
    ? []
    : radios
        .filter((one) => takes(one, flightMhz))
        .flatMap(({ radio, channels }) => channels.filter(({ tied }) => tied).map((channel) => ({ radio, ...channel })));

function sharedBy(players) {
  if (players.some(({ radios }) => radios === null)) return null;
  const [first = [], ...others] = players.map(({ radios }) => radios.flatMap(({ channels }) => channels.map(({ mhz }) => mhz)));
  const everywhere = first.filter((mhz) => others.every((heard) => heard.some((other) => isSameMhz(other, mhz))));
  return [...new Set(everywhere)].sort((a, b) => a - b);
}

/**
 * Does every player of the flight find this frequency in a channel? `null` when nobody can tell. A flight of the AI has no channel: false.
 * @returns {boolean | null}
 */
export function hasChannelFor(state, tables, groupId, mhz) {
  const { shared } = radiosOfFlight(state, tables, groupId);
  return shared && shared.some((other) => isSameMhz(other, mhz));
}

/** The channels that are set to a modulation which their band has not in DCS: a file can hold one, and nothing here corrects it. */
export const misheard = (radio) =>
  radio.channels.flatMap((one) => {
    const heard = modulationsAt(radio, one.mhz);
    return one.modulation && heard.length && !heard.includes(one.modulation) ? [{ ...one, wanted: heard[0] }] : [];
  });
