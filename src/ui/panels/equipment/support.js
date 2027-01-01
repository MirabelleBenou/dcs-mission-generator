/** The circuit of a radar aircraft or of a tanker: how it flies, how it is called and found, and whom a tanker serves. */
import { clientsOf } from '../../../core/refuelling.js';
import { indicatedKt, postOf, supportOf, supportTypes, trueKmh } from '../../../core/support.js';
import { freeTacan } from '../../../core/support-place.js';
import { escortTypes } from '../../../core/ops/support.js';
import { modelYear, roleOptions } from '../../../core/roles.js';
import { loadTables } from '../../../core/tables.js';
import { clock, groupById } from '../../../core/views.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, field, note, numberField, section, segmented, select, tick } from '../../kit.js';
import { typeName } from '../../names.js';
import { groupTitle } from '../../titles.js';
import { distanceText, heightField, heightText, speedField, speedText, wayField } from '../../units.js';
import { anyTypeName, bearing, bothWays, number } from '../../words.js';
import { act, tryTo } from '../run.js';
import { callsignFields } from './callsign.js';

const KMH_PER_KT = 1.852;
/** What a step of « Annuler » is called, by the first of these that a change of the circuit holds. */
const STEPS = { type: 'type', headingDeg: 'axis', lengthM: 'length', altM: 'altitude', speedKmh: 'speed', tacan: 'tacan',
  dataLink: 'dataLink', frequencyMhz: 'frequency', modulation: 'modulation', orders: 'orders' };
const stepOf = changes => `op.support.${STEPS[Object.keys(STEPS).find(key => key in changes)] ?? 'circuit'}`;
const SHORTEST_M = 5000, LONGEST_M = 400000;
const FIRST_KT = 100, LAST_KT = 400;

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group  @returns {HTMLElement | null} */
export function supportSection(app, group) {
  const support = supportOf({ state: app.store.state, tables: loadTables() }, group);
  if (!support) return null;
  const { mhz, tacan, kind } = support;
  const summary = [t(`support.${kind}`), mhz !== null && `${number(mhz)} MHz`, tacan && `TACAN ${tacan.channel}${tacan.band}`]
    .filter(Boolean).join(', ');
  return section({ id: 'group.support', title: t('support.title'), summary, body: () => bodyOf(app, group, support) });
}

function bodyOf(app, group, support) {
  const set = changes => tryTo(app, 'set_support', { groupId: group.id, ...changes }, stepOf(changes));
  const tell = changes => tryTo(app, 'set_group', { groupId: group.id, ...changes }, stepOf(changes));
  const { type, circuit, mhz, modulation, dataLink, linkNumber, immortal, invisible, kind } = support;
  return [
    select({ label: t('flight.type'), name: 'support.type', value: type, options: typesFor(app, group, support),
      onChange: next => set({ type: next }) }),
    ...circuitFields(circuit, set),
    ...levelFields(type, circuit, set, () => asNow(app, group).circuit),
    ...callsignFields(app, group, 'support.callsign'),
    el('div', { class: 'mg-two' },
      numberField({ label: t('support.frequency'), name: 'support.mhz', value: mhz ?? '', min: .1, max: 1000, bare: true, unit: 'MHz',
        onChange: frequencyMhz => tell({ frequencyMhz }) }),
      segmented({ label: t('support.modulation'), name: 'support.modulation', value: modulation,
        options: ['AM', 'FM'].map(value => ({ value, label: value })), onChange: value => tell({ modulation: value }) })),
    ...tacanFields(app.store.state, support, set, () => asNow(app, group).tacan),
    dataLink !== null && tick({ label: t('support.dataLink'), name: 'support.dataLink', value: dataLink,
      onChange: on => set({ dataLink: on }) }),
    linkNumber !== null && note(t('support.linkNumber', { number: linkNumber })),
    ...Object.entries({ immortal, invisible }).map(([name, value]) => tick({ label: t(`support.${name}`), name: `support.${name}`, value,
      onChange: on => tell({ orders: { [name]: on } }) })),
    ...escortFields(app, group, support),
    ...(kind === 'tanker' ? clientLines(app, group) : []),
  ].filter(Boolean);
}

/**
 * The support as the mission has it now. A field that is typed in holds the card back: what it says is heard by a card whose height or
 * channel may no longer be those of the mission.
 */
const asNow = ({ store: { state } }, { id }) => supportOf({ state, tables: loadTables() }, groupById(state, id));

