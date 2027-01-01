/** What the cards of the flights have in common: the fields that say who flies what, for what, from where, and the line that sums it up. */
import { CARRIES, FLIGHT_ROLES, isShut, mayHave, modelYear, roleOptionsIn, tooRecent } from '../../core/roles.js';
import { countryHas, loadTables } from '../../core/tables.js';
import { t } from '../i18n.js';
import { note, numberField, select } from '../kit.js';
import { anyTypeName, listText } from '../words.js';
import { SUPPORTS, isPiloted, placesOf, supportOf } from './cards.js';
import { castFor, roleFor, takesMen } from './cast.js';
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
  const types = aircraftChoices(setting, { role: card.role, isAi });
  const isEarly = one => one.role === card.role && one.why?.code === 'NOT_YET';
  const early = type && !isAi && roleOptionsIn(setting.genre, type, year, tables).find(isEarly);
  return {
    type: select({ label: t('flight.type'), name: `order.type.${index}`, search: true, value: (!(isAi && cast) && type) || '',
      categories: aircraftCategories(),
      options: [{ value: '', label: t('order.any') }, ...types], onChange: value => change({ type: value || null }) }),
    count: numberField({ label: t('flight.count'), name: `order.count.${index}`, value: count, min: 1, max: 4, onChange: value =>
      change({ count: value }) }),
    tooRecent: model && note(t('order.tooRecent', { type: anyTypeName(type), model, year })),
    role: select({ label: t('order.role'), name: `order.role.${index}`, value: roleOf(card, setting) ?? '',
      options: [...(isAi ? [] : [usualRole(card, setting)]), ...(type && !isAi ? rolesOfType(type, setting) : rolesOfSide(setting))],
      onChange: value => change({ role: value || undefined }) }),
    early: early && note(t('order.role.early', { year: early.why.params.year })),
    base: baseField(app, card, { index, setting, change }),
  };
}

/** What somebody chose, as long as it holds. */
const roleOf = (card, setting) => (card.role === roleFor(card, setting, loadTables()) ? card.role : undefined);

/** « Attaque de l’objectif (selon la mission) », with what keeps its aircraft from it that year. */
function usualRole({ role: _, ...card }, setting) {
  const tables = loadTables(), usual = roleFor(card, setting, tables);
  if (!usual) return { value: '', label: t('order.role.none') };
  const label = t('order.role.usual', { role: t(`order.role.${usual}`) });
  const why = card.type && roleOptionsIn(setting.genre, card.type, setting.year, tables).find(one => one.role === usual).why;
  return { value: '', label: why ? t('order.role.not', { role: label, why: t(`order.role.${why.code}`, why.params) }) : label };
}

/**
 * The aircraft of a list, for a flight of players or of the AI: those of the year and of the side, by sort, the last ones that were used on
 * the device first; then the other ones, by the year of their model, each with the one reason that counts most: it did not exist yet, or no
 * country of the side has it, or it had no weapon for the role yet.
 */
function aircraftChoices({ genre, side, year }, { role, isAi }) {
  const tables = loadTables(), { types } = tables.aircraft;
  // the countries of the side are those of both periods, as for a ship
  const names = Object.values(tables.countries.sides).flatMap(period => period[side]).filter(name => !name.startsWith('CJTF'));
  const categoryOf = type => (types[type].helicopter ? 'helicopter' : 'plane');
  const whyOther = type => {
    if (tooRecent(type, year, tables)) return t('order.ship.why.since', { from: modelYear(tables, type) });
    if (!names.some(name => countryHas(tables, name, categoryOf(type), type))) return t('order.ship.why.side');
    const why = role && roleOptionsIn(genre, type, year, tables).find(one => one.role === role)?.why;
    return why?.code === 'NOT_YET' ? t('order.role.NOT_YET', why.params) : null;
  };
  const mayDo = type => (role === CARRIES ? takesMen(type, tables) : mayHave(type, role, year, tables));
  // players fly what DCS lets them fly; the AI comes in what can do what it is asked
  const all = Object.keys(types).filter(type => (isAi ? types[type].task && mayDo(type) : types[type].task));
  const whys = new Map(all.map(type => [type, whyOther(type)]));
  const others = all.filter(type => whys.get(type))
    .map(type => ({ value: type, label: t('order.ship.dated', { ship: anyTypeName(type), why: whys.get(type) }) }))
    .sort((a, b) => (modelYear(tables, a.value) ?? 0) - (modelYear(tables, b.value) ?? 0) || a.label.localeCompare(b.label));
  return [...typeChoices(type => whys.get(type) === null, { year }), ...(others.length
    ? [{ group: t('order.type.others'), options: others }] : [])];
}

/**
 * Everything that a player can fly, by sort, the last ones that were used on the device first.
 * @param {(type: string) => boolean} [isGood]
 * @param {{ all?: boolean, year?: number }} [also]  `all`: the types that only the AI flies too; `year`: all of these are in service then,
 *   and the names of the sorts say it
 */
export function typeChoices(isGood = () => true, { all = false, year } = {}) {
  const { types } = loadTables().aircraft;
  const canBe = name => Boolean(all || types[name]?.task) && isGood(name);
  const flown = Object.keys(types).filter(canBe), recent = recentTypes().filter(canBe);
  const optionsOf = names => names.map(name => ({ value: name, label: anyTypeName(name) }));
  const sorts = [['order.planes', false], ['order.helicopters', true]].map(([key, helicopter]) => ({
    group: year ? t(`${key}.year`, { year: String(year) }) : t(key),
    options: optionsOf(flown.filter(name => types[name].helicopter === helicopter))
      .sort((a, b) => a.label.localeCompare(b.label)) }));
  return [{ group: t('order.recent'), options: optionsOf(recent) }, ...sorts].filter(({ options }) => options.length);
}

const roleChoice = (role, why) => ({ value: role, disabled: isShut(why),
  label: why ? t('order.role.not', { role: t(`order.role.${role}`), why: t(`order.role.${why.code}`, why.params) })
    : t(`order.role.${role}`) });

/** Every role is shown: one that the type cannot have is greyed, and says why. */
const rolesOfType = (type, { genre, year }) => roleOptionsIn(genre, type, year, loadTables()).map(({ role, why }) => roleChoice(role, why));

/** What a side has an aircraft for, that year: the draw is to find one. */
const rolesOfSide = setting => (setting.genre === 'transport' ? [CARRIES, ...FLIGHT_ROLES] : FLIGHT_ROLES)
  .filter(role => castFor(role, setting, loadTables()).length).map(role => roleChoice(role));
