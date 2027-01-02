/**
 * Ensembles on the page: what a circle of the map holds, and the one in hand, at the place where it would stand. The map draws both, the
 * bar says them, and neither changes the mission.
 *
 * @typedef {{ x: number, y: number, radiusM: number }} Circle
 */
import { FURTHEST_M, ensembleOf, goesIn, middleOfBox, within } from '../core/ensembles.js';
import { distance, offset } from '../core/geo.js';
import { hasGround } from '../core/ground.js';
import { countryHas, loadTables } from '../core/tables.js';
import { countriesOfSides } from '../core/views.js';
import { isOurs, layOut, makeEnsemble } from '../engine/ensembles.js';
import { DEFAULT_COUNTRY } from '../engine/templates.js';
import { drawnWithin, fromMiddle, layersAt } from '../export/drawn_kept.js';
import { newId } from './app.js';
import { countryFor } from './countries.js';
import { t } from './i18n.js';
import { localName } from './names.js';
import { coveredPx, isInSight, map, showOnMap, toDcs } from './rp.js';
import { chooseSeveral, withSites } from './several.js';
import { distanceText, heightText } from './units.js';
import { listText } from './words.js';

// ---- a circle of the map

/** The circle that gathers, or null. @returns {Circle | null} */
export const circleOf = ({ tool }) => {
  const { name, options } = tool.get();
  return name === 'choose' && options.several ? options.circle ?? null : null;
};
export const LEAST_RADIUS_M = 50;
export const MOST_RADIUS_M = FURTHEST_M;

/** What a circle holds: whole sites, zones, drawings. */
export function gathered({ state }, circle) {
  const { groupIds, zoneIds } = within(state, loadTables(), circle), layers = drawnWithin(state, circle);
  return { groupIds: withSites(state, groupIds), zoneIds, layers };
}

/** Puts the circle there, and takes in hand the groups that it holds. */
export function setCircle(session, circle) {
  session.tool.set('choose', { circle });
  if (circle) session.many.set(gathered(session.store, circle).groupIds);
}

const SHARE = 0.3;                             // of the map in sight, for a circle that comes
/** Four places of it, to have it in sight. */
const edgesOf = ({ x, y, radiusM }) => [0, 90, 180, 270].map(deg => offset({ x, y }, deg, radiusM));

/** A circle in the middle of what is in sight: to be moved and widened. */
export function startCircle(session) {
  const { x: width, y } = map().getSize(), height = y - coveredPx(), placeOf = spot => toDcs(map().containerPointToLatLng(spot));
  const middle = placeOf([width / 2, height / 2]), edge = placeOf([width / 2 + Math.min(width, height) * SHARE, height / 2]);
  const radiusM = clampRadius(distance(middle, edge)), circle = { x: Math.round(middle.x), y: Math.round(middle.y), radiusM };
  chooseSeveral(session, true);
  setCircle(session, circle);
  // a map seen from afar comes closer to a circle as wide as can be; else the bar may have grown over it
  if (radiusM === MOST_RADIUS_M) showOnMap(edgesOf(circle));
  else if (!isInSight(edgesOf(circle))) showOnMap(edgesOf(circle), map().getZoom());
}

/** To the next 50 m. */
export const clampRadius = metres => Math.min(MOST_RADIUS_M, Math.max(LEAST_RADIUS_M, Math.round(metres / 50) * 50));

/** The circle around some groups, for the zones and the drawings that are among them. */
function around(groups) {
  const units = groups.flatMap(group => group.units), middle = middleOfBox(units);
  return { ...middle, radiusM: Math.max(...units.map(unit => distance(unit, middle))) + 1 };
}

/**
 * What the groups in hand would make, with what is around them, and what does not go in.
 * @param {import('./session.js').Session} session
 * @returns {{ groups: import('../core/views.js').GroupView[], zoneIds: number[], layers: Object[], flights: number, linked: number,
 *   unknown: string[], tasks: number, circle: Circle | null }}  `circle`: where the zones and the drawings were looked for
 */
export function wouldKeep(session) {
  const { store, many } = session, { state } = store, entering = goesIn(state, loadTables(), many.get());
  const circle = circleOf(session) ?? (entering.groups.length ? around(entering.groups) : null);
  const { zoneIds, layers } = circle ? gathered(store, circle) : { zoneIds: [], layers: [] };
  return { ...entering, zoneIds, layers, circle };
}

