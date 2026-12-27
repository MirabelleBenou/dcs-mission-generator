/** How many there are of what a base holds: the aircraft by type, the fuel, and the weapons where the file lists them. */
import { MAX_AMOUNT } from '../../../core/stocks.js';
import { loadTables } from '../../../core/tables.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, note, section, select } from '../../kit.js';
import { anyTypeName, number } from '../../words.js';
import { tryTo } from '../run.js';
import { optionalNumber } from './task_fields.js';

const SHOWN = 12;
const FUELS = ['jet', 'gasoline', 'methanol', 'diesel'];

/**
 * @param {import('../../app.js').App} app
 * @param {{ airbaseId?: number, padId?: number }} place
 * @param {{ aircraft: Object | null, weapons: Object | null, fuelT: Object | null }} amounts  as the core gives them: null without a limit
 */
export function amountsSection(app, place, amounts) {
  const set = change => tryTo(app, 'set_airbase', { ...place, amounts: change }, 'op.stock');
  const counted = [amounts.aircraft && t('stock.aircraft.short', { n: Object.keys(amounts.aircraft).length }),
    amounts.fuelT && t('stock.fuel.short'), amounts.weapons && t('stock.weapons.short')].filter(Boolean);
  return section({ id: 'stock.amounts', title: t('stock.amounts'), open: false, summary: counted.join(', ') || t('stock.noLimit'),
    body: () => [...aircraftFields(amounts.aircraft, set), ...fuelFields(amounts.fuelT, set), ...weaponFields(app, place, amounts, set)] });
}

/** How many there are of the types that nobody named: a list of every aircraft of DCS has the same number for most of them. */
function restOf(aircraft) {
  const count = new Map([[0, stocked().length - Object.keys(aircraft).length]]);
  for (const amount of Object.values(aircraft)) count.set(amount, (count.get(amount) ?? 0) + 1);
  return [...count].reduce((most, one) => (one[1] > most[1] ? one : most))[0];
}

const stocked = () => {
  const { helicopters, planes } = loadTables().dynamicSpawn;
  return [...Object.keys(helicopters), ...Object.keys(planes)];
};

const FLIGHT = 4;

/** The types that are counted apart, and one line for all the others. The first type that is named leaves none of the others. */
function aircraftFields(aircraft, set) {
  const rest = aircraft && restOf(aircraft), named = Object.entries(aircraft ?? {}).filter(([, amount]) => amount !== rest);
  const own = named.map(([type, amount]) => ({ type, amount, name: anyTypeName(type) })).sort((a, b) => a.name.localeCompare(b.name));
  const line = ({ type, amount, name }) => el('div', { class: 'mg-stock' },
    amountField({ label: name, name: `stock.aircraft.${type}`, value: amount ?? undefined, onChange: next =>
      set({ aircraft: { [type]: next } }) }),
    button({ label: t('stock.aircraft.remove', { name }), icon: 'close', iconOnly: true, quiet: true, name: `stock.aircraft.${type}.remove`,
      onClick: () => set({ aircraft: { [type]: rest } }) }));
  const free = stocked().filter(type => !named.some(([one]) => one === type)).map(type => ({ value: type, label: anyTypeName(type) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  // one that has as many as the others would not be told from them
  const add = type => set({ aircraft: { [type]: rest === FLIGHT ? FLIGHT + 1 : FLIGHT }, ...(!aircraft && { otherAircraft: 0 }) });
  const counted = Object.fromEntries(named.filter(([, amount]) => amount !== null));
  return [
    ...own.slice(0, SHOWN).map(line),
    own.length > SHOWN && note(t('stock.aircraft.more', { n: own.length - SHOWN })),
    select({ label: t('stock.aircraft.add'), name: 'stock.aircraft.add', search: true, value: '',
      options: [{ value: '', label: t('stock.aircraft.choose') }, ...free], onChange: type => (type ? add(type) : '') }),
    aircraft ? amountField({ label: t('stock.aircraft.others'), name: 'stock.aircraft.others', value: rest,
      onChange: next => set({ aircraft: counted, otherAircraft: next }) }) : note(t('stock.aircraft.text')),
  ];
}

/** A whole number; what has no limit has none, and gets one as soon as it is typed. */
const amountField = ({ onChange, placeholder = t('stock.noLimit.short'), ...options }) => optionalNumber({ max: MAX_AMOUNT, placeholder,
  ...options, onChange: typed => (typed === undefined ? t('stock.empty') : onChange(Math.round(typed))) });

function fuelFields(fuelT, set) {
  return [el('div', { class: 'mg-two' }, ...FUELS.map(fuel => amountField({ label: t(`stock.fuel.${fuel}`), name: `stock.fuel.${fuel}`,
    unit: 't', value: fuelT?.[fuel], onChange: tons => set({ fuelT: { [fuel]: tons } }) }))),
  !fuelT && note(t('stock.fuel.text'))];
}

/** Our tables have no name for a weapon of a stock: only a list that DCS made can be counted, all of its kinds alike. */
function weaponFields({ store }, place, { weapons }, set) {
  const isListed = store.run('apply_batch', { label: 'op.stock', dryRun: true,
    operations: [{ op: 'set_airbase', input: { ...place, amounts: { weapons: 1 } } }] }).ok;
  if (!isListed) return [note(t('stock.weapons.unknown'))];
  const { kinds, least, most } = weapons ?? {};
  return [amountField({ label: t('stock.weapons'), name: 'stock.weapons', value: weapons && least === most ? most : undefined,
    ...(weapons && { placeholder: `${number(least)}–${number(most)}` }), onChange: amount => set({ weapons: amount }) }),
  weapons && note(t('stock.weapons.kinds', { n: kinds }))];
}
