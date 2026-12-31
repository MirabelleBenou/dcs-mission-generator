/** What the cards of the flights have in common: the fields that say who flies what, for what, from where, and the line that sums it up. */
import { FLIGHT_ROLES, roleOptions, tooRecent } from '../../core/roles.js';
import { loadTables } from '../../core/tables.js';
import { t } from '../i18n.js';
import { note, numberField, select } from '../kit.js';
import { anyTypeName, listText } from '../words.js';
import { SUPPORTS, isPiloted, placesOf, supportOf } from './cards.js';
import { canFly, castFor, roleFor } from './cast.js';
import { baseField } from './order_base.js';
import { recentTypes } from './usual.js';
import { aircraftCategories } from '../sorts.js';

/** « Vol 1 », « Vol 2 »… among those of players; one that the AI flies goes by what it does. */
export function flightTitle(flights, index) {
  const card = flights[index];
  if (!isPiloted(card)) return t(`order.role.${card.role}`);
  return t('order.flight', { index: placesOf(flights, isPiloted).indexOf(index) + 1 });
}

const howMany = (count, what) => `${count}\u00a0×\u00a0${what}`;

/** « 2 × F-100D, attaque, avec couverture », « 4 × Mi-24P, attaque, sans soutien »: all of a flight of players in a line. */
export function pilotedText(flights, index, setting) {
  const card = flights[index], { type, count } = card, tables = loadTables(), role = roleFor(card, setting, tables);
  const helped = SUPPORTS.filter(one => supportOf(flights, index, one) >= 0).map(one => t(`order.with.${one}`));
  const what = howMany(count, type ? anyTypeName(type) : t('order.any'));
  return [`${tooRecent(type, setting.year, tables) ? '⚠ ' : ''}${what}`, role && t(`order.role.${role}.short`),
    helped.length ? t('order.with', { list: listText(helped) }) : t('order.with.nobody')].filter(Boolean).join(', ');
}

/** « 2 × F-4E, au choix du tirage »: what the AI comes in. */
export const aiText = ({ type, count, cast }) => [howMany(count, anyTypeName(type)), cast && t('order.any')].filter(Boolean).join(', ');

/**
 * The fields of a card, by what each one asks: the caller puts them in its order.
 * @param {import('../app.js').App} app
 * @param {import('./cards.js').Card} card
 * @param {{ index: number, setting: import('./cast.js').Setting, change: (changes: Object) => void }} options  `index`: its place in the
 *   list of the order
 */
export function flightFields(app, card, { index, setting, change }) {
  const { type, count, cast } = card, { year } = setting, tables = loadTables(), isAi = !isPiloted(card);
  const model = type && tooRecent(type, year, tables);
  // the AI flies what can do the thing that it is asked; players fly what they want
  const types = typeChoices(isAi ? name => canFly(name, card.role, year, tables) : undefined);
  return {
    type: select({ label: t('flight.type'), name: `order.type.${index}`, search: true, value: (!(isAi && cast) && type) || '',
      categories: aircraftCategories(),
      options: [{ value: '', label: t('order.any') }, ...types], onChange: value => change({ type: value || null }) }),
    count: numberField({ label: t('flight.count'), name: `order.count.${index}`, value: count, min: 1, max: 4, onChange: value =>
      change({ count: value }) }),
    tooRecent: model && note(t('order.tooRecent', { type: anyTypeName(type), model, year })),
    role: select({ label: t('order.role'), name: `order.role.${index}`, value: roleOf(card, setting) ?? '',
      options: [...(isAi ? [] : [usualRole(card, setting)]), ...(type && !isAi ? rolesOfType(type, year) : rolesOfSide(setting))],
      onChange: value => change({ role: value || undefined }) }),
    base: baseField(app, card, { index, setting, change }),
  };
}

/** What somebody chose, as long as it holds. */
const roleOf = (card, setting) => (card.role === roleFor(card, setting, loadTables()) ? card.role : undefined);

/** « Selon la mission : attaque de l’objectif » */
function usualRole({ role: _, ...card }, setting) {
  const usual = roleFor(card, setting, loadTables());
  return { value: '', label: usual ? t('order.role.usual', { role: t(`order.role.${usual}`) }) : t('order.role.none') };
}

/**
 * Everything that a player can fly, for a list; the last ones that were used on the device come first.
 * @param {(type: string) => boolean} [isGood]
 * @param {{ all?: boolean }} [also]  `all`: the types that only the AI flies too
 */
export function typeChoices(isGood = () => true, { all = false } = {}) {
  const { types } = loadTables().aircraft, canBe = name => Boolean(all || types[name]?.task) && isGood(name);
  const flown = Object.keys(types).filter(canBe), recent = recentTypes().filter(canBe);
  const optionsOf = names => names.map(name => ({ value: name, label: anyTypeName(name) }));
  return [...(recent.length ? [{ group: t('order.recent'), options: optionsOf(recent) }] : []),
    ...[['order.planes', false], ['order.helicopters', true]].map(([key, helicopter]) => ({ group: t(key),
      options: optionsOf(flown.filter(name => types[name].helicopter === helicopter)).sort((a, b) => a.label.localeCompare(b.label)) }))
      .filter(({ options }) => options.length)];
}

const roleChoice = (role, why) => ({ value: role, disabled: Boolean(why),
  label: why ? t('order.role.not', { role: t(`order.role.${role}`), why: t(`order.role.${why.code}`, why.params) })
    : t(`order.role.${role}`) });

/** Every role is shown: one that the type cannot have is greyed, and says why. */
const rolesOfType = (type, year) => roleOptions(type, year, loadTables()).map(({ role, why }) => roleChoice(role, why));

/** What a side has an aircraft for, that year: the draw is to find one. */
const rolesOfSide = setting => FLIGHT_ROLES.filter(role => castFor(role, setting, loadTables()).length).map(role => roleChoice(role));
