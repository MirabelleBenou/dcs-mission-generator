/**
 * « About »: the legal notices of the page. The licences of Mission Plan and of Mission Generator ask that every interface keeps them; the
 * sentence that names Mission Plan is theirs, word for word, in every language.
 */
import { el } from './dom.js';
import { t } from './i18n.js';
import { triedInDcs } from './home.js';
import { button, openWindow } from './kit.js';
import { openFirstMission } from './first_mission.js';
import { mapCredits } from './rp.js';
import { sourceLine } from './terrain_sources.js';

const MISSION_PLAN = 'https://github.com/MirabelleBenou/dcs-mission-plan';
const CODE = 'https://github.com/MirabelleBenou/dcs-mission-generator';
export const ATTRIBUTION = 'Based on Mission Plan by MirabelleBenou and the 4th VEAW virtual wing — ';
const COPYRIGHT = 'Copyright (C) 2026 MirabelleBenou';
/** What the page is made with: its name, its licence, its address, and the key of what it is for. */
const MADE_WITH = [
  ['pydcs', 'LGPL-3.0-or-later', 'https://github.com/pydcs/dcs', 'about.pydcs'],
  ['dcs-retribution/pydcs', 'LGPL-3.0', 'https://github.com/dcs-retribution/pydcs', 'about.retribution'],
  ['DCS Airfield Charts', 'MIT', 'https://github.com/MirabelleBenou/dcs-airfield-charts', 'about.charts'],
  ['DCS Olympus', null, 'https://github.com/Pax1601/DCSOlympus', 'about.olympus'],
  ['DCS Real Weather', 'MIT', 'https://github.com/evogelsa/DCS-real-weather', 'about.clouds'],
  ['VEAF Mission Creation Tools', null, 'https://github.com/VEAF/VEAF-Mission-Creation-Tools', 'about.wind'],
  ['Goldwolf, DCS Reference Guide', null, `${CODE}/blob/main/assets/views/LICENSE.md`, 'about.views'],
  ['Leaflet', 'BSD-2-Clause', 'https://leafletjs.com', 'about.leaflet'],
  ['MapLibre GL JS', 'BSD-3-Clause', 'https://maplibre.org', 'about.leaflet'],
  ['milsymbol', 'MIT', 'https://github.com/spatialillusions/milsymbol', 'about.symbols'],
  ['Courier Prime, Big Shoulders Stencil Display', 'OFL-1.1', `${CODE}/tree/main/assets/fonts`, 'about.fonts'],
];

const link = address => el('a', { href: address, target: '_blank', rel: 'noopener noreferrer' }, address);
const part = (key, ...body) => el('section', {}, el('h3', {}, t(key)), ...body);

/** @param {import('./app.js').App} app @param {import('./shell.js').Page['build']} build */
export function openAbout({ terrain }, build) {
  const { version, pictogram } = build, { credits, sources = [] } = terrain ?? {};
  openWindow({ title: t('about.title'), wide: true, body: [el('div', { class: 'mg-about-page' },
    el('p', { class: 'mg-about-name' }, el('img', { src: pictogram, alt: '', width: 40, height: 40 }),
      el('span', {}, el('b', {}, t('page.name')), el('span', {}, `${t('family')} · ${version}`))),
    el('p', { class: 'mg-about-based', lang: 'en' }, ATTRIBUTION, link(MISSION_PLAN)),
    el('p', {}, button({ label: t('first.title'), name: 'about.first', onClick: openFirstMission })),
    triedInDcs(build),
    part('about.code', el('p', {}, COPYRIGHT), el('p', {}, t('about.licence'), ' ', link(`${CODE}/blob/main/LICENSE`)),
      el('p', {}, t('about.source'), ' ', link(CODE))),
    part('about.terrain', credits ? sourceLine(credits) : el('p', {}, t('about.noTerrain')),
      sources.length > 0 && el('ul', {}, ...sources.map(source => sourceLine(source, 'li')))),
    part('about.map', el('p', {}, mapCredits())),
    part('about.madeWith', el('ul', {}, ...MADE_WITH.map(([name, licence, address, what]) =>
      el('li', {}, el('b', {}, name), `${licence ? ` (${licence})` : ''} : ${t(what)}. `, link(address))))),
    part('about.dcs', el('p', {}, t('about.dcs.text'))))] });
}
