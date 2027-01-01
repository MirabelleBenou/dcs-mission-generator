/** A plane and the tanker of its side: the way out when a flight goes beyond its fuel, and the box that sends one by the tanker. */
import { castTankers, fitOf, isRefuelled } from '../../core/refuelling.js';
import { bestTanker, isMetThere, refuelIndex, tankerOf } from '../../core/refuel-point.js';
import { calledAs, supportKind, supports, typesNearest } from '../../core/support.js';
import { loadTables } from '../../core/tables.js';
import { groups } from '../../core/views.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, tick } from '../kit.js';
import { distanceText } from '../units.js';
import { lastForm } from './asked.js';
import { act } from './run.js';

/** Can the last draw be made again with a tanker that serves this type? A training does not say what was asked. */
function canAdd(state, side, type) {
  if (!lastForm(state) || state.meta.generator.order.side !== side) return false;
  const tables = loadTables(), { types } = typesNearest({ state, tables }, { side, kind: 'tanker' });
  return castTankers(tables, types, [type]).casts.length > 0;
}

const addButton = generator => button({ label: t('draw.addTanker'), icon: 'plus', name: 'draw.addTanker', onClick: generator.withTanker });

/** Do all the flights of this type, on the side of the last draw, go by the tanker? */
function allGoByTanker(state, side, type) {
  const goes = groups(state).filter(group => group.side === side && group.units[0]?.type === type);
  return goes.length > 0 && goes.every(group => refuelIndex(state, group) >= 0);
}

/** « Beyond its fuel » as it stands now: a flight that was told to go by the tanker since is not told to plan for more fuel. */
export function fuelTold({ store: { state } }, said) {
  const { code, params: { type } = {} } = said, { side } = state.meta.generator?.order ?? {};
  return code === 'BEYOND_FUEL' && allGoByTanker(state, side, type) ? { ...said, params: { ...said.params, what: 'tanker' } } : said;
}

/**
 * What goes with « beyond its fuel »: a tanker to add, or the box of the one that is there; null when nothing would help.
 * @param {{ code: string, params?: Object }} said @param {import('./order.js').Generator} generator
 */
export function fuelHelp({ store: { state } }, { code, params: { type } = {} }, generator) {
  const tables = loadTables(), { side } = state.meta.generator?.order ?? {};
  if (code !== 'BEYOND_FUEL' || !isRefuelled(tables, type)) return null;
  const isServed = supports(state, side).some(group => supportKind(state, group) === 'tanker'
    && fitOf(tables, group.units[0].type, type).can);
  if (!isServed) return canAdd(state, side, type) ? addButton(generator) : null;
  return allGoByTanker(state, side, type) ? null : note(t('draw.goByTanker'));
}

/** Is this a plane that may go by a tanker: one that is refuelled in flight, with a way, and no tanker itself? */
const mayRefuel = (state, { category, route, units: [{ type } = {}], id }) =>
  category === 'plane' && route.length > 1 && isRefuelled(loadTables(), type) && !supportKind(state, { id });

/**
 * Beside what the check says of a flight that lacks fuel: the way to send it by the tanker of its side, or that it goes by it already.
 * Nothing for a flight that no tanker serves.
 * @param {{ why: string }} said  what the check found of this flight
 * @returns {{ text: string | null, action: Element | null }}
 */
export function fuelAtCheck(app, { why }, groupId) {
  const none = { text: null, action: null };
  if (why !== 'fuel') return none;
  const { state } = app.store, group = groups(state).find(({ id }) => id === groupId);
  if (!group || !mayRefuel(state, group)) return none;
  if (refuelIndex(state, group) >= 0) return { ...none, text: t('check.TOO_FAR.byTanker') };
  const best = bestTanker({ state, tables: loadTables() }, group);
  return best ? { ...none, action: el('button', { type: 'button', class: 'mg-link', name: 'check.refuel',
    onclick: () => act(app, 'set_refuelling', { groupId, tankerId: best.tanker.id }, 'op.refuel') }, t('route.refuel')) } : none;
}

/** Is the tanker there as the flight comes, or how much later than its hours will it be? */
const metText = ({ store: { state }, terrain }, group) => (
  t(isMetThere({ state, terrain }, group) ? 'route.refuel.met' : 'route.refuel.chased'));

/** The box in the route of a plane that a tanker of its side serves; out of it, the button that adds one to a flight that lacks fuel. */
export function refuelPart(app, group, generator) {
  const { state } = app.store, tables = loadTables(), { id: groupId, side, units: [{ type } = {}] } = group;
  if (!mayRefuel(state, group)) return [];
  const isOn = refuelIndex(state, group) >= 0, best = isOn ? null : bestTanker({ state, tables }, group);
  if (!isOn && !best) {
    const isShort = state.meta.generator?.refused?.some(({ code, params }) => code === 'BEYOND_FUEL' && params?.type === type);
    return isShort && canAdd(state, side, type) ? [addButton(generator)] : [];
  }
  const tanker = isOn ? tankerOf(state, group) : best.tanker;
  const text = !tanker ? t('route.refuel.gone') : isOn ? [t('route.refuel.on', { tanker: calledAs(tanker) }), metText(app, group)].join(' ')
    : t('route.refuel.off', { tanker: calledAs(tanker), length: distanceText(best.detourM) });
  return [tick({ label: t('route.refuel'), name: 'route.refuel', value: isOn, onChange: on => act(app, 'set_refuelling',
    { groupId, tankerId: on ? tanker.id : null }, 'op.refuel') || app.show(app.panel) }), note(text)];
}
