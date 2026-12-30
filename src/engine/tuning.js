/**
 * Where the frequencies of a flight come from. Those of today come from its rank, and tell nothing; those of a draw of before came from
 * its seed, and tell it to whoever plays every seed again; some were typed by somebody. The notes of a draw say it (`summary.tuned`);
 * where they do not, it is worked out, and what cannot be told counts as old.
 */

import { radiosOf } from '../core/equipment.js';
import { get, list, setIn } from '../core/lua.js';
import { followed, isSameMhz } from '../core/radios.js';
import { typeInfo } from '../core/tables.js';
import { groups } from '../core/views.js';
import { indexOf } from '../core/walk.js';
import { mayBeDrawn, tuneTeam } from './frequencies.js';
import { createRandom } from './random.js';

/** What our core gives to a type whose radio nobody knows. */
const USUAL_MHZ = 251;
/** Played again, an old draw may be a few steps beside what it was: a frequency this close to its own is still counted as its own. */
const DOUBT_MHZ = 6;

/** The frequency of a type, as long as nobody chooses one. */
export const usualMhz = (tables, category, type) => typeInfo(tables, category, type)?.frequencyMhz ?? USUAL_MHZ;

/**
 * @typedef {object} Tuning
 * @property {boolean} isOld one of its radios may still have what the seed of a draw chose
 * @property {boolean} isChosen its own frequency is that of its author
 * @property {number|null} mhz the one that the rule of ranks gave it, when that is known
 *
 * @param {import('../core/state.js').State} state
 * @param {object} tables
 * @returns {{ isCommonOld: boolean, of: (group: import('../core/views.js').GroupView) => Tuning }} of a flight that a draw placed
 */
export function tuningIn(state, tables) {
  const { summary } = state.meta.generator ?? {}, noted = summary?.tuned, { commonMhz } = summary?.package ?? {};
  const notes = Array.isArray(noted?.flights) ? noted.flights.filter(Boolean) : [];
  return {
    isCommonOld: Boolean(commonMhz) && noted?.commonMhz !== commonMhz,
    of: (group) => {
      const note = notes.find(({ groupId }) => groupId === group.id);
      if (!note) return workedOut(state, group, tables);
      const mhz = Number.isFinite(note.mhz) ? note.mhz : null;
      return { isOld: Boolean(note.isOld), isChosen: mhz === null || !isSameMhz(mhz, group.frequencyMhz), mhz };
    },
  };
}

/** What a draw notes of a flight that it leaves as it is; nothing when its frequency may tell an older one. */
export const noteOf = (groupId, { isOld, isChosen, mhz }) => (isOld && !isChosen ? []
  : [{ groupId, mhz, ...(isOld && { isOld }) }]);

/** The part of a flight in the last draw: by its number, or by its name in the notes of before, when they have no number for it. */
export function partIn(generator, { id, name }) {
  const { slots, summary } = generator ?? {};
  const flights = (Array.isArray(summary?.package?.flights) ? summary.package.flights : []).filter(Boolean);
  const numberOf = (flight) => flight.groupId ?? [slots?.[flight.slot]].flat()[0];
  return flights.find((flight) => numberOf(flight) === id)
    ?? flights.find((flight) => numberOf(flight) === undefined && flight.name === name);
}

/** @returns {Tuning} of a flight of which the notes say nothing */
function workedOut(state, group, tables) {
  const { id, category, frequencyMhz: mhz, units: [{ type }] } = group, usual = usualMhz(tables, category, type);
  const isUsual = isSameMhz(mhz, usual), isAlone = isFromDrawWithoutTeam(state, group);
  // a team of before always had other frequencies than the usual ones: whoever has his again was given it back by somebody
  const isLeft = isUsual && !(group.meta?.touched && partIn(state.meta.generator, group));
  const isChosen = !isLeft && (isAlone || !mayBeDrawn(mhz, { category, type }, tables) || isBesideItsDraw(state, group, tables));
  const units = list(get(indexOf(state.docs.mission.root).groups.get(id).table, 'units'));
  const isHeard = units.some((unit) => quietRadio(tables, category, unit, { keptMhz: mhz }) !== unit);
  return { isOld: !isAlone && (isHeard || !(isUsual || isChosen)), isChosen, mhz: isChosen ? null : mhz };
}

