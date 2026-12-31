/** Templates: from an id, a level and a year to the units to place. */

import { offset } from '../core/geo.js';
import { roundDeg, roundM } from './geometry.js';
import { rangeOf, threatPoints } from '../core/budget.js';
import { countryHas } from '../core/tables.js';
import { PARTS } from '../core/templates-own.js';

export const LEVELS = ['easy', 'normal', 'hard'];

/** The countries that own every type, for a side that names none. */
export const DEFAULT_COUNTRY = { red: 'CJTF Red', blue: 'CJTF Blue' };

const MAX_REPLACEMENTS = 8;

/** Those that somebody can put by hand: the groups of the ground, then the flotillas. */
export const everyTemplate = ({ templates, flotillas }) => [...templates.templates, ...flotillas.templates];

/** @returns {object} the template of that id; throws if there is none */
export function findTemplate(id, tables) {
  const found = everyTemplate(tables).find((t) => t.id === id) || tables.templates.sites.find((t) => t.id === id);
  if (!found) throw new Error(`unknown template: ${id}`);
  return found;
}

/** Was this template in use that year? */
export const inUse = (template, year) => template.years[0] <= year && (template.years[1] === null || year <= template.years[1]);

/**
 * The type that stands for another in a given year: the era of the template first, then the older or newer model.
 * @returns {string|null} null when nothing did that job yet
 */
export function typeInYear(type, year, eras, tables) {
  if (Object.hasOwn(tables.ships.types, type)) return shipInYear(type, year, eras, tables);
  const { replaceBefore, replaceAfter } = tables.templates;
  const era = eras.find((e) => e.from <= year && (e.to === null || year <= e.to) && type in e.replace);
  let current = era ? era.replace[type] : type;
  for (let i = 0; i < MAX_REPLACEMENTS && current !== null; i++) {
    const service = tables.serviceYears.vehicles[current];
    if (!service) return current;
    if (year < service[0] && current in replaceBefore) current = replaceBefore[current];
    else if (service[2] !== null && year > service[2] && current in replaceAfter) current = replaceAfter[current];
    else return current;
  }
  return current;
}

/** The same for a ship. One that has left service still sails: DCS has nothing after it. */
function shipInYear(type, year, eras, { ships, flotillas }) {
  const era = eras.find((e) => e.from <= year && (e.to === null || year <= e.to) && type in e.replace);
  let current = era ? era.replace[type] : type;
  while (current && year < ships.types[current].years[0]) current = flotillas.replaceBefore[current] ?? null;
  return current;
}

/** The kind of group that a unit of a template goes in, by its part. */
export const categoryOfPart = (part) => (part === 'static' || part === 'ship' ? part : 'vehicle');

/**
 * The units of a template, in map coordinates.
 *
 * @param {string} id
 * @param {{ level?: 'easy'|'normal'|'hard', layout?: string, year: number, side: 'blue'|'red', country?: string,
 *           headingDeg?: number, x?: number, y?: number }} options headingDeg: towards the threat, or along the road
 * @param {object} tables
 * @returns {{ id: string, name: object, role: string, family: string, level: string, layout: string, moving: boolean,
 *             units: { type: string, category: 'vehicle'|'static'|'ship', part: string, x: number, y: number, headingDeg: number,
 *             look?: import('../core/looks.js').Look }[],
 *             country: string, skill: string, alarm: number, dispersalS: number, threatPoints: number, rangeM: number, radiusM: number }}
 */
export const resolveTemplate = (id, options, tables) => workOut(findTemplate(id, tables), options, tables);

/** The same for a template at hand, ours or one of the user: `asTemplate` of src/core/templates-own.js gives it the same form. */
export function workOut(template, options, tables) {
  const { id } = template;
  const { level = 'normal', year, side, headingDeg = 0, x = 0, y = 0 } = options;
  const layout = template.layouts.find((l) => l.id === (options.layout || 'A'));
  if (!layout) throw new Error(`unknown layout: ${id} ${options.layout}`);
  const inYear = layout.units.filter((u) => u[0] <= LEVELS.indexOf(level))
    .map((u) => ({ row: u, type: template.own ? u[1] : typeInYear(u[1], year, template.eras, tables) }))
    .filter((u) => u.type !== null);
  const wanted = inYear.map((u) => u.type), atSea = isFlotilla(template);
  const { country, types } = template.own || atSea
    ? { country: ownerOf(wanted, options.country, side, tables, atSea ? 'ship' : 'vehicle'), types: wanted }
    : typesForCountry(wanted, options.country, side, year, tables);
  const units = [];
  inYear.forEach(({ row }, i) => {
    if (types[i] === null) return;
    const at = offset({ x, y }, headingDeg, row[2], row[3]);
    units.push({
      type: types[i], category: categoryOfPart(row[5]), part: row[5],
      x: roundM(at.x), y: roundM(at.y), headingDeg: roundDeg(headingDeg + row[4]), ...(row[6] && { look: row[6] }),
    });
  });
  if (layout.moving) sortFrontToBack(units, headingDeg);
  const settings = template.levels[level];
  return {
    id, name: template.name, role: template.role, family: template.family, level, layout: layout.id, moving: layout.moving,
    units, country, skill: tables.templates.skills[level], alarm: settings.alarm, dispersalS: settings.dispersalS,
    threatPoints: threatPoints(units, level, tables), rangeM: rangeOf(units, tables),
    radiusM: Math.max(0, ...units.map((u) => Math.hypot(u.x - x, u.y - y))),
    ...(atSea && { speedKmh: template.speedKmh, rescue: Boolean(template.rescue) }),
  };
}