/** Those of its country, the usual ones of the year first; the one it is comes along, whatever it is. */
function typesFor(app, { side, country }, { kind, type }) {
  const all = supportTypes({ state: app.store.state, tables: loadTables() }, { side, kind, country }).map(one => one.type);
  return [...new Set([...(all.includes(type) ? [] : [type]), ...all])].map(value => (
    { value, label: typeName(loadTables(), 'plane', value) }));
}

function circuitFields(circuit, set) {
  const { shown, kept, unit } = wayField();
  if (!circuit) return [note(t('support.none')), button({ label: t('support.make'), icon: 'plus', name: 'support.make',
    onClick: () => set({ lengthM: 60000 }) })];
  const { pattern, headingDeg, lengthM } = circuit;
  if (!circuit.to) return [note(t(pattern === 'loop' ? 'support.loop' : 'support.circle')), pattern !== 'loop' && button({ label:
    t('support.toOval'), name: 'support.toOval', onClick: () => set({ lengthM: 60000 }) })];
  return [
    el('div', { class: 'mg-two mg-steps' },
      numberField({ label: t('support.axis'), name: 'support.axis', value: Math.round(headingDeg) % 360, min: 0, max: 359, step: 10,
        unit: '°', says: bearing, onChange: deg => set({ headingDeg: deg }) }),
      numberField({ label: t('support.length'), name: 'support.length', value: shown(lengthM), min: Math.ceil(SHORTEST_M / kept(1)),
        max: Math.floor(LONGEST_M / kept(1)), step: 5, unit, onChange: typed => set({ lengthM: kept(typed) }) })),
    note(t('support.oval', { ...bothWays(headingDeg), length: distanceText(lengthM) })),
  ];
}

/** The height, and the speed that the crews read: another height keeps it, and what the file holds follows. */
function levelFields(type, circuit, set, now) {
  if (!circuit) return [];
  const { altM, speedKmh } = circuit, { shown, kept, unit } = heightField(), post = postOf(loadTables(), type);
  const knots = Math.round(indicatedKt(speedKmh, altM)), step = unit === 'ft' ? 1000 : 500;
  const isBeyond = post && (altM > post.topM || knots < post.hold[0] || knots > post.hold[1]);
  const fast = speedField(), ofKnots = value => fast.shown(value * KMH_PER_KT);
  return [
    el('div', { class: 'mg-two mg-steps' },
      numberField({ label: t('support.height'), name: 'support.height', value: shown(altM), min: shown(500), max: shown(13000), step, unit,
        onChange: typed => set({ altM: kept(typed), speedKmh: trueKmh(indicatedKt(now().speedKmh, now().altM), kept(typed)) }) }),
      numberField({ label: t('support.speed'), name: 'support.speed', value: fast.shown(knots * KMH_PER_KT), min: ofKnots(FIRST_KT),
        max: ofKnots(LAST_KT), step: fast.unit === 'kt' ? 5 : 10, unit: fast.unit,
        onChange: typed => set({ speedKmh: trueKmh(fast.kept(typed) / KMH_PER_KT, now().altM) }) })),
    note([isBeyond && `⚠ ${t('support.beyond')}`,
      post && t('support.holds', { low: speedText(post.hold[0] * KMH_PER_KT), high: speedText(post.hold[1] * KMH_PER_KT),
        top: heightText(post.topM) }),
      t('support.true', { speed: speedText(speedKmh) })].filter(Boolean).join(' ')),
  ];
}

function tacanFields(state, { kind, tacan, hasTacan, type }, set, now) {
  if (kind !== 'tanker') return [];
  if (!hasTacan) return [note(t('support.noTacan', { type: typeName(loadTables(), 'plane', type) }))];
  const lit = tick({ label: t('support.tacan'), name: 'support.tacan', value: Boolean(tacan),
    onChange: on => set({ tacan: on ? freeTacan({ state, tables: loadTables() }) : null }) });
  if (!tacan) return [lit];
  const change = changes => set({ tacan: { ...now(), ...changes } });
  const control = el('input', { type: 'text', name: 'support.tacan.callsign', maxlength: '5', autocomplete: 'off' });
  control.value = tacan.callsign ?? '';
  const sigle = field({ label: t('support.sigle'), control });
  control.addEventListener('change', () => sigle.refuse(change({ callsign: control.value.trim().toUpperCase() })));
  return [lit, el('div', { class: 'mg-two' },
    numberField({ label: t('ship.channel'), name: 'support.tacan.channel', bare: true, value: tacan.channel, min: 1, max: 126,
      onChange: channel => change({ channel }) }),
    segmented({ label: t('support.band'), name: 'support.tacan.band', value: tacan.band,
      options: ['X', 'Y'].map(value => ({ value, label: value })), onChange: band => change({ band }) })), sigle];
}

