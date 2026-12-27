/** What the view says in words: the chosen unit or building, what one sees from there, the scale, and what is supposed or missing. */
import { loadTables } from '../../core/tables.js';
import { normalDeg } from '../../core/geo.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, numberField } from '../kit.js';
import { threatRange } from '../map/things.js';
import { typeName } from '../names.js';
import { sideMark } from '../side.js';
import { groupTitle } from '../titles.js';
import { distanceText, heightText } from '../units.js';
import { composition, number } from '../words.js';
import { EYE_OVER_UNIT_M, HELICOPTER, HELICOPTER_UP_M } from './camera.js';
import { RADIANS } from './vectors.js';

const KM = 1000;
const RULER_M = [2000, 1000, 500, 200, 100, 50, 20, 10], RULER_PX = 150;

/** « 023° ». @param {number} heading  radians */
const headingText = heading => `${String(Math.round(normalDeg(heading / RADIANS)) % 360).padStart(3, '0')}°`;

/**
 * The card of what is chosen.
 * @param {{ unit: import('./units.js').ViewUnit|null, building: import('./buildings.js').Building|null, mode: string, distanceM: number,
 *   baseM: number, many: { mates: import('./units.js').ViewUnit[], held: import('../held.js').Held, name: string } | null }} shown
 *   `many`: a whole group or site is in hand; `unit` is then the one from which one looks
 * @param {{ look: (mode: string) => void, setDistance: (metres: number) => void, close: () => void }} acts
 * @returns {HTMLElement[]}
 */
export function cardOf({ unit, building, many, mode, distanceM, baseM }, { look, setDistance, close }) {
  if (!unit && !building) return [el('p', {}, t('view3d.touch'))];
  const cross = button({ label: t('kit.close'), icon: 'close', iconOnly: true, quiet: true, onClick: close });
  if (!unit) return [header(t(building.shelter ? 'view3d.shelter' : 'view3d.building'), cross), ...aboutBuilding(building)];
  const from = (name, label) => button({ label: mode === name ? t('view3d.back') : label, pressed: mode === name, name: `view3d.${name}`,
    onClick: () => look(mode === name ? 'table' : name) });
  const about = many ? [header(many.name, cross), ...aboutMany(many, unit, baseM)]
    : [header(typeName(loadTables(), unit.group.category, unit.view.type), cross), ...aboutUnit(unit, baseM)];
  return [...about,
    el('div', { class: 'mg-3d-actions' }, from('unit', t('view3d.fromUnit')), from('helicopter', t('view3d.fromHelicopter'))),
    mode === 'helicopter' && numberField({ label: t('view3d.distance'), value: distanceM / KM, min: HELICOPTER.least / KM,
      max: HELICOPTER.most / KM, step: HELICOPTER.step / KM, unit: 'km', name: 'view3d.distance', onChange: km => setDistance(km * KM) }),
  ].filter(Boolean);
}

const header = (title, cross) => el('header', {}, el('h3', {}, title), cross);

const line = facts => el('p', {}, facts.filter(Boolean).join(' · '));

/** How high it is, and how far it fires. */
function factsOf({ group, y, groundY, flying }, baseM) {
  const rangeM = threatRange(group, loadTables());
  return [t(flying ? 'view3d.altitude.flying' : 'view3d.altitude', { altitude: heightText(y + baseM), above: heightText(y - groundY) }),
    rangeM > 0 && t('view3d.range', { range: distanceText(rangeM) })];
}

function aboutUnit(unit, baseM) {
  const { group, view, turn } = unit, place = group.units.findIndex(({ id }) => id === view.id) + 1;
  return [el('p', {}, sideMark(group.side), ` ${groupTitle(group)}`,
    group.units.length > 1 && `, ${t('view3d.unitOf', { place, count: group.units.length })}`),
  line([t('view3d.heading', { heading: headingText(turn) }), ...factsOf(unit, baseM)])];
}

/** What a group or a site is made of, and what the next touch gives. */
function aboutMany({ mates, held }, unit, baseM) {
  const made = [...new Set(mates.map(({ group }) => group))].map(composition).join(', ');
  return [el('p', {}, sideMark(held.group.side), ` ${made}`), line(factsOf(unit, baseM)), el('p', {}, t(`view3d.again.${held.level}`))];
}

const aboutBuilding = ({ lengthM, widthM, heightM, shelter }) => [
  el('p', {}, t('view3d.dimensions', { length: Math.round(lengthM), width: Math.round(widthM), height: number(heightM) })),
  el('p', {}, t(shelter ? 'view3d.shelter.source' : 'view3d.building.source'))];

/**
 * What one sees from a unit or a helicopter: the fact, then the place of the eye. Null around the table.
 * @param {import('./camera.js').Camera} camera @param {(unit: Object) => 'building'|'ground'|'trees'|null} hiddenBy
 */
export function sightText(camera, hiddenBy) {
  if (camera.mode === 'unit') {
    return [t('view3d.looking', { heading: headingText(camera.look.heading) }), t('view3d.overUnit', { up: heightText(EYE_OVER_UNIT_M) })];
  }
  if (camera.mode !== 'helicopter') return null;
  const by = hiddenBy(camera.unit), { azimuth, distanceM } = camera.helicopter;
  return [t(by ? `view3d.hidden.${by}` : 'view3d.inSight'),
    t('view3d.fromThere', { heading: headingText(azimuth), distance: distanceText(distanceM), up: heightText(HELICOPTER_UP_M) })];
}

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
