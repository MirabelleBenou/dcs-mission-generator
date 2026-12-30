/** What the aircraft of a player has to be set: its radios and the settings of its type. */
import { assign, fromJS, get, isTable, setIn, toJS } from './lua.js';
import { isPlayer } from './kinds.js';
import { typeInfo } from './tables.js';
import { Refusal } from './refusal.js';

const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : null);

/**
 * The radios that a mission can set for a type: `[{ radio, name, bandsMhz, modulations, first, tied, channels }]`. `channels`: those of
 * the DCS editor, by the number of the file; `modulations`: see modulationsAt(); `first`: what the cockpit calls the first of them;
 * `tied`: the channel that follows the frequency of the flight, or null. No band: not known.
 */
export function radiosOf(tables, type) {
  const channels = own(tables.aircraft.types, type)?.radios ?? {},
    known = own(tables.equipment.radios, type) ?? {};
  return Object.entries(channels).map(([radio, usual]) => {
    const { name = null, bandsMhz = [], modulations = [], first = 1, tied = null } = known[radio] ?? {};
    return { radio: Number(radio), name, bandsMhz, modulations, first, tied, channels: { ...usual } };
  });
}

/**
 * What a radio is heard in at a frequency, as DCS says it for each of its bands: one when the band fixes it, two when the player chooses,
 * the usual one first, and none when nobody knows.
 * @param {{ bandsMhz: number[][], modulations: (string | null)[] }} radio  of a radio without bands, the only word is that of all of it
 * @param {number} mhz
 * @returns {('AM' | 'FM')[]}
 */
export function modulationsAt({ bandsMhz, modulations }, mhz) {
  const band = bandsMhz.length ? bandsMhz.findIndex(([low, high]) => mhz >= low && mhz <= high) : 0;
  return modulations[band]?.split(' ') ?? [];
}

/**
 * The modulation of a channel that goes from one frequency to another: what a band alone decides is nobody's choice, so it does not follow
 * into one that has both. Undefined when what was chosen stays.
 */
export function modulationAfter(radio, from, to) {
  const heard = modulationsAt(radio, to);
  return heard.length === 1 || modulationsAt(radio, from).length === 1 ? heard[0] : undefined;
}

/** The settings of a type: `[{ id, name, usual, kind, values }]`; `kind`: `yesNo`, `list` with its `values`, `number` or `text`. */
export function settingsOf(tables, type) {
  const usual = own(tables.aircraft.types, type)?.properties ?? {},
    known = own(tables.equipment.settings, type) ?? {};
  return Object.entries(usual).map(([id, value]) => {
    const { name = null, values = null } = known[id] ?? {},
      plain = { boolean: 'yesNo', number: 'number', string: 'text' }[typeof value];
    return {
      id,
      name,
      usual: value,
      kind: values ? 'list' : plain,
      values: values?.map(([key, label]) => ({ value: key, name: label })) ?? null,
    };
  });
}

/**
 * The unit with some channels of a radio; `usual`: the radios to start from when it has none of its own.
 * Refused: NO_PLAYER_ABOARD, NO_SUCH_RADIO, BAD_FREQUENCY, BAD_VALUE for a channel it has not or a modulation that DCS does not offer.
 * A channel that goes to a band which fixes its modulation takes that one; where it stays, what the file says is left as it is.
 */
export function withRadio(tables, unit, radio, channels, usual) {
  const type = get(unit, 'type'),
    all = radiosOf(tables, type),
    set = all.find((one) => one.radio === radio);
  if (!isPlayer(get(unit, 'skill'))) throw new Refusal('NO_PLAYER_ABOARD', { type });
  if (!set) throw new Refusal('NO_SUCH_RADIO', { type, radio, radios: all.map((one) => one.radio) });
  const count = Object.keys(set.channels).length;
  const tuned = channels.reduce(
    (table, { channel, mhz, modulation, name }, i) => {
      if (channel > count) throw new Refusal('BAD_VALUE', { field: `channels[${i}].channel`, minimum: 1, maximum: count });
      if (set.bandsMhz.length && !set.bandsMhz.some(([low, high]) => mhz >= low && mhz <= high))
        throw new Refusal('BAD_FREQUENCY', { type, radio, bandsMhz: set.bandsMhz });
      const heard = modulationsAt(set, mhz),
        said = get(table, radio, 'modulations', channel),
        was = get(table, radio, 'channels', channel),
        isMoved = said !== undefined && was !== mhz;
      if (modulation !== undefined && heard.length && !heard.includes(modulation))
        throw new Refusal('BAD_VALUE', { field: `channels[${i}].modulation`, allowed: heard });
      const wanted = modulation ?? (isMoved ? modulationAfter(set, was, mhz) : undefined);
      let next = setIn(table, [radio, 'channels', channel], mhz);
      if (wanted !== undefined) next = setIn(next, [radio, 'modulations', channel], wanted === 'FM' ? 1 : 0);
      return name === undefined ? next : setIn(next, [radio, 'channelsNames', channel], name);
    },
    isTable(get(unit, 'Radio')) ? get(unit, 'Radio') : fromJS(usual),
  );
  return assign(unit, { Radio: tuned });
}

/** Refuses a value that the type cannot take, or a setting that it has not. Refused: UNKNOWN_OPTION, BAD_VALUE. */
function requireSetting(settings, type, id, value) {
  const setting = settings.find((one) => one.id === id);
  if (!setting) throw new Refusal('UNKNOWN_OPTION', { type, option: id, options: settings.map((one) => one.id) });
  const field = `options.${id}`,
    { kind, usual, values } = setting;
  if (kind === 'list') {
    if (!values.some((one) => one.value === value)) throw new Refusal('BAD_VALUE', { field, allowed: values.map((one) => one.value) });
    return;
  }
  const wanted = Number.isInteger(usual) ? 'integer' : typeof usual,
    right = wanted === 'integer' ? Number.isSafeInteger(value) && value >= 0 : typeof value === wanted;
  if (!right) throw new Refusal('BAD_VALUE', { field, type: wanted });
}

/** The settings that an aircraft of the file has and that our tables do not know: they can be changed for a value of the same sort. */
function moreSettings(settings, has) {
  const known = new Set(settings.map(({ id }) => id));
  return Object.entries(isTable(has) ? toJS(has) : {}).flatMap(([id, usual]) => (known.has(id) ? [] : [{ id, kind: typeof usual, usual }]));
}

/** The unit with other settings; those that are not given stay, or are the usual ones when the file has none. */
export function withSettings(tables, unit, wanted) {
  const type = get(unit, 'type'),
    settings = settingsOf(tables, type),
    has = get(unit, 'AddPropAircraft'),
    all = [...settings, ...moreSettings(settings, has)];
  for (const [id, value] of Object.entries(wanted)) requireSetting(all, type, id, value);
  const usual = Object.fromEntries(settings.map((one) => [one.id, one.usual]));
  // by its place and not by a key of JavaScript: some settings have a space in their name
  return setIn(unit, ['AddPropAircraft'], assign(isTable(has) ? has : fromJS(usual), wanted));
}

/** Is this an aircraft of our tables? Refused: UNKNOWN_TYPE. */
export function requireKnown(tables, type) {
  const category = ['plane', 'helicopter', 'vehicle'].find((one) => typeInfo(tables, one, type));
  if (!category) throw new Refusal('UNKNOWN_TYPE', { type });
  return category;
}
