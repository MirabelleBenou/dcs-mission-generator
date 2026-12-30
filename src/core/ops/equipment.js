/** The radios, the settings and the liveries of a type, and those of the aircraft that are in the mission. */
import { get } from '../lua.js';
import { findUnit, mapUnits, saveGroup } from '../edit.js';
import { callsignNames } from '../callsigns.js';
import { radiosOf, requireKnown, settingsOf, withRadio, withSettings } from '../equipment.js';
import { usualRadio } from '../build.js';
import { isAircraft } from '../kinds.js';
import { liveriesOf } from '../liveries.js';
import { loadoutsOf, stationsOf } from '../loadouts.js';
import { roleOf } from '../tasks.js';
import { typeInfo } from '../tables.js';
import { Refusal } from '../refusal.js';
import { ID, NAME, REFUSALS, defineOp, fields } from './define.js';

/** What can be asked of a type, and how it is answered. */
const LISTS = {
  payloads: ({ tables }, { type, task }) => {
    const all = loadoutsOf(tables, type),
      role = task && roleOf(task);
    return role ? all.filter(({ roles }) => roles.includes(role)) : all;
  },
  weapons: ({ tables }, { type }) => stationsOf(tables, type) ?? [],
  liveries: ({ tables }, { type, country }) => liveriesOf(tables, type, country),
  callsigns: ({ tables }, { type, country }, category) => (isAircraft(category) && callsignNames(tables, country, category, type)) || [],
  radios: ({ tables }, { type }) => radiosOf(tables, type),
  options: ({ tables }, { type }) => settingsOf(tables, type),
  tasks: ({ tables }, { type }, category) =>
    (isAircraft(category) ? typeInfo(tables, category, type).tasks : []).map((task) => ({ task, role: roleOf(task) })),
};

export const listEquipment = defineOp({
  name: 'list_equipment',
  kind: 'read',
  summary: 'Says what a type can be given: loadouts, weapons by station, liveries, callsigns, radios, settings, tasks.',
  input: fields({ type: NAME, what: { enum: Object.keys(LISTS) }, 'country?': NAME, 'task?': NAME }),
  refuses: [REFUSALS.unknownType],
  returns: {
    items:
      'by `what`; an empty list when nobody knows. `country` puts its liveries first, `task` keeps the loadouts for it. The callsigns ' +
      'are the names that the flights of `country` can take: none where they are numbers',
  },
  run(ctx, input) {
    return { items: LISTS[input.what](ctx, input, requireKnown(ctx.tables, input.type)) };
  },
});

const UNITS = { type: 'array', minItems: 1, items: ID };
const CHANGED = 'the ids of the aircraft that were changed';

/** Changes some aircraft; `change` gives the table of one, out of it and its place. Refused: NOT_FOUND, NOT_FOR_CATEGORY. */
function changeAircraft({ state }, unitIds, field, change) {
  const wanted = new Set(unitIds);
  let next = state;
  for (const id of wanted) {
    const { category } = findUnit(state, id);
    if (!isAircraft(category)) throw new Refusal('NOT_FOR_CATEGORY', { field, category });
  }
  for (const placement of new Set(unitIds.map((id) => findUnit(state, id)))) {
    const table = mapUnits(placement.table, (unit) => {
      if (!wanted.has(get(unit, 'unitId'))) return null;
      const changed = change(unit, placement);
      return { [field]: get(changed, field) };
    });
    next = saveGroup(next, placement, table);
  }
  return { state: next, changed: [...wanted].map((id) => ({ kind: 'unit', id })), unitIds: [...wanted] };
}

export const setRadio = defineOp({
  name: 'set_radio',
  touches: true,
  summary: 'Sets channels of a radio in some aircraft; the channels that are not given stay.',
  input: fields({
    unitIds: UNITS,
    radio: { type: 'integer', minimum: 1 },
    channels: {
      type: 'array',
      minItems: 1,
      items: fields({
        channel: { type: 'integer', minimum: 1 },
        mhz: { type: 'number', minimum: 0.1, maximum: 1000 },
        'modulation?': { enum: ['AM', 'FM'] },
        'name?': { type: 'string' },
      }),
    },
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notForCategory,
    { code: 'NO_PLAYER_ABOARD', when: 'DCS keeps the channels of a player alone; the others have the frequency of their group' },
    { code: 'NO_SUCH_RADIO', when: 'the mission does not set such a radio for this type; `radios` gives those it sets' },
    { code: 'BAD_VALUE', when: 'the radio has fewer channels; `maximum` says how many' },
    { code: 'BAD_FREQUENCY', when: 'the radio does not have it; `bandsMhz` gives what it has' },
  ],
  returns: { unitIds: CHANGED },
  run: (ctx, { unitIds, radio, channels }) =>
    changeAircraft(ctx, unitIds, 'Radio', (unit, { category, table }) =>
      withRadio(
        ctx.tables,
        unit,
        radio,
        channels,
        usualRadio(ctx.tables, category, get(unit, 'type'), get(unit, 'skill'), get(table, 'frequency')),
      ),
    ),
});

export const setAircraftOptions = defineOp({
  name: 'set_aircraft_options',
  touches: true,
  summary: 'Changes the settings of the type (filters, doors, helmet…) in some aircraft; those that are not given stay.',
  input: fields({ unitIds: UNITS, options: { type: 'object' } }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.notForCategory,
    { code: 'UNKNOWN_OPTION', when: 'the type has no such setting; `options` gives those it has' },
    { code: 'BAD_VALUE', when: 'the setting does not take this value; `allowed` or `type` says what it takes' },
  ],
  returns: { unitIds: CHANGED },
  run: (ctx, { unitIds, options }) => changeAircraft(ctx, unitIds, 'AddPropAircraft', (unit) => withSettings(ctx.tables, unit, options)),
});
