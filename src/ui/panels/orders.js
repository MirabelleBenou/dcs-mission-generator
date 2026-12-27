/** What a group is told to do and how it shows: rules of engagement, alarm, dispersal, late activation, hidden on the map. */
import { tryTo } from './run.js';
import { listOperations } from '../../core/ops/registry.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { section, select, tick } from '../kit.js';

const ROE = { 2: 'free', 3: 'return', 4: 'hold' };
const ALARM = { 0: 'auto', 1: 'green', 2: 'red' };
const DISPERSAL_S = 600;
/** What the core can write of these two: they are shown as soon as it can. */
const { orders: known } = listOperations().find(({ name }) => name === 'set_group').input.properties;
const LATER = ['immortal', 'invisible'].filter(name => known?.properties[name]);

/** @param {import('../app.js').App} app @param {import('../../core/views.js').GroupView} group */
export function ordersSection(app, group) {
  const { orders, lateActivation, hidden, category } = group;
  const set = changes => tryTo(app, 'set_group', { groupId: group.id, ...changes }, 'op.orders');
  const list = (name, usual, values) => select({ label: t(`orders.${name}`), name: `orders.${name}`, value: String(orders[name] ?? usual),
    options: Object.entries(values).map(([value, key]) => ({ value, label: t(`orders.${name}.${key}`) })),
    onChange: value => set({ orders: { [name]: Number(value) } }) });
  const box = (label, name, value, change) => tick({ label, name: `orders.${name}`, value, onChange: change });
  return section({ id: 'group.orders', title: t('orders.title'), open: false, summary: summaryOf(group), body: [
    category === 'vehicle' && el('div', { class: 'mg-two' }, list('roe', 2, ROE), list('alarm', 0, ALARM)),
    category === 'vehicle' && box(t('orders.disperse'), 'disperse', orders.dispersalS > 0, on => set({ orders: { dispersalS: on ? DISPERSAL_S : 0 } })),
    ...LATER.map(name => box(t(`orders.${name}`), name, Boolean(orders[name]), on => set({ orders: { [name]: on } }))),
    box(t('orders.late'), 'late', lateActivation, on => set({ lateActivation: on })),
    box(t('orders.hidden'), 'hidden', hidden, on => set({ hiddenOnMap: on })),
  ].filter(Boolean) });
}

function summaryOf({ lateActivation, hidden, orders }) {
  const said = [lateActivation && t('orders.late.short'), hidden && t('orders.hidden.short'), orders.alarm === 2 && t('orders.alarm.red.short')];
  return said.filter(Boolean).join(', ') || t('orders.usual');
}
