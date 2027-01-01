/** The life of the bases, as the page shows it: how many pieces, by base, under which name, and whether the map shows them. */
import { distance } from '../core/geo.js';
import { isLife, lifeOf, siteOfLife } from '../core/life.js';
import { groups } from '../core/views.js';
import { isPad } from '../engine/pads.js';
import { t } from './i18n.js';
import { baseTitle } from './names.js';
import { groupTitle } from './titles.js';
import { listText } from './words.js';

/** Further than that from a base, a piece is of none that has a name here. */
const AIRFIELD_M = 6000, PAD_M = 1200;
const mean = (list, axis) => list.reduce((sum, one) => sum + one[axis], 0) / list.length;
const middle = list => ({ x: mean(list, 'x'), y: mean(list, 'y') });

/** @returns {import('../core/views.js').GroupView[]} */
export const lifeIn = state => groups(state).filter(isLife);

/**
 * The pieces base by base.
 * @param {{ state: object, terrain: object|null }} store
 * @returns {{ site: string, name: string, list: object[], x: number, y: number }[]}
 */
export function lifeByBase({ state, terrain }) {
  const all = groups(state), pads = all.filter(isPad), bySite = Map.groupBy(all.filter(isLife), siteOfLife);
  const nearest = (places, at, withinM) => places.map(place => ({ place, metres: distance(place, at) }))
    .filter(({ metres }) => metres < withinM).sort((a, b) => a.metres - b.metres)[0]?.place;
  const known = lifeOf(state)?.sites ?? {};
  return [...bySite].map(([site, list]) => {
    if (known[site]) return { site, list, ...middle(list), name: baseTitle(known[site]) };
    const at = middle(list), pad = nearest(pads, at, PAD_M), field = pad ? null : nearest(terrain?.airfields ?? [], at, AIRFIELD_M);
    return { site, list, ...at, name: pad ? groupTitle(pad) : field ? baseTitle(field.name) : site };
  });
}

/** « Hama : 3 appareils sur 8… », for each thing that could not be done. @param {{ code: string, params: object }[]} told */
export const toldTexts = told => told.map(({ code, params }) => t(`life.told.${code}`, { ...params,
  ...('placed' in params && { n: params.placed }),                     // « 1 appareil sur 16 »
  ...(params.base && { base: baseTitle(params.base) }) }));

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
