/** The clouds: a preset of DCS, picked by the drawing of its sky, and how high they are. */
import { loadTables } from '../../../core/tables.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { moveByKey, note, numberField, openWindow } from '../../kit.js';
import { number } from '../../words.js';
import { skyPicture } from './sky.js';

const COVERS = ['few', 'scattered', 'broken', 'overcast'];
const NONE = '';

/** « Couvert à 900 m », from what the preset covers; « Ciel clair ». */
export function cloudsText({ preset, cloudBaseM, cloudDensity }) {
  if (!preset && !cloudDensity) return t('weather.clearSky');
  const known = loadTables().weather.presets[preset];
  return t('weather.cloudsAt', { clouds: known ? coverOf(known) : preset ?? t('weather.oldClouds'), base: number(Math.round(cloudBaseM)) });
}

const RE_LABEL = /^(.+) (\d+)$/;

/** The name of a preset in the language of the page, with the number that DCS gives it. */
function nameOf({ label }) {
  const [, kind, n] = RE_LABEL.exec(label);
  return t(`weather.preset.${kind.replaceAll(' ', '')}`, { n });
}

const coverOf = ({ cover, rain }) => t(rain ? 'weather.coverRain' : 'weather.cover', { cover: t(`weather.cover.${cover}`) });

/** @param {import('../../../core/weather.js').Weather} now @param {(input: Object) => string} set */
export function cloudFields(now, set) {
  const { presets } = loadTables().weather, known = presets[now.preset];
  const name = now.preset ? known ? nameOf(known) : now.preset : t(now.cloudDensity ? 'weather.oldClouds' : 'weather.noClouds');
  const pick = preset => set(preset === NONE ? { mode: 'simple', sky: 'clear' } : { mode: 'preset', preset });
  const opener = el('button', { type: 'button', class: 'mg-sky', name: 'weather.preset', 'aria-haspopup': 'dialog',
    onclick: () => openGallery(now, pick) }, pictureOf(now.preset),
  el('span', {}, el('b', {}, name), known && el('small', {}, coverOf(known))), el('span', { class: 'mg-sky-end' }, t('weather.change')));
  return [
    el('div', { class: 'mg-field' }, el('span', { class: 'mg-label' }, t('weather.clouds')), opener),
    !now.preset && now.cloudDensity > 0 && note(t('weather.unknown')),
    known && baseField(now, known, set),
  ].filter(Boolean);
}

const baseField = ({ cloudBaseM, preset }, { baseM: [low, high] }, set) =>
  numberField({ label: t('weather.base', { low: number(low), high: number(high) }), name: 'weather.base', bare: true,
    value: Math.round(cloudBaseM), min: low, max: high, unit: 'm', onChange: value => set({ mode: 'preset', preset, cloudBaseM: value }) });

function pictureOf(preset) {
  const known = loadTables().weather.presets[preset];
  return known || !preset ? skyPicture(preset || 'clear', known ?? null) : el('span', { class: 'mg-no-sky' });
}

/** The window of the skies. The arrows go from one to the next, Enter takes it. */
function openGallery({ preset, cloudDensity }, pick) {
  const now = preset ?? (cloudDensity ? null : NONE);
  const groups = skies((value, ...texts) => tile({ value, chosen: value === now, texts, onClick: () => {
    close();
    if (value !== now) pick(value);
  } }));
  const tiles = groups.flatMap(({ items }) => items), chosen = Math.max(0, tiles.findIndex(item => item.ariaChecked === 'true'));
  const rove = at => at >= 0 && tiles.forEach((item, i) => { item.tabIndex = i === at ? 0 : -1; });
  const gallery = el('div', { class: 'mg-gallery', role: 'radiogroup', 'aria-label': t('weather.clouds'),
    onkeydown: event => rove(moveByKey(event, tiles)) },
  ...groups.flatMap(({ title, items }) => [el('h3', {}, title), el('div', { class: 'mg-skies' }, ...items)]));
  const { close } = openWindow({ title: t('weather.clouds.pick'), body: [gallery], wide: true });
  rove(chosen);
  tiles[chosen].focus();
}

/**
 * No clouds, then the presets of DCS from the least cloudy, those with rain last. `draw(preset, name, detail, nameInDcs)` makes the tile
 * of each.
 */
function skies(draw) {
  const presets = Object.entries(loadTables().weather.presets);
  const drawn = ([value, preset]) => {
    const { label, baseM: [low, high] } = preset;
    return draw(value, nameOf(preset), t('weather.baseRange', { low: number(low), high: number(high) }),
      t('weather.inDcs', { name: label }));
  };
  const groups = [false, true].flatMap(rain => COVERS.map(cover => ({ title: coverOf({ cover, rain }),
    items: presets.filter(([, preset]) => preset.cover === cover && preset.rain === rain).map(drawn) })));
  return [{ title: t('weather.clearSky'), items: [draw(NONE, t('weather.noClouds'), t('weather.noClouds.text'))] },
    ...groups.filter(({ items }) => items.length)];
}

const tile = ({ value, chosen, texts: [name, detail, inDcs], onClick }) => el('button', { type: 'button', role: 'radio',
  name: `preset=${value}`, 'aria-checked': String(chosen), title: inDcs, onclick: onClick },
  pictureOf(value), el('b', {}, name), el('small', {}, detail));
