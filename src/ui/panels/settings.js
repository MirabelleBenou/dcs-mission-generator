/** What is around the groups: the name of the mission, its day and hour, its weather, the side of each country. */
import { loadTables } from '../../core/tables.js';
import { briefing, clock, countriesOfSides, weather } from '../../core/views.js';
import { act, tryTo } from './run.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, field, note, numberField, section, segmented, select, textField, tick } from '../kit.js';
import { sideLabel, sideMark } from '../side.js';
import { sideOfPlayers } from '../titles.js';
import { hourText, number, sideName, spoken } from '../words.js';
import { noMission } from './empty.js';

const KT = 1.852;
const WINDS = [0, 2000, 8000];
const SKIES = ['clear', 'scattered', 'overcast', 'rain'];
const COVERS = ['few', 'scattered', 'broken', 'overcast'];
const USUAL_FOG = { visibilityM: 1500, thicknessM: 150 };
const USUAL_DUST = { visibilityM: 1000 };

/** The way of setting the weather that is on the screen, until the user picks another one. */
const shown = { work: null, mode: null };

/** @type {import('../shell.js').Panel} */
export const settingsPanel = {
  id: 'settings',
  icon: 'settings',
  shows: app => app.work?.id ?? '',
  render: app => (app.store ? settings(app) : noMission('settings')),
};

function settings(app) {
  if (shown.work !== app.work.id) Object.assign(shown, { work: app.work.id, mode: null });
  const { state } = app.store;
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('settings.title')))),
    el('div', { class: 'mg-pad' }, textField({ label: t('settings.name'), name: 'settings.name', value: briefing(state).title,
      placeholder: app.work.fileName, onChange: title => { act(app, 'set_briefing', { title: title.trim() }, 'op.title'); } }),
    segmented({ label: t('order.side'), name: 'settings.side', value: sideOfPlayers(app) ?? '', onChange: side => app.setWork({ side }),
      options: ['blue', 'red'].map(value => ({ value, label: sideLabel(value) })) })),
    dateSection(app, clock(state)), weatherSection(app, weather(state)), sidesSection(app, countriesOfSides(state)));
}

// ---- date and hour

function dateSection(app, { date, startS }) {
  const cell = (type, label, value, change) => {
    const control = el('input', { type, name: `settings.${type}`, required: true });
    control.value = value;
    const cellField = field({ label, control });
    control.addEventListener('change', () => cellField.refuse(control.value ? change(control.value) : t('settings.incomplete')));
    return cellField;
  };
  const set = input => tryTo(app, 'set_date_time', input, 'op.date');
  return section({ id: 'settings.date', title: t('settings.date'), summary: `${spoken().date(date)}, ${hourText(startS)}`, body: [
    el('div', { class: 'mg-two' }, cell('date', t('settings.day'), date, value => set({ date: value })),
      cell('time', t('settings.hour'), hourText(startS), value => {
        const [hours, minutes] = value.split(':').map(Number);
        return set({ startS: hours * 3600 + minutes * 60 });
      }))] });
}

// ---- weather

/** The simple sky that this weather is, or null. */
function skyOf({ preset, cloudDensity }) {
  const { simple } = loadTables().weather;
  if (!preset) return cloudDensity ? null : 'clear';
  return SKIES.find(sky => simple[sky] === preset) ?? null;
}

function weatherSection(app, now) {
  const { simple, presets } = loadTables().weather, sky = skyOf(now), known = now.preset in presets;
  const set = input => tryTo(app, 'set_weather', input, 'op.weather');
  const mode = shown.mode ?? (now.dynamic ? 'kept' : sky ? 'simple' : 'preset');
  const toMode = next => {
    shown.mode = next;
    app.show('settings');
  };
  const modes = ['simple', 'preset', ...(now.dynamic || (!sky && !known) ? ['kept'] : [])].map(value => ({ value, label: t(`weather.mode.${value}`) }));
  const body = {
    simple: () => [segmented({ label: t('weather.sky'), hideLabel: true, name: 'weather.sky', value: sky ?? '', onChange: value => set({ mode: 'simple', sky: value }),
      options: SKIES.map(value => ({ value, label: t(`weather.sky.${value}`) })) })],
    preset: () => [presetList(now, presets, preset => set({ mode: 'preset', preset })), known && baseField(now, presets[now.preset], set)],
    kept: () => [note(t(now.dynamic ? 'weather.dynamic' : 'weather.unknown'))],
  }[mode]();
  return section({ id: 'settings.weather', title: t('settings.weather'), summary: weatherText(now, sky, simple), body: [
    segmented({ label: t('settings.weather'), hideLabel: true, name: 'weather.mode', value: mode, options: modes, onChange: toMode }), ...body.filter(Boolean),
    ...windFields(now, set), ...airFields(now, set)] });
}

function weatherText({ dynamic, winds, temperatureC }, sky) {
  const cover = dynamic ? t('weather.mode.dynamic') : sky ? t(`weather.sky.${sky}`) : t('weather.mode.preset');
  return `${cover}, ${number(Math.round(winds[0].speedKmh / KT))} kt, ${number(Math.round(temperatureC))} °C`;
}

