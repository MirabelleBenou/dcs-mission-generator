/** The two boxes of « Autres vols de l’IA »: a radar aircraft and a tanker. Each says which one would come, or why there is none. */
import { castTankers, isRefuelled } from '../../core/refuelling.js';
import { LONG_WAY_FROM_ENEMY_M } from '../../core/limits.js';
import { typesNearest } from '../../core/support.js';
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { note, tick } from '../kit.js';
import { typeName } from '../names.js';
import { distanceText } from '../units.js';
import { drawnText } from '../why.js';
import { yearsText } from '../words.js';
import { flightsThere, settingOf, yearFor } from './asked.js';
import { withAircraft } from './cast.js';
import { freshMission } from './fresh.js';

const KINDS = ['awacs', 'tanker'];

/** « Radar volant · Ravitailleur »: those that are asked for. */
export const postsText = order => KINDS.filter(kind => order[kind]).map(kind => t(`order.${kind}`).toLowerCase());

/** @param {import('../app.js').App} app @param {Object} order @param {(changes: Object) => void} change */
export function postFields(app, order, change) {
  const { state = null } = app.store ?? {};
  const boxFor = kind => tick({ name: `order.${kind}`, value: Boolean(order[kind]), onChange: on => change({ [kind]: on }),
    label: el('span', {}, el('b', {}, t(`order.${kind}`)), el('small', {}, comesAs(state, order, kind))) });
  return [el('div', { class: 'mg-supports', role: 'group', 'aria-label': t('support.group') }, el('h4', {}, t('support.group')),
    ...KINDS.map(boxFor), note(t('order.posts.text', { distance: distanceText(LONG_WAY_FROM_ENEMY_M) })))];
}

/** The aircraft that the draw would take, and what it would say. */
function comesAs(state, order, kind) {
  const tables = loadTables(), { side, period } = order, ctx = { state: state ?? freshMission(period, order.date), tables };
  const { types, lacks, years } = typesNearest(ctx, { side, kind, year: yearFor(state, period, order.date) });
  const said = why => drawnText({ role: kind, ...why });
  if (lacks) return said({ code: lacks });
  const named = some => some.map(({ type }) => typeName(tables, 'plane', type)).join(', ');
  const comes = some => (years ? t('order.posts.otherYears', { types: named(some), years: yearsText({ from: years[0], until: years[1] }) })
    : `${named(some)}.`);
  if (kind === 'awacs') return comes(types.slice(0, 1));
  const there = state ? flightsThere(state, side).map(({ units: [{ type }] }) => type) : [];
  const flown = there.length ? there : withAircraft(order.flights, settingOf(state, order), tables).map(({ type }) => type).filter(Boolean);
  const { casts, without } = castTankers(tables, types, flown);
  return [casts.length > 0 && comes(casts), ...without.map(type => said({ code: 'NO_TANKER_FOR', params: { type } })),
    flown.length > 0 && !flown.some(type => isRefuelled(tables, type)) && said({ code: 'NOBODY_REFUELS' })].filter(Boolean).join(' ');
}
