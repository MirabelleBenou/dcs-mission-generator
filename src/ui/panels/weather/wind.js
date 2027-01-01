/**
 * The winds. DCS takes its setting « at 10 m » for the level of the sea, so over a base it blows harder than what one sets. Here one says
 * the wind that one wants on the base, and the core works out the setting; or one gives the settings, as in DCS.
 */
import { hasGround } from '../../../core/ground.js';
import { baseOfPlayers, groundOf, windWarnings } from '../../../core/weather-base.js';
import { settingFor, windAt } from '../../../core/wind.js';
import { el, icon } from '../../dom.js';
import { t } from '../../i18n.js';
import { baseOption } from '../../names.js';
import { note, numberField, segmented, select } from '../../kit.js';
import { warningText } from '../../refusals.js';
import { sideOfPlayers } from '../../titles.js';
import { bearing, bothWays, number } from '../../words.js';

const KT = 1.852;
/** Where helicopters fly between two places. */
const LOW_FLIGHT_M = 300;
const SEA = 'sea';
/** Lower than this, the wind of 2000 m does not reach the base: to change it leaves the wind of the base as it is. */
const FELT_M = 500;
/** `way`: `base` or `dcs`; `field`: the airfield that the wind is said for, when no flight says it. */
const shown = { work: null, way: 'base', field: SEA };

/** The base that the wind is said for: `{ groundM, name, ofPlayers }`; `groundM` is null when the terrain is not there to tell. */
function baseOf({ store: { state }, terrain, work, ...rest }) {
  if (shown.work !== work.id) Object.assign(shown, { work: work.id, way: 'base', field: SEA });
  const ofPlayers = baseOfPlayers(state, terrain, sideOfPlayers({ store: { state }, work, ...rest })), fields = terrain?.airfields ?? [];
  const field = fields.find(({ id }) => id === (ofPlayers ? ofPlayers.airbaseId : Number(shown.field)));
  if (ofPlayers) return { groundM: ofPlayers.groundM, name: field?.name ?? t('weather.theirBase'), ofPlayers: true };
  if (field) return { groundM: groundOf(terrain, field), name: field.name };
  return { groundM: hasGround(terrain) ? 0 : null, name: t('weather.sea') };
}

/** The wind that blows at 10 m on the base, or its setting when nobody knows how high that is: `{ fromDeg, knots }`. */
export function groundWind(app, { winds }) {
  const real = windAt(winds, baseOf(app).groundM ?? 0);
  return shownWind(real, winds[0]);
}

/** In whole numbers. A calm wind keeps the direction of its setting: it is what somebody types first. */
function shownWind({ fromDeg, speedKmh }, setting) {
  const knots = Math.round(speedKmh / KT);
  return { fromDeg: Math.round(knots ? fromDeg : setting.fromDeg) % 360, knots };
}

/**
 * @param {import('../../app.js').App} app
 * @param {import('../../../core/weather.js').Weather} now
 * @param {(input: Object) => string} set
 */
export function windFields(app, { winds }, set) {
  const base = baseOf(app), { groundM } = base, way = groundM === null ? 'dcs' : shown.way;
  const [low, middle, high] = winds, real = windAt(winds, groundM ?? 0), told = shownWind(real, low);
  const wanted = { speedKmh: real.speedKmh, fromDeg: told.knots ? real.fromDeg : low.fromDeg };
  const alone = settingFor(wanted, middle, groundM ?? 0) !== null;
  const keepsBase = way === 'base' && alone && groundM > FELT_M;
  const setBase = changes => set({ baseWind: { ...wanted, ...changes, groundM } });
  const setOne = ({ altM, fromDeg, speedKmh }) => changes =>
    set({ winds: [{ altM, fromDeg, speedKmh, ...changes }], ...(altM === 2000 && keepsBase && { baseWind: { ...wanted, groundM } }) });
  return [
    el('p', { class: 'mg-label' }, t('weather.wind')),
    groundM !== null && segmented({ label: t('weather.wind'), hideLabel: true, name: 'wind.way', value: way,
      options: ['base', 'dcs'].map(value => ({ value, label: t(`weather.wind.${value}`) })), onChange: value => {
        shown.way = value;
        app.show('settings');
      } }),
    way === 'base' && !base.ofPlayers && fieldList(app),
    way === 'base' ? line({ name: 0, place: t('weather.onBase'), wind: told, change: setBase })
      : line({ name: 0, place: t('weather.ground'), wind: shownWind(low, low), change: setOne(low) }),
    ...[middle, high].map(wind =>
      line({ name: wind.altM, place: `${number(wind.altM)} m`, wind: shownWind(wind, wind), change: setOne(wind) })),
    note(groundM === null ? t('weather.wind.noTerrain') : textOf(way, { ...base, winds, told, alone })),
    warnings(app, winds, groundM ?? 0),
  ].filter(Boolean);
}

function line({ name, place, wind: { fromDeg, knots }, change }) {
  const other = el('span', { class: 'mg-wind-to' }), tell = deg => {
    const arrow = icon('wind');
    arrow.style.transform = `rotate(${deg + 180}deg)`;         // it points to where the wind blows, as the words say
    other.replaceChildren(arrow, t('weather.windTo', bothWays(deg)));
  };
  const from = numberField({ label: t('weather.windFrom', { place }), hideLabel: true, name: `wind.${name}.from`, bare: true,
    value: fromDeg, min: 0, max: 360, unit: '°', says: bearing, onChange: value => change({ fromDeg: value % 360 }) });
  tell(fromDeg);
  from.addEventListener('input', ({ target: { value } }) => /^\s*\d{1,3}\s*$/.test(value) && value <= 360 && tell(Number(value)));
  return el('div', { class: 'mg-wind' }, el('span', {}, place), el('span', { class: 'mg-wind-from' }, t('weather.windOf')), from, other,
    numberField({ label: t('weather.windSpeed', { place }), hideLabel: true, name: `wind.${name}.speed`, bare: true, value: knots, min: 0,
      max: 190, unit: 'kt', onChange: value => change({ speedKmh: value * KT }) }));
}

/** Which airfield the wind is for, as long as no player starts from one. */
function fieldList(app) {
  const fields = app.terrain.airfields.map(({ id, name }) => baseOption(String(id), name))
    .sort((a, b) => a.label.localeCompare(b.label));
  return select({ label: t('weather.base.which'), name: 'wind.field', search: true, value: shown.field,
    options: [{ value: SEA, label: t('weather.sea') }, ...fields], onChange: value => {
      shown.field = value;
      app.show('settings');
    } });
}

/** Where the wind is said for, what DCS is given, and what one meets higher. */
function textOf(way, { name, groundM, winds, told, alone }) {
  const [low] = winds, aloft = Math.round(windAt(winds, groundM, LOW_FLIGHT_M).speedKmh / KT), setting = shownWind(low, low);
  const texts = [t(`weather.wind.${way}.text`, { base: name, altitude: number(Math.round(groundM)), to: bothWays(setting.fromDeg).to,
    setting: number(Math.round(low.speedKmh / KT * 10) / 10), knots: told.knots, aloft })];
  if (way === 'base' && !alone) texts.push(t('weather.wind.high'));
  return texts.join(' ');
}

function warnings({ store: { state } }, winds, groundM) {
  const all = windWarnings(state, winds, groundM);
  return all.length > 0 && el('ul', { class: 'mg-warnings' },
    ...all.map(({ code, ...params }) => el('li', {}, warningText({ code, params }))));
}
