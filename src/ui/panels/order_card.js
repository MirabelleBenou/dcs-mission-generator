/** What the cards of the flights have in common: the fields that say who flies what, for what, from where, and the line that sums it up. */
import { flightRole, roleOptions, tooRecent } from '../../core/roles.js';
import { shortRunwayM } from '../../core/runways.js';
import { loadTables } from '../../core/tables.js';
import { t } from '../i18n.js';
import { note, numberField, segmented, select } from '../kit.js';
import { distanceText } from '../units.js';
import { anyTypeName } from '../words.js';
import { recentTypes } from './usual.js';

/** « Vol principal », then « Vol 2 »… */
export const flightTitle = index => (index === 0 ? t('order.main') : t('order.flight', { index: index + 1 }));

/** « 2 × F-16C (SEAD, IA) », « 2 × au choix du tirage (joueurs) » */
export function flightText(flight, year) {
  const { type, count, crew } = flight, role = type ? flightRole(flight, year, loadTables()) : flight.role;
  const more = [role && t(`order.role.${role}.short`), t(`order.crew.${crew ?? 'players'}.short`)].filter(Boolean).join(', ');
  return `${count}\u00a0×\u00a0${type ? anyTypeName(type) : t('order.any')} (${more})`;
}

export const baseName = (app, airfieldId) => app.terrain?.airfields.find(({ id }) => id === airfieldId)?.name;

/** All of a card in a line. */
export const cardText = (app, flight, year) => [`${tooRecent(flight.type, year, loadTables()) ? '⚠ ' : ''}${flightText(flight, year)}`,
  baseName(app, flight.airfieldId)].filter(Boolean).join(', ');

/**
 * The fields of a card, by what each one asks: the caller puts them in its order.
 * @param {import('../app.js').App} app
 * @param {import('./presets.js').Card} flight
 * @param {{ index: number, year: number, change: (changes: Object) => void }} options
 */
export function flightFields(app, flight, { index, year, change }) {
  const { type, count, airfieldId, crew = 'players' } = flight, model = type && tooRecent(type, year, loadTables());
  const bases = (app.terrain?.airfields ?? []).filter(({ stands }) => stands.length)
    .map(airfield => ({ value: String(airfield.id), label: fieldLabel(airfield, type) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return {
    type: select({ label: t('flight.type'), name: `order.type.${index}`, search: true, value: type ?? '',
      options: [{ value: '', label: t('order.any') }, ...typeChoices()], onChange: value => change({ type: value || null }) }),
    count: numberField({ label: t('flight.count'), name: `order.count.${index}`, value: count, min: 1, max: 4, onChange: value =>
      change({ count: value }) }),
    tooRecent: model && note(t('order.tooRecent', { type: anyTypeName(type), model, year })),
    role: type && select({ label: t('order.role'), name: `order.role.${index}`, value: flightRole(flight, year, loadTables()) ?? '',
      options: roleChoices(type, year), onChange: value => change({ role: value || undefined }) }),
    crew: segmented({ label: t('order.crew'), name: `order.crew.${index}`, value: crew, onChange: value =>
      change({ crew: value === 'ai' ? value : undefined }),
      options: ['players', 'ai'].map(value => ({ value, label: t(`order.crew.${value}`) })) }),
    base: select({ label: t('order.base'), name: `order.base.${index}`, search: true, value: String(airfieldId ?? ''),
      options: [{ value: '', label: t('order.any') }, ...bases], onChange: value => change({ airfieldId: Number(value) || null }) }),
  };
}

/** The name of an airfield, and its runway when that is short for this type: the user may still have it. */
function fieldLabel(airfield, type) {
  const category = loadTables().aircraft.types[type]?.helicopter ? 'helicopter' : 'plane';
  const lengthM = type && shortRunwayM(airfield, { type, category }, loadTables());
  return lengthM ? t('base.runway', { base: airfield.name, length: distanceText(lengthM), type: anyTypeName(type) }) : airfield.name;
}

/** Everything that a player can fly, for a list; the last ones that were used on the device come first. */
export function typeChoices() {
  const { types } = loadTables().aircraft, flown = Object.keys(types).filter(name => types[name].task), recent = recentTypes();
  const optionsOf = names => names.map(name => ({ value: name, label: anyTypeName(name) }));
  return [...(recent.length ? [{ group: t('order.recent'), options: optionsOf(recent) }] : []),
    ...[['order.planes', false], ['order.helicopters', true]].map(([key, helicopter]) => ({ group: t(key),
      options: optionsOf(flown.filter(name => types[name].helicopter === helicopter)).sort((a, b) => a.label.localeCompare(b.label)) }))];
}

/** Every role is shown: one that the type cannot have is greyed, and says why. */
const roleChoices = (type, year) => [{ value: '', label: t('order.role.any') }, ...roleOptions(type, year, loadTables())
  .map(({ role, why }) => ({ value: role, disabled: Boolean(why),
    label: why ? t('order.role.not', { role: t(`order.role.${role}`), why: t(`order.role.${why.code}`, why.params) })
      : t(`order.role.${role}`) }))];

/** Has the type more than one role, that year or later? */
export const hasRoles = type => Boolean(type) && roleOptions(type, Infinity, loadTables()).filter(({ why }) => !why).length > 1;
