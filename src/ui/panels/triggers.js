/** The triggers of the mission, in plain words. They are kept as they are; writing some comes later. */
import { describeTrigger } from '../../core/triggers/describe.js';
import { loadTables } from '../../core/tables.js';
import { triggers } from '../../core/views.js';
import { el } from '../dom.js';
import { language, t } from '../i18n.js';
import { note, planned } from '../kit.js';
import { typeName } from '../names.js';
import { hourText, number, sideName } from '../words.js';
import { noMission } from './empty.js';

const WRITING_FROM = 'MG-V0.3.0';
const MOST_SAID = 80;

/** @type {import('../shell.js').Panel} */
export const triggersPanel = {
  id: 'triggers',
  icon: 'triggers',
  shows: app => app.work?.id ?? '',
  render: app => (app.store ? list(app.store.state) : noMission('triggers')),
};

function list(state) {
  const tables = loadTables(), airports = tables.theatres.theatres[state.theatre]?.airports ?? {};
  const all = triggers(state).map(({ index }) => describeTrigger(state, index, tables)).filter(Boolean);
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('tab.triggers')),
      el('p', {}, all.length ? t('triggers.kept', { n: all.length }) : t('triggers.none')))),
    el('ol', { class: 'mg-triggers' }, ...all.map(trigger => line(trigger, { tables, airports }))),
    el('div', { class: 'mg-pad' }, note(t('triggers.planned')), planned(WRITING_FROM)));
}

function line({ index, name, kind, event, conditions, actions }, context) {
  const { triggerCatalog: catalog } = context.tables, own = names => names?.[language()];
  const when = [own(Object.values(catalog.kinds).find(({ code }) => code === kind)) ?? kind, own(catalog.events[event])]
    .filter(Boolean).join(', ');
  return el('li', {}, el('b', {}, name || t('triggers.unnamed', { index })), el('small', {}, when),
    el('p', {}, el('span', {}, t('triggers.when')), ' ', ...(conditions.length ? sentences(conditions, context) : [t('triggers.always')])),
    el('p', {}, el('span', {}, t('triggers.then')), ' ',
      ...(actions.length ? sentences(actions, context, ', ') : [t('triggers.nothing')])));
}

/** The pieces one after the other; the joins of the conditions stand between them. */
function sentences(pieces, context, between = ' ') {
  return pieces.flatMap((piece, i) => [i > 0 && between, ...said(piece, context)]).filter(Boolean);
}

/** One condition or one action: the sentence of the catalogue, its blanks filled; the name DCS gives it when there is none. */
function said({ code, known, values }, context) {
  const { predicates, joins } = context.tables.triggerCatalog, names = predicates[code] ?? joins[code];
  if (!known || !names) return [code];
  return names[language()].split(/(\{\w+\})/).map(part => {
    const value = /^\{(\w+)\}$/.exec(part);
    return value ? valueNode(values[value[1]], context) : part;
  });
}

/** What is gone, or was never said, is marked: DCS says nothing of it. */
function valueNode(value, context) {
  if (!value || value.missing) return el('em', { class: 'mg-gone' }, `⚠ ${value?.label ?? t('triggers.gone')}`);
  return el('em', {}, valueText(value, context));
}

const WRITTEN = {
  seconds: value => (value >= 120 ? t('triggers.minutes', { count: number(Math.round(value / 6) / 10) }) : `${number(value)} s`),
  clock: hourText,
  metres: value => `${number(Math.round(value))} m`,
  metresPerSecond: value => `${number(Math.round(value * 3.6))} km/h`,
  percent: value => `${number(value)} %`,
  degrees: value => `${number(value)}°`,
  megahertz: value => `${number(value)} MHz`,
  number,
  side: value => (value ? sideName(value).toLowerCase() : t('triggers.anySide')),
  text: value => t('triggers.quoted', { text: shortened(value) }),
  yesNo: value => t(value ? 'triggers.yes' : 'triggers.no'),
};

function valueText({ type, value, label, start }, { tables, airports }) {
  if (label) return label;
  if (type === 'script') return `${t('triggers.lines', { n: value })}${start ? ` (${shortened(start)})` : ''}`;
  if (type === 'airbase') return airports[value] ?? String(value);
  if (type === 'unitType') return typeName(tables, 'vehicle', String(value));
  if (value === null || value === undefined || value === '') return t('triggers.any');
  return WRITTEN[type] ? WRITTEN[type](typeof value === 'string' && type !== 'text' && type !== 'side' ? Number(value) || value : value)
    : String(value);
}

function shortened(text) {
  const whole = String(text ?? '').replace(/\s+/g, ' ').trim();
  return whole.length > MOST_SAID ? `${whole.slice(0, MOST_SAID)}…` : whole;
}
