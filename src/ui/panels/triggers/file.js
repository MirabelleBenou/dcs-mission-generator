/** The triggers of the file, in plain words. They are kept as they are; what they name can be seen on the map. */
import { loadTables } from '../../../core/tables.js';
import { el } from '../../dom.js';
import { language, t } from '../../i18n.js';
import { note } from '../../kit.js';
import { typeName } from '../../names.js';
import { hourText, number, sideName } from '../../words.js';

const MOST_SAID = 80;

/** @param {import('../../app.js').App} app @param {Object[]} all  as `list_triggers` gives those of the file */
export function fileTriggers(app, all) {
  const tables = loadTables(), airports = tables.theatres.theatres[app.store.state.theatre]?.airports ?? {};
  const show = ref => {
    if (ref.kind === 'zone') app.session.selection.set(ref);            // its circle is drawn only then
    app.session.show(ref);
  };
  const lines = all.map(trigger => line(trigger, { tables, airports, show }));
  return el('div', {}, note(t('triggers.kept')), el('ol', { class: 'mg-triggers' }, ...lines));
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
  if (value.ref && value.label) return el('button', { type: 'button', class: 'mg-blank mg-seen', title: t('triggers.show'),
    onclick: () => context.show(value.ref) }, value.label);
  return el('em', {}, valueText(value, context));
}

const WRITTEN = {
  seconds: value => (value >= 120 ? t('triggers.minutes', { count: number(Math.round(value / 6) / 10) }) : `${number(value)} s`),
  clock: hourText,
  metres: value => `${number(Math.round(value))} m`,
  kilograms: value => `${number(value)} kg`,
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
