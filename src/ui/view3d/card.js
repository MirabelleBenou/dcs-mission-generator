/** What the view says in words: the chosen unit or building, what one sees from there, the scale, and what is supposed or missing. */
import { loadTables } from '../../core/tables.js';
import { normalDeg } from '../../core/geo.js';
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { threatRange } from '../map/things.js';
import { typeName } from '../names.js';
import { sideMark } from '../side.js';
import { groupTitle } from '../titles.js';
import { distanceText, heightText } from '../units.js';
import { composition, number } from '../words.js';
import { EYE_OVER_UNIT_M } from './camera.js';
import { RADIANS } from './vectors.js';

const RULER_M = [2000, 1000, 500, 200, 100, 50, 20, 10], RULER_PX = 150;

/** « 023° ». @param {number} heading  radians */
const headingText = heading => `${String(Math.round(normalDeg(heading / RADIANS)) % 360).padStart(3, '0')}°`;

/**
 * What is chosen, on one line that a touch unfolds: its side, its name, its altitude, how far it fires.
 * @param {Shown} shown @param {boolean} isOpen @param {{ fold: () => void, close: () => void }} acts
 * @returns {HTMLElement[]}
 *
 * @typedef {{ unit: import('./units.js').ViewUnit|null, building: import('./buildings.js').Building|null, baseM: number,
 *   many: { mates: import('./units.js').ViewUnit[], held: import('../held.js').Held, name: string } | null }} Shown
 *   `many`: a whole group or site is in hand; `unit` is then the one from which one looks
 */
export function cardOf({ unit, building, many, baseM }, isOpen, { fold, close }) {
  if (!unit && !building) return [];
  const title = building ? t(building.shelter ? 'view3d.shelter' : 'view3d.building')
    : many?.name ?? typeName(loadTables(), unit.group.category, unit.view.type);
  const facts = building ? sizeText(building) : factsOf(unit, baseM).join(' · ');
  const line = el('button', { type: 'button', class: 'mg-3d-line', name: 'view3d.card', 'aria-expanded': String(isOpen), onclick: fold },
    unit && sideMark(unit.group.side), el('b', {}, title), el('span', {}, facts), icon(isOpen ? 'down' : 'up'));
  if (!isOpen) return [line];
  const cross = button({ label: t('kit.close'), icon: 'close', iconOnly: true, quiet: true, name: 'view3d.forget', onClick: close });
  return [line, cross,
    el('div', { class: 'mg-3d-more' }, ...(building ? aboutBuilding(building) : many ? aboutMany(many) : aboutUnit(unit)))];
}

/** What the panel does not know of what is chosen. @param {Shown} shown @returns {string} */
export function factsText({ unit, many, baseM }) {
  return unit ? [...(many ? [] : [unitText(unit), headingOf(unit)]), ...factsOf(unit, baseM)].filter(Boolean).join(' · ') : '';
}

const unitText = ({ group, view }) => group.units.length > 1
  && t('view3d.unitOf', { place: group.units.findIndex(({ id }) => id === view.id) + 1, count: group.units.length });
const headingOf = ({ turn }) => t('view3d.heading', { heading: headingText(turn) });

/** How high it is, and how far it fires. */
function factsOf({ group, y, groundY, flying }, baseM) {
  const rangeM = threatRange(group, loadTables());
  return [t(flying ? 'view3d.altitude.flying' : 'view3d.altitude', { altitude: heightText(y + baseM), above: heightText(y - groundY) }),
    rangeM > 0 && t('view3d.range', { range: distanceText(rangeM) })].filter(Boolean);
}

const aboutUnit = unit => [el('p', {}, [groupTitle(unit.group), unitText(unit)].filter(Boolean).join(', ')), el('p', {}, headingOf(unit))];

/** What a group or a site is made of, and what the next touch gives. */
function aboutMany({ mates, held }) {
  const made = [...new Set(mates.map(({ group }) => group))].map(composition).join(', ');
  return [el('p', {}, made), el('p', {}, t(`view3d.again.${held.level}`))];
}

const sizeText = ({ lengthM, widthM, heightM }) => t('view3d.dimensions', { length: Math.round(lengthM), width: Math.round(widthM),
  height: number(heightM) });
const aboutBuilding = ({ shelter }) => [el('p', {}, t(shelter ? 'view3d.shelter.source' : 'view3d.building.source'))];

/**
 * From a unit: where one looks, then the place of the eye. Null around the table.
 * @param {import('./camera.js').Camera} camera
 */
export const sightText = ({ mode, look }) => (mode !== 'unit' ? null
  : [t('view3d.looking', { heading: headingText(look.heading) }), t('view3d.overUnit', { up: heightText(EYE_OVER_UNIT_M) })]);

/** The scale, how much the units are grown, and what is only supposed. */
export function createRuler() {
  const length = el('b'), bar = el('i'), about = el('span'), element = el('div', { class: 'mg-3d-ruler' }, length, bar, about);
  return {
    element,
    /** @param {import('./camera.js').Camera} camera @param {{ growth: number, supposed: string[] }} what */
    show(camera, { growth, supposed }) {
      const { distanceM, focalPx } = camera.frame, pixel = distanceM / focalPx;
      const metres = RULER_M.find(value => value / pixel < RULER_PX) ?? RULER_M.at(-1);
      const size = growth > 1.05 ? t('view3d.grown', { times: number(Math.round(growth * 10) / 10) }) : t('view3d.realSize');
      element.hidden = camera.mode !== 'table';
      say(length, distanceText(metres));
      bar.style.width = `${metres / pixel}px`;
      say(about, [size, supposed.length > 0 && t('view3d.supposed', { what: supposed.map(key => t(`view3d.supposed.${key}`)).join(', ') })]
        .filter(Boolean).join(' · '));
    },
  };
}

/** Writes only what changed: a picture is drawn many times a second. */
export function say(element, text) {
  if (element.textContent !== text) element.textContent = text;
}
