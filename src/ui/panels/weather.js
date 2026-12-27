/** The weather: a simple sky or a preset of DCS, the winds, the air, what hides the ground. */
import { loadTables } from '../../core/tables.js';
import { tryTo } from './run.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { note, numberField, section, segmented, select, tick } from '../kit.js';
import { number } from '../words.js';

const KT = 1.852;
const WINDS = [0, 2000, 8000];
const SKIES = ['clear', 'scattered', 'overcast', 'rain'];
const COVERS = ['few', 'scattered', 'broken', 'overcast'];
const USUAL_FOG = { visibilityM: 1500, thicknessM: 150 };
const USUAL_DUST = { visibilityM: 1000 };

/** The way of setting the weather that is on the screen, until the user picks another one. */
const shown = { work: null, mode: null };

/** The simple sky that this weather is, or null. */
function skyOf({ preset, cloudDensity }) {
  const { simple } = loadTables().weather;
  if (!preset) return cloudDensity ? null : 'clear';
  return SKIES.find(sky => simple[sky] === preset) ?? null;
}

/** @param {import('../app.js').App} app @param {Object} now  what the view `weather` gives */
export function weatherSection(app, now) {
  if (shown.work !== app.work.id) Object.assign(shown, { work: app.work.id, mode: null });
  const { simple, presets } = loadTables().weather, sky = skyOf(now), known = now.preset in presets;
  const set = input => tryTo(app, 'set_weather', input, 'op.weather');
  const mode = shown.mode ?? (now.dynamic ? 'kept' : sky ? 'simple' : 'preset');
  const toMode = next => {
    shown.mode = next;
    app.show('settings');
  };
  const modes = ['simple', 'preset', ...(now.dynamic || (!sky && !known) ? ['kept'] : [])]
    .map(value => ({ value, label: t(`weather.mode.${value}`) }));
  const body = {
    simple: () => [segmented({ label: t('weather.sky'), hideLabel: true, name: 'weather.sky', value: sky ?? '', onChange: value =>
      set({ mode: 'simple', sky: value }),
      options: SKIES.map(value => ({ value, label: t(`weather.sky.${value}`) })) })],
    preset: () => [presetList(now, presets, preset => set({ mode: 'preset', preset })), known && baseField(now, presets[now.preset], set)],
    kept: () => [note(t(now.dynamic ? 'weather.dynamic' : 'weather.unknown'))],
  }[mode]();
  return section({ id: 'settings.weather', title: t('settings.weather'), summary: weatherText(now, sky, simple), body: [
    segmented({ label: t('settings.weather'), hideLabel: true, name: 'weather.mode', value: mode, options: modes, onChange: toMode }),
      ...body.filter(Boolean),
    ...windFields(now, set), ...airFields(now, set)] });
}

function weatherText({ dynamic, winds, temperatureC }, sky) {
  const cover = dynamic ? t('weather.mode.dynamic') : sky ? t(`weather.sky.${sky}`) : t('weather.mode.preset');
  return `${cover}, ${number(Math.round(winds[0].speedKmh / KT))} kt, ${number(Math.round(temperatureC))} °C`;
}

function presetList({ preset }, presets, change) {
  const line = ([name, { baseM: [low, high] }]) => ({ value: name, label: t('weather.presetLine', { name, low, high }) });
  const groups = [false, true].flatMap(rain =>
    COVERS.map(cover => ({ group: t(rain ? 'weather.coverRain' : 'weather.cover', { cover: t(`weather.cover.${cover}`) }),
    options: Object.entries(presets).filter(([, item]) => item.cover === cover && item.rain === rain).map(line) })))
      .filter(({ options }) => options.length);
  const other = preset in presets ? [] : [{ value: preset ?? '', label: preset ?? t('weather.noPreset') }];
  return select({ label: t('weather.clouds'), name: 'weather.preset', search: true, value: preset ?? '', options: [...other, ...groups],
    onChange: change });
}

const baseField = ({ cloudBaseM, preset }, { baseM: [low, high] }, set) =>
  numberField({ label: t('weather.base', { low, high }), name: 'weather.base', bare: true,
  value: Math.round(cloudBaseM), min: low, max: high, unit: 'm', onChange: cloudBaseM => set({ mode: 'preset', preset, cloudBaseM }) });

function windFields({ winds }, set) {
  const line = altM => {
    const wind = winds.find(item => item.altM === altM), place = altM ? `${number(altM)} m` : t('weather.ground');
    const change = changes => set({ winds: [{ altM, fromDeg: wind.fromDeg, speedKmh: wind.speedKmh, ...changes }] });
    return el('div', { class: 'mg-wind' }, el('span', {}, place),
      numberField({ label: t('weather.windFrom', { place }), hideLabel: true, name: `wind.${altM}.from`, bare: true,
        value: Math.round(wind.fromDeg) % 360, min: 0, max: 359, unit: '°',
        onChange: fromDeg => change({ fromDeg }) }),
      numberField({ label: t('weather.windSpeed', { place }), hideLabel: true, name: `wind.${altM}.speed`, bare: true,
        value: Math.round(wind.speedKmh / KT), min: 0, max: 190, unit: 'kt',
        onChange: knots => change({ speedKmh: knots * KT }) }));
  };
  return [el('p', { class: 'mg-label' }, t('weather.wind')), ...WINDS.map(line)];
}

function airFields({ temperatureC, qnhHpa, fog, dust }, set) {
  const cell = (key, value, min, max, unit, change) =>
    numberField({ label: t(`weather.${key}`), name: `weather.${key}`, bare: true, value, min, max, unit, onChange: change });
  return [
    el('div', { class: 'mg-two' }, cell('temperature', Math.round(temperatureC), -50, 60, '°C', value => set({ temperatureC: value })),
      cell('qnh', Math.round(qnhHpa), 900, 1080, 'hPa', value => set({ qnhHpa: value }))),
    tick({ label: t('weather.fog'), name: 'weather.fog', value: Boolean(fog),
      onChange: on => set(on ? { fog: USUAL_FOG, dust: null } : { fog: null }) }),
    fog && el('div', { class: 'mg-two' },
      cell('visibility', Math.round(fog.visibilityM), 0, 100000, 'm', visibilityM => set({ fog: { ...fog, visibilityM } })),
      cell('thickness', Math.round(fog.thicknessM), 0, 5000, 'm', thicknessM => set({ fog: { ...fog, thicknessM } }))),
    tick({ label: t('weather.dust'), name: 'weather.dust', value: Boolean(dust),
      onChange: on => set(on ? { dust: USUAL_DUST, fog: null } : { dust: null }) }),
    dust && cell('dustVisibility', Math.round(dust.visibilityM), 300, 3000, 'm', visibilityM => set({ dust: { visibilityM } })),
  ].filter(Boolean);
}