/** Is this a group of ships? */
export const isFlotilla = ({ layouts }) => layouts.every(({ units }) => units.length > 0 && units.every((u) => u[5] === 'ship'));

/** Resolves the templates of one owner at the origin, looking north: the stages turn them and move them. */
export const resolverFor = ({ year, side, country }, tables) => (id, level, layout = 'A') => (
  resolveTemplate(id, { level, layout, year, side, country }, tables));

/** A unit as the operations of the core take it. */
export const pieceOf = ({ type, x, y, headingDeg, look }) => ({ type, pos: { x, y }, headingDeg, ...(look && { look }) });

/**
 * The input of `place_template` for a resolved template: one group per part, since a launcher needs its radar in its own group, and one
 * static for each building. The first group is the main one.
 * @param {object} resolved what `resolveTemplate` gives; its units may have been moved since
 * @param {{ side: string, name: string, route?: object[], meta?: object }} how the points of a route are those of the core
 */
export function templateInput(resolved, { side, name, route = [], meta }) {
  const { id, level, country, threatPoints: points, units, moving, skill, alarm, dispersalS } = resolved;
  const vehicles = units.filter((u) => u.category === 'vehicle');
  const statics = units.filter((u) => u.category === 'static');
  const ships = units.filter((u) => u.category === 'ship');
  const facing = ({ headingDeg, ...piece }) => (route.length ? piece : { ...piece, headingDeg }); // on a route, DCS sets the headings
  const all = new Set([...PARTS, ...vehicles.map((u) => u.part)]); // a template of the user may have more
  const parts = moving ? [vehicles] : [...all].map((part) => vehicles.filter((u) => u.part === part));
  const groups = parts.filter((list) => list.length).map((list, i) => ({
    category: 'vehicle', name: i ? `${name}-${list[0].part}` : name, units: list.map((u) => ({ ...facing(pieceOf(u)), skill })),
    ...(route.length && { route }), orders: { alarm, ...(dispersalS && { dispersalS }) },
  }));
  if (ships.length) {
    const pieces = ships.map((u) => ({ ...facing(pieceOf(u)), skill }));
    groups.push({ category: 'ship', name, units: pieces, speedKmh: resolved.speedKmh, ...(route.length && { route }) });
  }
  if (statics.length) {
    const nameOf = (i) => (groups.length || i ? `${name}-${i + 1}` : name);
    groups.push({ category: 'static', units: statics.map((u, i) => ({ ...pieceOf(u), name: nameOf(i) })) });
  }
  return { templateId: id, level, side, country, threatPoints: points, groups, ...(meta && { meta }) };
}

/** The country that takes these types as they are: the one that was asked for, or the joint task force of its side. */
const ownerOf = (types, country, side, tables, category) => (
  country && types.every((type) => countryHas(tables, country, category, type)) ? country : DEFAULT_COUNTRY[side]);

/** Swaps the types a country does not own; if one has no equivalent, the group goes to the joint task force of its side. */
function typesForCountry(types, country, side, year, tables) {
  const owned = country && ownedTypes(country, tables);
  if (!owned) return { country: country || DEFAULT_COUNTRY[side], types };
  const swapped = types.map((type) => equivalentIn(type, owned, year, tables));
  return swapped.includes(undefined) ? { country: DEFAULT_COUNTRY[side], types } : { country, types: swapped };
}

function equivalentIn(type, owned, year, tables) {
  if (owned.has(type) || !(type in tables.serviceYears.vehicles)) return type;
  const others = tables.templates.replaceForCountry[type] || [];
  return others.find((other) => other === null || (owned.has(other) && tables.serviceYears.vehicles[other][0] <= year));
}

/** The vehicles of a country, or null for a country the tables do not know. */
function ownedTypes(country, { countries }) {
  const entry = countries && countries.countries[country];
  if (!entry) return null;
  if (!known.has(entry)) known.set(entry, new Set(entry.vehicles.map((i) => countries.vehicles[i])));
  return known.get(entry);
}
/** Asked for each template that is worked out, and the tables do not change. */
const known = new WeakMap();

function sortFrontToBack(units, headingDeg) {
  const c = Math.cos(headingDeg * Math.PI / 180);
  const s = Math.sin(headingDeg * Math.PI / 180);
  units.sort((a, b) => (b.x * c + b.y * s) - (a.x * c + a.y * s));
}
