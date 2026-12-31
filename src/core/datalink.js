/**
 * Link 16 of the F/A-18C and of the F-16C, and the number of those that serve them, written as the DCS editor writes it: without it, a
 * mission that did not go through the editor has none. Only what an operation made or changed is touched; the settings that a flight has already are kept.
 */
import { assign, fromJS, get, isTable, list, setIn } from './lua.js';
import { indexOf } from './walk.js';
import { withRoot } from './state.js';

const NUMBER_BASE = 0o200;
const HORNET = { settings: { FF1_Channel: 2, FF2_Channel: 3, transmitPower: 0, VOCB_Channel: 5, VOCA_Channel: 4, AIC_Channel: 1 } };
const VIPER = { settings: { transmitPower: 3, specialChannel: 1, fighterChannel: 1, missionChannel: 1 }, extra: { TDOA: true } };
/** Those that serve the others have a number on it and a name to be read there, and no network of their own: read in real missions and in pydcs. */
const NUMBER_ONLY = {};
const LINKED = {
  ...{ 'FA-18C_hornet': HORNET, 'F-16C_50': VIPER },
  ...{ 'E-3A': NUMBER_ONLY, 'E-2C': NUMBER_ONLY, 'KC-135': NUMBER_ONLY, 'S-3B Tanker': NUMBER_ONLY },
};

const linkedUnits = (table) => list(get(table, 'units')).filter((unit) => Object.hasOwn(LINKED, get(unit, 'type')));
/** The number of an aircraft on Link 16, or undefined. */
export const numberOf = (unit) => get(unit, 'AddPropAircraft', 'STN_L16');

/** The number that the editor gives: 200 in octal, more the id of the unit; the next free one if somebody has it. */
function freeNumber(unitId, taken) {
  for (let n = NUMBER_BASE + unitId; ; n++) {
    const text = n.toString(8).padStart(5, '0');
    if (!taken.has(text)) return text;
  }
}

/** « ED » and « 11 » of « Enfield11 »; nothing where a callsign is a number. */
function voiceOf(unit) {
  const name = get(unit, 'callsign', 'name');
  if (typeof name !== 'string') return {};
  const word = name.replace(/[^A-Za-z]/g, '');
  const number = `${get(unit, 'callsign', 2)}${get(unit, 'callsign', 3)}`;
  return { VoiceCallsignLabel: (word[0] + word.at(-1)).toUpperCase(), VoiceCallsignNumber: number };
}

/** The team of a unit, with those who left taken out and those who came added. */
function teamOf(unit, { extra }, mates, gone, isNew) {
  // a copy still names the team of the flight that it was copied from
  const old = list(get(unit, 'datalinks', 'Link16', 'network', 'teamMembers')),
    stays = (id) => (isNew ? mates.includes(id) : !gone.has(id)),
    kept = old.filter((member) => stays(get(member, 'missionUnitId'))),
    known = new Set(kept.map((member) => get(member, 'missionUnitId'))),
    came = mates.filter((id) => !known.has(id)).map((missionUnitId) => ({ ...extra, missionUnitId }));
  const members = [...kept, ...came];
  return Object.fromEntries(members.map((member, i) => [i + 1, member]));
}

function linkOf(unit, kind, { mates, gone, isNew, isLead }) {
  const settings = { ...(kind === VIPER && { flightLead: isLead }), ...kind.settings };
  const old = get(unit, 'datalinks', 'Link16');
  const members = teamOf(unit, kind, mates, gone, isNew);
  if (isTable(old)) return setIn(get(unit, 'datalinks'), ['Link16', 'network', 'teamMembers'], fromJS(members));
  return fromJS({ Link16: { settings, network: { teamMembers: members, donors: {} } } });
}

/** A flight of `after` with the links of those of it that are new, have another type or another callsign, or have other wingmen. */
function linkedFlight(table, was, taken) {
  const before = new Map(list(get(was, 'units')).map((unit) => [get(unit, 'unitId'), unit])),
    units = linkedUnits(table),
    mates = units.map((unit) => get(unit, 'unitId')),
    gone = new Set([...before.keys()].filter((id) => !mates.includes(id))),
    isRegrouped = gone.size > 0 || mates.some((id) => !before.has(id));
  let next = table;
  list(get(table, 'units')).forEach((unit, i) => {
    const kind = LINKED[get(unit, 'type')];
    if (!kind) return;
    const old = before.get(get(unit, 'unitId')),
      isNew = !old || get(old, 'type') !== get(unit, 'type'),
      isRenamed = !isNew && get(old, 'callsign', 'name') !== get(unit, 'callsign', 'name');
    // a file that never had a link keeps its units as they are
    const hasLink = numberOf(unit) !== undefined && (kind === NUMBER_ONLY || isTable(get(unit, 'datalinks')));
    if (!isNew && !(hasLink && (isRenamed || isRegrouped))) return;
    let number = numberOf(unit);
    if (isNew) {
      if (number === undefined || taken.has(number)) number = freeNumber(get(unit, 'unitId'), taken);
      taken.add(number);
    }
    const said = isNew || isRenamed ? voiceOf(unit) : {},
      props = assign(get(unit, 'AddPropAircraft') ?? fromJS({}), { STN_L16: number, ...said });
    if (kind === NUMBER_ONLY) {
      next = setIn(next, ['units', i + 1], assign(unit, { AddPropAircraft: props }));
      return;
    }
    const datalinks = isNew || isRegrouped ? linkOf(unit, kind, { mates, gone, isNew, isLead: i === 0 }) : get(unit, 'datalinks');
    next = setIn(next, ['units', i + 1], assign(unit, { AddPropAircraft: props, datalinks }));
  });
  return next;
}

/** The state where the flights that an operation made or changed have their Link 16. */
export function followLinks(before, after) {
  if (before.docs.mission.root === after.docs.mission.root) return after;
  const { all } = indexOf(after.docs.mission.root),
    was = indexOf(before.docs.mission.root).groups;
  const flights = all.filter(({ id, table }) => was.get(id)?.table !== table && linkedUnits(table).length);
  if (!flights.length) return after;
  // the numbers of those that nobody touched stay theirs
  const old = indexOf(before.docs.mission.root).units,
    taken = new Set(
      all.flatMap(({ table }) => linkedUnits(table).filter((unit) => old.has(get(unit, 'unitId'))).map(numberOf).filter(Boolean)),
    );
  let root = after.docs.mission.root;
  for (const { id, table, path } of flights) {
    const next = linkedFlight(table, was.get(id)?.table, taken);
    if (next !== table) root = setIn(root, path, next);
  }
  return root === after.docs.mission.root ? after : withRoot(after, 'mission', root);
}