/** @param {ReturnType<typeof wouldKeep>} what  its zones and its drawings are those that are kept @returns {Object}  an ensemble */
export function keptAs({ state }, { groups, zoneIds, layers, circle }, { id, name }) {
  const middle = groups.length ? middleOfBox(groups.flatMap(group => group.units)) : { x: circle?.x ?? 0, y: circle?.y ?? 0 };
  return ensembleOf(state, loadTables(), { id, name, groups, zoneIds, middle, drawings: fromMiddle(state.theatre, middle, layers) });
}

/** « 6 groupes, 41 unités, 2 zones ». @param {{ groups: number, units: number, zones: number, drawings: number }} counts */
export const countsText = counts => listText(['groups', 'units', 'zones', 'drawings'].filter(what => counts[what])
  .map(what => t(`ensemble.${what}`, { n: counts[what] }))) || t('ensemble.empty');

/** What is in hand, in the same words. */
export function inHandText(session) {
  const { groups, zoneIds, layers } = wouldKeep(session);
  return countsText({ groups: groups.length, units: groups.reduce((sum, { units }) => sum + units.length, 0), zones: zoneIds.length,
    drawings: layers.reduce((sum, { items }) => sum + items.length, 0) });
}

// ---- the one in hand

/**
 * An ensemble of the window as it is placed: one of the user as it is, one of ours in the year, at the level and for the country.
 * @param {Object} template  from `templateById`; null, or a template, gives null
 */
export function ensembleFrom(template, options) {
  if (template?.ensemble) return template.ensemble;
  return isOurs(template) ? makeEnsemble(template, { ...options, nameOf: localName }, loadTables()) : null;
}
export const isEnsembleTemplate = template => Boolean(template?.ensemble) || isOurs(template);

/** The countries that a side has in this mission, the one that has the most there first. */
export function countriesFor(state, side) {
  const tables = loadTables(), ids = new Set(countriesOfSides(state)[side]);
  const first = countryFor(state, tables, { side, category: 'vehicle', types: [] });
  const names = Object.keys(tables.countries.countries).filter(name => ids.has(tables.countries.countries[name].id));
  return first ? [first, ...names.filter(name => name !== first)] : names;
}

/** A country that is on no side yet and has all of it: for what stays neutral. */
function freeCountry(state, tables, category, types) {
  const { blue, red } = countriesOfSides(state), taken = new Set([...blue, ...red]), { countries } = tables.countries;
  return Object.keys(countries).find(name => !taken.has(countries[name].id)
    && types.every(type => countryHas(tables, name, category, type)));
}

/** Whose each group is: of the country that was asked for, when it has all of it; else of another one of its side. */
const ownerIn = (state, { side, country }) => (own, category, types) => {
  const tables = loadTables(), isFree = category === 'static', asked = own === side ? country : null;
  if (asked && (isFree || types.every(type => countryHas(tables, asked, category, type)))) return asked;
  return countryFor(state, tables, { side: own, category: isFree ? 'vehicle' : category, types: isFree ? [] : types })
    ?? DEFAULT_COUNTRY[own] ?? freeCountry(state, tables, category, types) ?? asked;
};

/** @returns {Parameters<typeof layOut>[2]} */
export const givenFor = (state, { side, country }) => ({ side, country, countryOf: ownerIn(state, { side, country }),
  layersAt: layersAt(state.theatre, newId) });

/** Where all of it would stand; by hand, nothing is wrong with an airfield. @param {{ x: number, y: number, headingDeg: number }} spot */
export const laidAt = ({ state, terrain, lookedAt = terrain }, ensemble, spot, whose) => layOut(ensemble, spot, givenFor(state, whose),
  { state, terrain: lookedAt, tables: loadTables() });

const WHY_ORDER = ['water', 'land', 'building', 'town', 'forest', 'slope', 'airfield', 'taken'];

/** What the user must know before he puts it there: a list of sentences, the worst first. */
export function laidTexts({ terrain }, laid, { country }) {
  const reasons = WHY_ORDER.filter(why => laid.bad.has(why)).map(why => t(`ensemble.why.${why}`, { n: laid.bad.get(why).size }));
  const others = [...laid.elsewhere].map(([name, n]) => t('ensemble.elsewhere', { n, other: name, country }));
  return [laid.isOff && t('ensemble.off'),
    reasons.length > 0 && t('ensemble.bad', { why: listText(reasons) }),
    laid.aside.length > 0 && t('ensemble.aside', { n: laid.aside.length, distance: heightText(laid.asideM) }),
    laid.foeM !== null && t('ensemble.foe', { distance: distanceText(laid.foeM) }),
    laid.halted > 0 && t('ensemble.halted', { n: laid.halted }), ...others,
    !hasGround(terrain) && t('ensemble.noGround')].filter(Boolean);
}
