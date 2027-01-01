/** The life of the bases, as the page shows it: how many pieces, by base, under which name, and whether the map shows them. */
import { distance } from '../core/geo.js';
import { isLife, isLifeFlight, lifeOf, siteOfLife } from '../core/life.js';
import { groups } from '../core/views.js';
import { isPad } from '../engine/pads.js';
import { t } from './i18n.js';
import { baseTitle } from './names.js';
import { groupTitle } from './titles.js';
import { distanceText } from './units.js';
import { listText } from './words.js';

/** Further than that from a base, a piece is of none that has a name here. */
const AIRFIELD_M = 6000, PAD_M = 1200;
const mean = (list, axis) => list.reduce((sum, one) => sum + one[axis], 0) / list.length;
function middle(list) {
  const some = onTheSpot(list);
  return { x: mean(some, 'x'), y: mean(some, 'y') };
}

/** @returns {import('../core/views.js').GroupView[]} */
export const lifeIn = state => groups(state).filter(isLife);

/** What the map goes to when it shows a base: what stands there, for a flight may be far away. */
export const onTheSpot = list => (still => (still.length ? still : [seatOf(list)]))(list.filter(group => !isLifeFlight(group)));

/** How many things on the ground, and how many flights. @param {object[]} list @returns {{ n: number, flights: number }} */
export function lifeCount(list) {
  const flights = list.filter(isLifeFlight);
  return { n: list.reduce((sum, { units }) => sum + units.length, 0) - flights.reduce((sum, { units }) => sum + units.length, 0),
    flights: flights.length };
}
/** « 62 objets, 5 vols ». */
export const countText = ({ n, flights }) => [(n > 0 || !flights) && t('life.pieces', { n }),
  flights > 0 && t('life.flights', { n: flights })].filter(Boolean).join(', ');
/** A sentence that tells how many, and of what: with flights it has a form of its own. */
export const lifeText = (key, count, more = {}) => (count.flights ? t(`${key}.sky`, { ...more, what: countText(count) })
  : t(key, { ...more, n: count.n }));

/** Of the pieces of a base, the one that stands for it on the map: on its ground, or where its flights leave from or come down. */
export function seatOf(list) {
  const still = list.find((group) => !isLifeFlight(group)) ?? list.find(({ route }) => route[0].type !== 'turningPoint');
  return still ?? list.map(({ route }) => route.at(-1)).find(({ airbaseId }) => airbaseId !== null) ?? list[0];
}
/** Is this a fight far away, and no base? @param {object[]} list */
export const isFight = list => list.every(({ category, meta }) => meta?.role === 'battles' || (!meta && category === 'vehicle'));

/**
 * The pieces base by base.
 * @param {{ state: object, terrain: object|null }} store
 * @returns {{ site: string, name: string, list: object[], x: number, y: number }[]}  a fight far away is one of them
 */
export function lifeByBase({ state, terrain }) {
  const all = groups(state), pads = all.filter(isPad), bySite = Map.groupBy(all.filter(isLife), siteOfLife);
  const nearest = (places, at, withinM) => places.map(place => ({ place, metres: distance(place, at) }))
    .filter(({ metres }) => metres < withinM).sort((a, b) => a.metres - b.metres)[0]?.place;
  const known = lifeOf(state)?.sites ?? {};
  return [...bySite].map(([site, list]) => {
    if (isFight(list)) return { site, list, ...middle(list), name: t('life.fight') };
    if (known[site]) return { site, list, ...middle(list), name: baseTitle(known[site]) };
    const at = middle(list), pad = nearest(pads, at, PAD_M), field = pad ? null : nearest(terrain?.airfields ?? [], at, AIRFIELD_M);
    return { site, list, ...at, name: pad ? groupTitle(pad) : field ? baseTitle(field.name) : site };
  });
}

/** « Hama : 3 appareils sur 8… », for each thing that could not be done. @param {{ code: string, params: object }[]} told */
export const toldTexts = told => told.map(({ code, params }) => t(`life.told.${code}`, { ...params,
  ...(params.base && { base: baseTitle(params.base) }), ...(params.distanceM && { distance: distanceText(params.distanceM) }) }));

/** What the last one told, or nothing. */
export const lifeTold = state => toldTexts(lifeOf(state)?.told ?? []);

/** « Hama et Shayrat ». @param {{ name: string }[]} bases */
export const basesText = bases => listText(bases.map(({ name }) => baseTitle(name)));

const KEY = 'life_hidden_v1';
const heard = [];
let hidden = null;
/** The map hears of it. @param {() => void} fn */
export const onLifeShown = fn => heard.push(fn);
/** Does the map show it? Kept on the device; for as long as the page is open when it keeps nothing. */
export function isLifeShown() {
  if (hidden === null) {
    try {
      hidden = localStorage.getItem(KEY) === 'yes';
    } catch {
      hidden = false;
    }
  }
  return !hidden;
}
export function showLife(isShown) {
  hidden = !isShown;
  try {
    localStorage.setItem(KEY, hidden ? 'yes' : 'no');
  } catch {
    // the page remembers it
  }
  heard.forEach(fn => fn());
}
