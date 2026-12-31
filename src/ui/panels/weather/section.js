/** The weather: one of four simple skies, all the settings of DCS, or centres from which DCS makes it. */
import { loadTables } from '../../../core/tables.js';
import { clock, weather } from '../../../core/views.js';
import { simpleSkyOf } from '../../../core/weather.js';
import { tryTo } from '../run.js';
import { t } from '../../i18n.js';
import { note, section, segmented } from '../../kit.js';
import { bearing, number } from '../../words.js';
import { airFields } from './air.js';
import { centreFields, firstCentre } from './centres.js';
import { cloudFields, cloudsText } from './clouds.js';
import { groundWind, windFields } from './wind.js';

const SKIES = ['clear', 'scattered', 'overcast', 'rain'];
/** Where one starts from when the weather is no longer made by DCS. */
const USUAL_SKY = 'scattered';

/** The way of setting a still weather that the user picked. A dynamic one shows by itself: it is a state of the mission. */
const shown = { work: null, mode: null };

/** @param {import('../../app.js').App} app */
export function weatherSection(app) {
  if (shown.work !== app.work.id) Object.assign(shown, { work: app.work.id, mode: null });
  const now = weather(app.store.state), sky = simpleSkyOf(loadTables(), now);
  const where = { theatre: app.store.state.theatre, date: clock(app.store.state).date };
  const set = input => tryTo(app, 'set_weather', input, 'op.weather');
  const mode = now.dynamic ? 'dynamic' : shown.mode ?? (isSimple(now, sky) ? 'simple' : 'preset');
  const toMode = next => {
    if (next === 'dynamic') return set({ mode: next, centres: [firstCentre(app.store.state)] });
    shown.mode = next;
    if (now.dynamic) return set({ mode: 'simple', sky: USUAL_SKY });
    app.show('settings');
  };
  const body = {
    simple: () => [segmented({ label: t('weather.sky'), hideLabel: true, name: 'weather.sky', value: sky ?? '',
      onChange: value => set({ mode: 'simple', sky: value }), options: SKIES.map(value => ({ value, label: t(`weather.sky.${value}`) })) }),
    note(t('weather.simple', { weather: factsOf(app, now) }))],
    preset: () => [...cloudFields(now, set), ...windFields(app, now, set), ...airFields(now, set, where)],
    dynamic: () => [...centreFields(app, now, set), ...airFields(now, set, where)],
  }[mode]();
  return section({ id: 'settings.weather', title: t('settings.weather'), summary: summaryOf(app, now, sky), body: [
    segmented({ label: t('settings.weather'), hideLabel: true, name: 'weather.mode', value: mode, onChange: toMode,
      options: ['simple', 'preset', 'dynamic'].map(value => ({ value, label: t(`weather.mode.${value}`) })) }), ...body] });
}

/** Can the four skies say it all? They have no word for a wind, a fog or another base. */
function isSimple({ cloudBaseM, winds, fog, autoFog, dust, turbulence }, sky) {
  const usual = loadTables().weather.simple[sky];
  return sky && (!usual || usual.baseM === cloudBaseM) && !fog && !autoFog && !dust && !turbulence && winds.every(wind => !wind.speedKmh);
}

/** « Couvert à 900 m, vent de 270° 12 kt, 15 °C, brouillard »: what a simple weather keeps without showing it. */
function factsOf(app, now) {
  const { fog, autoFog, dust, temperatureC } = now;
  return [cloudsText(now), windText(app, now), degrees(temperatureC), (fog || autoFog) && t('weather.fog').toLowerCase(),
    dust && t('weather.dust').toLowerCase()].filter(Boolean).join(', ');
}

/** Short: a phone has little room beside the title. */
function summaryOf(app, now, sky) {
  if (now.dynamic) return t('weather.dynamic.centres', { n: now.centres.length });
  const { cover, rain } = loadTables().weather.presets[now.preset] ?? {}, word = sky ?? (rain ? 'rain' : null);
  const clouds = word ? t(`weather.sky.${word}`) : cover ? t(`weather.cover.${cover}`) : t('weather.oldClouds');
  return `${clouds[0].toUpperCase()}${clouds.slice(1)}, ${windText(app, now)}`;
}

const degrees = celsius => `${number(Math.round(celsius))} °C`;

function windText(app, now) {
  const { fromDeg, knots } = groundWind(app, now);
  return knots ? t('weather.windShort', { from: bearing(fromDeg), knots }) : t('weather.noWind');
}
