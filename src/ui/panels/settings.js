/** What is around the groups: the name of the mission, its day and hour, its weather, the side of each country and of each airfield. */
import { loadTables } from '../../core/tables.js';
import { briefing, clock, countriesOfSides } from '../../core/views.js';
import { act, tryTo } from './run.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { baseOption, baseTitle } from '../names.js';
import { button, field, note, section, segmented, select, textField, whenTyped } from '../kit.js';
import { sideLabel, sideMark } from '../side.js';
import { sideOfPlayers } from '../titles.js';
import { hourText, sideName, spoken } from '../words.js';
import { noMission } from './empty.js';
import { lifeButton } from './life.js';
import { stockFields } from './equipment/stock.js';
import { scriptsSection } from './scripts/section.js';
import { weatherSection } from './weather/section.js';
import { sunNote } from './weather/sun.js';

/** @type {import('../shell.js').Panel} */
export const settingsPanel = {
  id: 'settings',
  icon: 'settings',
  shows: app => app.work?.id ?? '',
  render: app => (app.store ? settings(app) : noMission('settings')),
};

function settings(app) {
  const { state } = app.store;
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('settings.title')))),
    el('div', { class: 'mg-pad' }, textField({ label: t('settings.name'), name: 'settings.name', value: briefing(state).title,
      placeholder: app.work.fileName, onChange: title => { act(app, 'set_briefing', { title: title.trim() }, 'op.title'); } }),
    segmented({ label: t('order.side'), name: 'settings.side', value: sideOfPlayers(app) ?? '', onChange: side => app.setWork({ side }),
      options: ['blue', 'red'].map(value => ({ value, label: sideLabel(value) })) }), note(t('settings.side.text'))),
    dateSection(app, clock(state)), weatherSection(app), scriptsSection(app),
    sidesSection(app, countriesOfSides(state)), basesSection(app));
}

// ---- date and hour

function dateSection(app, { date, startS }) {
  const cell = (type, label, value, change) => {
    const control = el('input', { type, name: `settings.${type}`, required: true });
    control.value = value;
    const cellField = field({ label, control });
    // an hour or a day left blank is not one that lacks a figure
    whenTyped(control, isWhole => cellField.refuse(isWhole && control.value ? change(control.value)
      : t(isWhole ? 'settings.empty' : 'settings.incomplete')));
    return cellField;
  };
  const set = input => tryTo(app, 'set_date_time', input, 'op.date');
  return section({ id: 'settings.date', title: t('settings.date'), summary: `${spoken().date(date)}, ${hourText(startS)}`, body: [
    el('div', { class: 'mg-two' }, cell('date', t('settings.day'), date, value => set({ date: value })),
      cell('time', t('settings.hour'), hourText(startS), value => {
        const [hours, minutes] = value.split(':').map(Number);
        return set({ startS: hours * 3600 + minutes * 60 });
      })), ...[sunNote(app)].filter(Boolean)] });
}

// ---- who is on which side

function sidesSection(app, sides) {
  const { countries } = loadTables().countries, nameOf = new Map(Object.entries(countries).map(([name, { id }]) => [id, name]));
  const names = side => sides[side].map(id => nameOf.get(id) ?? `n° ${id}`).sort();
  return section({ id: 'settings.sides', title: t('sides.title'), open: false,
    summary: t('sides.count', { blue: sides.blue.length, red: sides.red.length }),
    body: [...['blue', 'red'].map(side => onSide(side, names(side))), note(t('sides.text')),
      ...mover({ name: 'sides', label: t('sides.country'), choices: Object.entries(countries).sort(([a], [b]) => a.localeCompare(b))
        .map(([name, { id }]) => ({ value: name, label: name, side: ['blue', 'red'].find(side => sides[side].includes(id)) ?? NEUTRAL })),
        move: (country, side) => tryTo(app, 'set_country_side', { country, side }, 'op.sides') })] });
}

/** DCS gives a flight no start on an airfield of the other side. */
function basesSection(app) {
  const { airbases } = app.store.run('list_airbases', { limit: 1000 }), bases = airbases.sort((a, b) => a.name.localeCompare(b.name));
  if (!bases.length) return null;                              // the tables do not know the airfields of every theatre
  const names = side => bases.filter(base => base.side === side).map(({ name }) => baseTitle(name));
  return section({ id: 'settings.bases', title: t('bases.title'), open: false,
    summary: t('sides.count', { blue: names('blue').length, red: names('red').length }),
    body: [onSide('blue', names('blue')), onSide('red', names('red')), note(t('bases.text')),
      ...mover({ name: 'bases', label: t('bases.base'),
        choices: bases.map(({ id, name, side }) => ({ ...baseOption(String(id), name), side })),
        move: (id, side) => tryTo(app, 'set_airbase', { airbaseId: Number(id), side }, 'op.sides'),
        more: id => [el('div', { class: 'mg-row' }, lifeButton(app, { airbaseId: Number(id) })),
          el('p', { class: 'mg-label' }, t('stock.title')), ...stockFields(app, { airbaseId: Number(id) })] })] });
}

const onSide = (side, names) => el('p', { class: 'mg-countries' }, sideMark(side), ' ', el('b', {}, sideName(side)),
  ` ${names.join(', ') || '–'}`);

/** What the user picked last in each list: the drawing after a move shows it again. */
const picked = {};

const NEUTRAL = 'neutrals', SIDES = ['blue', 'red', NEUTRAL];

/**
 * A list by side, those that take part first, and the two other sides that its choice can go to. `move` says why not; `more` is what else
 * can be set of the choice.
 */
function mover({ name, label, choices, move, more = () => [] }) {
  const groups = SIDES.map(side => ({ group: sideName(side), options: choices.filter(one => one.side === side) }))
    .filter(({ options }) => options.length);
  if (!choices.some(({ value }) => value === picked[name])) picked[name] = groups[0].options[0].value;
  const to = side => button({ label: t('sides.to', { side: sideName(side).toLowerCase() }), name: `${name}.${side}`,
    onClick: () => list.refuse(move(picked[name], side)) });
  const about = value => {
    const { side: now } = choices.find(one => one.value === value);
    return [el('div', { class: 'mg-row' }, ...SIDES.filter(side => side !== now).map(to)), ...more(value)];
  };
  const details = el('div', {}, ...about(picked[name])), list = select({ label, name: `${name}.which`, search: true, value: picked[name],
    options: groups, onChange: value => {
      picked[name] = value;
      details.replaceChildren(...about(value));
    } });
  return [list, details];
}