/** Who goes with it, or the button that puts two fighters behind it. */
function escortFields(app, group, { escortIds }) {
  const { state } = app.store;
  const tables = loadTables(), year = Number(clock(state).date.slice(0, 4));
  // why a fighter is not of the year: it did not exist yet, it was gone, or it had no weapon for that
  const reason = one => {
    const [, , until] = tables.serviceYears.aircraft[one];
    if (modelYear(tables, one) > year) return t('order.ship.why.since', { from: modelYear(tables, one) });
    if (until !== null && until < year) return t('order.ship.why.until', { until });
    const why = roleOptions(one, year, tables).find(option => option.role === 'escort').why;
    return why?.code === 'NOT_YET' ? t('order.role.NOT_YET', why.params) : null;
  };
  if (escortIds.length) {
    const dated = [...new Set(escortIds.map(id => groupById(state, id).units[0].type))]
      .filter(type => Object.hasOwn(tables.serviceYears.aircraft, type) && reason(type));
    return [el('p', { class: 'mg-note' }, t('support.escort'), ' ', ...escortIds.map(id => link(app, groupById(state, id)))),
      ...dated.map(type => note(t('aircraft.dated', { type: anyTypeName(type), why: reason(type), year: String(year) })))];
  }
  const usual = escortTypes({ state, tables }, group).map(one => one.type);
  const others = escortTypes({ state, tables }, group, { anyYear: true }).map(one => one.type).filter(one => !usual.includes(one));
  let [type] = [...usual, ...others];
  if (!type) return [note(t('support.escort.none'))];
  const some = (key, options) => options.length > 0 && { group: t(key), options };
  const dated = value => t('order.ship.dated', { ship: anyTypeName(value), why: reason(value) });
  const lists = [some('order.planes', usual.map(value => ({ value, label: anyTypeName(value) }))),
    some('order.type.others', others.map(value => ({ value, label: dated(value) })))];
  return [select({ label: t('flight.type'), name: 'support.escort.type', value: type, options: lists.filter(Boolean),
    onChange: value => { type = value; } }),
  button({ label: t('support.escort.add'), icon: 'escort', name: 'support.escort', onClick: () =>
    act(app, 'add_escort', { groupId: group.id, type, name: t('support.escort.name', { name: group.name }) }, 'op.addEscort') })];
}

const link = ({ session }, group) => el('button', { type: 'button', class: 'mg-link',
  onclick: () => session.selection.set({ kind: 'group', id: group.id }) }, groupTitle(group));

// ---------------------------------------------------------------- whom it serves

const SIGNS = { yes: '✓', reach: '⚠', other: '✗', never: '✗', unknown: '?' };
const lineOf = ({ fit: { can, why }, reach }) => (can === null ? 'unknown' : can ? (reach ? 'reach' : 'yes') : why);

/** The flights of its side, one line for each answer. */
function clientLines(app, group) {
  const clients = clientsOf({ state: app.store.state, tables: loadTables() }, group);
  const title = el('p', { class: 'mg-label' }, t('support.clients'));
  if (!clients.length) return [title, note(t('support.clients.none'))];
  const lines = Object.entries(SIGNS).map(([key, sign]) => ({ key, sign, some: clients.filter(client => lineOf(client) === key) }))
    .filter(({ some }) => some.length);
  return [
    title,
    el('ul', { class: 'mg-checks', 'data-clients': '' }, ...lines.map(({ key, sign, some }) => el('li', { 'data-clients': key },
      el('i', { 'aria-hidden': 'true' }, sign), el('b', {}, t(`support.clients.${key}`)),
      el('span', {}, some.map(client => clientText(client)).join(' · '))))),
    note(t('support.clients.source')),
  ];
}

/** « FLT-02 (F/A-18C, panier) »; what keeps it from staying behind, when something does. */
function clientText({ group, takes, reach, fit }) {
  const type = typeName(loadTables(), group.category, group.units[0].type);
  const how = fit.can === false && takes === 'none' ? '' : t(`support.takes.${takes ?? 'unknown'}`);
  const why = reach && t(`support.reach.${reach.why}`, { low: speedText(reach.limits.low * KMH_PER_KT),
    high: speedText(reach.limits.high * KMH_PER_KT), top: heightText(reach.limits.topM) });
  return `${group.name} (${[type, how, why].filter(Boolean).join(', ')})`;
}
