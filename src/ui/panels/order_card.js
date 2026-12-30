/** What the cards of the flights have in common: the fields that say who flies what, for what, from where, and the line that sums it up. */
import { flightRole, roleOptions, tooRecent } from '../../core/roles.js';
import { loadTables } from '../../core/tables.js';
import { t } from '../i18n.js';
import { note, numberField, segmented, select } from '../kit.js';
import { anyTypeName } from '../words.js';

/** « Ton vol », then « Vol 2 »… One of the AI that came first in an order of before is not that of the user. */
export const flightTitle = ({ flights }, index) => (index === 0 && flights[0].crew !== 'ai' ? t('order.yours')
  : t('order.flight', { index: index + 1 }));

/** « 2 × F-16C (SEAD, IA) », « 4 × F-14B (pilotes) » */
export function flightText(flight, year) {
  const { type, count, crew } = flight, role = flightRole(flight, year, loadTables());
  const more = [role && t(`order.role.${role}.short`), t(`order.crew.${crew ?? 'players'}.short`)].filter(Boolean).join(', ');
  return `${count}\u00a0×\u00a0${anyTypeName(type)} (${more})`;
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
    .map(({ id, name }) => ({ value: String(id), label: name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const unchosen = { value: '', label: t('order.choose', { what: t('order.lack.type') }) };
  return {
    type: select({ label: t('flight.type'), name: `order.type.${index}`, search: true, value: type ?? '',
      options: [...(type ? [] : [unchosen]), ...typeChoices()], onChange: value => change({ type: value }) }),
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

/** Everything that a player can fly. */
function typeChoices() {
  const { types } = loadTables().aircraft, flown = Object.keys(types).filter(name => types[name].task);
  return [['order.planes', false], ['order.helicopters', true]].map(([key, helicopter]) => ({ group: t(key), options: flown
    .filter(name => types[name].helicopter === helicopter).map(name => ({ value: name, label: anyTypeName(name) }))
      .sort((a, b) => a.label.localeCompare(b.label)) }));
}

/** Every role is shown: one that the type cannot have is greyed, and says why. */
const roleChoices = (type, year) => [{ value: '', label: t('order.role.any') }, ...roleOptions(type, year, loadTables())
  .map(({ role, why }) => ({ value: role, disabled: Boolean(why),
    label: why ? t('order.role.not', { role: t(`order.role.${role}`), why: t(`order.role.${why.code}`, why.params) })
      : t(`order.role.${role}`) }))];

/** Has the type more than one role, that year or later? */
export const hasRoles = type => Boolean(type) && roleOptions(type, Infinity, loadTables()).filter(({ why }) => !why).length > 1;
