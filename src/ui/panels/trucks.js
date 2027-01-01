/** The trucks of a pad: one list for each thing that they bring, the usual types first, then the others with why. */
import { PAD_SERVICES, trucksFor, trucksOfPad } from '../../core/pad-trucks.js';
import { loadTables } from '../../core/tables.js';
import { clock, countriesOfSides } from '../../core/views.js';
import { countryOf } from '../../engine/mission.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { note, section, select } from '../kit.js';
import { anyTypeName } from '../words.js';
import { tryTo } from './run.js';

const reasonOf = ({ why, year }) => (why === 'country' ? t('truck.why.country') : t(`order.ship.why.${why}`, { from: year, until: year }));

/**
 * One list for each role.
 * @param {{ country: string, year: number, valueOf: (role: string) => string, noneLabel: string, name: string,
 *   onChange: (role: string, type: string) => void }} options
 */
function truckFields({ country, year, valueOf, noneLabel, name, onChange }) {
  return Object.keys(PAD_SERVICES).map(role => {
    const { usual, others } = trucksFor(loadTables(), role, country, year), value = valueOf(role);
    const other = ({ type, ...why }) => ({ value: type, disabled: why.why === 'country',
      label: t('order.ship.dated', { ship: anyTypeName(type), why: reasonOf(why) }) });
    const chosen = others.find(one => one.type === value);
    const groups = [
      usual.length && { group: t('truck.usual', { year }), options: usual.map(type => ({ value: type, label: anyTypeName(type) })) },
      others.length && { group: t('truck.others'), options: others.map(other) }].filter(Boolean);
    const field = select({ label: t(`truck.${role}`), name: `${name}.${role}`, value,
      options: [{ value: '', label: noneLabel }, ...groups], onChange: type => onChange(role, type) });
    return chosen ? el('div', {}, field, note(t('truck.other', { why: reasonOf(chosen) }))) : field;
  });
}

/** In the order: what the FARP that the draw puts will have; what is left alone is the draw's. */
export function orderTrucks(state, { side, farpTrucks = {} }, year, set) {
  const members = state ? countriesOfSides(state) : { blue: [], red: [] };
  return el('fieldset', { class: 'mg-trucks' }, el('legend', {}, t('truck.title')), ...truckFields({
    country: countryOf(side, members, loadTables().countries), year, name: 'order.truck', noneLabel: t('order.any'),
    valueOf: role => farpTrucks[role] ?? '',
    onChange: (role, type) => {
      const { [role]: _, ...rest } = farpTrucks, next = type ? { ...rest, [role]: type } : rest;
      set({ farpTrucks: Object.keys(next).length ? next : undefined });
    } }));
}

/** On the card of a pad that is in the mission. */
export function truckSection(app, group) {
  if (!group.units.some(({ kind }) => kind === 'Heliports')) return null;
  const { state } = app.store, { roles } = trucksOfPad(state, group);
  const names = Object.values(roles).map(({ type }) => anyTypeName(type));
  return section({ id: 'group.trucks', title: t('truck.title'), summary: names.join(', ') || t('truck.none'), open: false,
    body: () => el('div', {}, ...truckFields({
      country: group.country, year: Number(clock(state).date.slice(0, 4)), name: 'group.truck', noneLabel: t('truck.none'),
      valueOf: role => roles[role]?.type ?? '',
      onChange: (role, type) => tryTo(app, 'set_pad_trucks', { groupId: group.id, trucks: { [role]: type || null } }, 'op.trucks') })) });
}