function presetList({ preset }, presets, change) {
  const line = ([name, { baseM: [low, high] }]) => ({ value: name, label: t('weather.presetLine', { name, low, high }) });
  const groups = [false, true].flatMap(rain => COVERS.map(cover => ({ group: t(rain ? 'weather.coverRain' : 'weather.cover', { cover: t(`weather.cover.${cover}`) }),
    options: Object.entries(presets).filter(([, item]) => item.cover === cover && item.rain === rain).map(line) }))).filter(({ options }) => options.length);
  const other = preset in presets ? [] : [{ value: preset ?? '', label: preset ?? t('weather.noPreset') }];
  return select({ label: t('weather.clouds'), name: 'weather.preset', search: true, value: preset ?? '', options: [...other, ...groups], onChange: change });
}

const baseField = ({ cloudBaseM, preset }, { baseM: [low, high] }, set) => numberField({ label: t('weather.base', { low, high }), name: 'weather.base', bare: true,
  value: Math.round(cloudBaseM), min: low, max: high, unit: 'm', onChange: cloudBaseM => set({ mode: 'preset', preset, cloudBaseM }) });

function windFields({ winds }, set) {
  const line = altM => {
    const wind = winds.find(item => item.altM === altM), place = altM ? `${number(altM)} m` : t('weather.ground');
    const change = changes => set({ winds: [{ altM, fromDeg: wind.fromDeg, speedKmh: wind.speedKmh, ...changes }] });
    return el('div', { class: 'mg-wind' }, el('span', {}, place),
      numberField({ label: t('weather.windFrom', { place }), hideLabel: true, name: `wind.${altM}.from`, bare: true, value: Math.round(wind.fromDeg) % 360, min: 0, max: 359, unit: '°',
        onChange: fromDeg => change({ fromDeg }) }),
      numberField({ label: t('weather.windSpeed', { place }), hideLabel: true, name: `wind.${altM}.speed`, bare: true, value: Math.round(wind.speedKmh / KT), min: 0, max: 190, unit: 'kt',
        onChange: knots => change({ speedKmh: knots * KT }) }));
  };
  return [el('p', { class: 'mg-label' }, t('weather.wind')), ...WINDS.map(line)];
}

function airFields({ temperatureC, qnhHpa, fog, dust }, set) {
  const cell = (key, value, min, max, unit, change) => numberField({ label: t(`weather.${key}`), name: `weather.${key}`, bare: true, value, min, max, unit, onChange: change });
  return [
    el('div', { class: 'mg-two' }, cell('temperature', Math.round(temperatureC), -50, 60, '°C', value => set({ temperatureC: value })),
      cell('qnh', Math.round(qnhHpa), 900, 1080, 'hPa', value => set({ qnhHpa: value }))),
    tick({ label: t('weather.fog'), name: 'weather.fog', value: Boolean(fog), onChange: on => set(on ? { fog: USUAL_FOG, dust: null } : { fog: null }) }),
    fog && el('div', { class: 'mg-two' },
      cell('visibility', Math.round(fog.visibilityM), 0, 100000, 'm', visibilityM => set({ fog: { ...fog, visibilityM } })),
      cell('thickness', Math.round(fog.thicknessM), 0, 5000, 'm', thicknessM => set({ fog: { ...fog, thicknessM } }))),
    tick({ label: t('weather.dust'), name: 'weather.dust', value: Boolean(dust), onChange: on => set(on ? { dust: USUAL_DUST, fog: null } : { dust: null }) }),
    dust && cell('dustVisibility', Math.round(dust.visibilityM), 300, 3000, 'm', visibilityM => set({ dust: { visibilityM } })),
  ].filter(Boolean);
}

// ---- sides

function sidesSection(app, sides) {
  const { countries } = loadTables().countries, nameOf = new Map(Object.entries(countries).map(([name, { id }]) => [id, name]));
  const names = side => sides[side].map(id => nameOf.get(id) ?? `n° ${id}`).sort();
  const all = Object.keys(countries).sort().map(name => ({ value: name, label: name }));
  let country = all[0].value;
  const list = select({ label: t('sides.country'), name: 'sides.country', search: true, value: country, options: all, onChange: value => { country = value; } });
  const to = side => button({ label: t('sides.to', { side: sideName(side).toLowerCase() }), name: `sides.${side}`,
    onClick: () => list.refuse(tryTo(app, 'set_country_side', { country, side }, 'op.sides')) });
  return section({ id: 'settings.sides', title: t('sides.title'), open: false,
    summary: t('sides.count', { blue: sides.blue.length, red: sides.red.length }), body: [
      ...['blue', 'red'].map(side => el('p', { class: 'mg-countries' }, sideMark(side), ' ', el('b', {}, sideName(side)), ` ${names(side).join(', ')}`)),
      note(t('sides.text')), list, el('div', { class: 'mg-row' }, to('blue'), to('red'), to('neutrals'))] });
}