/**
 * The radios of an aircraft without what a draw may have put in their channels: these take their usual frequency again. `keptMhz` stays
 * where it is.
 */
export function quietRadio(tables, category, unit, { keptMhz = null } = {}) {
  const type = get(unit, 'type');
  return radiosOf(tables, type).reduce((next, { radio, channels }) => Object.entries(channels).reduce((heard, [channel, usual]) => {
    const path = ['Radio', radio, 'channels', Number(channel)], now = get(heard, ...path);
    const isQuiet = typeof now !== 'number' || isSameMhz(now, usual) || (keptMhz !== null && isSameMhz(now, keptMhz));
    return isQuiet || !mayBeDrawn(now, { category, type }, tables, { isShared: true }) ? heard : setIn(heard, path, usual);
  }, next), unit);
}

/** The same with the frequency of its type for its flight. */
export const usualRadios = (tables, category, unit, mhz) => followed(tables, quietRadio(tables, category, unit),
  { from: mhz, to: usualMhz(tables, category, get(unit, 'type')) });

/** A flight that the last draw placed, when no flight had anything to do for another: no draw ever gave a frequency there. */
function isFromDrawWithoutTeam({ meta: { generator } }, { id }) {
  const { order, slots, summary } = generator ?? {}, asked = order?.players?.flights;
  if (!Array.isArray(asked) || !summary || summary.package) return false;
  return Object.values(slots ?? {}).flat().includes(id) && asked.every((f) => f && f.groupId === undefined && !f.role && !f.crew);
}

/**
 * Is its frequency another one than the last draw gave? The draws of before are played again, as each version did it. They are only
 * believed when they find another frequency of that draw.
 */
function isBesideItsDraw(state, group, tables) {
  const { generator } = state.meta, { order, slots, summary } = generator ?? {}, part = partIn(generator, group);
  if (!group.meta?.touched || !part) return false;
  const all = groups(state), idOf = ({ slot }) => [slots?.[slot]].flat()[0], isNew = (flight) => idOf(flight) !== undefined;
  if (!isNew(part)) return false;
  const placed = new Set(Object.values(slots).flat());
  const taken = all.filter(({ id }) => !placed.has(id)).map((g) => g.frequencyMhz).filter(Boolean);
  const flights = summary.package.flights.map((flight) => ({ ...flight, group: isNew(flight) ? undefined : flight,
    category: tables.aircraft.types[flight.type]?.helicopter ? 'helicopter' : 'plane' }));
  const played = (those, sharedMhz) => {
    const random = createRandom(order.seed, 'radio', 0);
    return tuneTeam(those, { tables, taken, sharedMhz, randomOf: () => random });
  };
  const { commonMhz = null } = summary.package, frequencyOf = (flight) => all.find(({ id }) => id === idOf(flight))?.frequencyMhz;
  const isFound = ({ commonMhz: common, bySlot }, isShared) => (!isShared && common !== null && common === commonMhz)
    || flights.some((flight) => flight.slot !== part.slot && isNew(flight) && bySlot[flight.slot] === frequencyOf(flight));
  const everybody = flights.map((flight) => ({ ...flight, crew: 'players' }));
  const draws = [[everybody], [flights], ...(commonMhz === null ? [] : [[flights, commonMhz]])]
    .map(([those, sharedMhz = null]) => ({ given: played(those, sharedMhz), isShared: sharedMhz !== null }));
  const found = draws.filter(({ given, isShared }) => isFound(given, isShared));
  const mhz = group.frequencyMhz, isFar = ({ given: { bySlot } }) => Math.abs((bySlot[part.slot] ?? mhz) - mhz) > DOUBT_MHZ;
  return found.length > 0 && found.every(isFar);
}
