/**
 * The templates of the user: a list of units around a middle, made from one of ours, from a group of the map, or from nothing. Ours never
 * change: what is taken from them is a copy. Each function gives a new template and leaves the old one as it was. Pure: who keeps them is
 * for the caller to say.
 *
 * @typedef {'site'|'support'|'guard'|'radar'|'static'} Part  the DCS group that a unit goes to, or `part5`, `part6`… when there are more;
 *   a building is always a `static`
 * @typedef {{ type: string, part: Part, ahead: number, right: number, headingDeg: number, look?: import('./looks.js').Look }} OwnUnit
 *   metres from the middle, and degrees from the front; `look`: for a static that our tables do not know, how DCS draws it
 * @typedef {{ id: string, name: string, from: string|null, role: string|null, level: 'easy'|'normal'|'hard', alarm: number,
 *   dispersalS: number, moving: boolean, units: OwnUnit[] }} OwnTemplate  `from`: the id of the template of ours that it was made from;
 *   `level`: that of its crews; `moving`: one group in a file, as on a road
 */
import { isEnsemble, problemOfEnsemble, requireEnsemble } from './ensembles.js';
import { distance, normalDeg, offset } from './geo.js';
import { MAX_VEHICLES, MIN_SPACING_M } from './layout.js';
import { LOOK } from './looks.js';
import { Refusal } from './refusal.js';
import { problemWith } from './schema.js';
import { typeInfo } from './tables.js';

/** The second one holds ensembles too. A file without any keeps the first, which the pages of before can open. */
const FORMATS = ['dcs-mission-generator-templates-v1', 'dcs-mission-generator-templates-v2'];
export const PARTS = ['site', 'support', 'guard', 'radar'];
const FURTHEST_M = 5000, MOST_UNITS = 400, MOST_IN_FILE = 500;
const NEW_APART_M = 15;                        // a unit that comes leaves room around it
const PLACES_TRIED = 2000;
const LONGEST_DISPERSAL_S = 3600;

const METRES = { type: 'number', minimum: -FURTHEST_M, maximum: FURTHEST_M };
const UNIT = {
  type: 'object',
  properties: { type: { type: 'string', minLength: 1 },
    part: { type: 'string', pattern: '^(site|support|guard|radar|static|part[0-9]{1,3})$' }, ahead: METRES, right: METRES,
    headingDeg: { type: 'number' }, look: LOOK },
  required: ['type', 'part', 'ahead', 'right', 'headingDeg'],
  additionalProperties: false,
};
const TEMPLATE = {
  type: 'object',
  properties: { id: { type: 'string', pattern: '^own-' }, name: { type: 'string', pattern: '\\S' }, from: { type: ['string', 'null'] },
    role: { type: ['string', 'null'] }, level: { enum: ['easy', 'normal', 'hard'] }, alarm: { enum: [0, 1, 2] },
    dispersalS: { type: 'integer', minimum: 0, maximum: LONGEST_DISPERSAL_S }, moving: { type: 'boolean' },
    units: { type: 'array', minItems: 1, maxItems: MOST_UNITS, items: UNIT } },
  required: ['id', 'name', 'from', 'role', 'level', 'alarm', 'dispersalS', 'moving', 'units'],
  additionalProperties: false,
};
const FILE = {
  type: 'object',
  properties: { format: { enum: FORMATS }, templates: { type: 'array', minItems: 1, maxItems: MOST_IN_FILE } },
  required: ['format', 'templates'],
};

export const isOwnId = id => id.startsWith('own-');

// ---- where one comes from

/** @param {{ id: string, name: string }} named @returns {OwnTemplate}  without a unit: it can neither be kept nor placed yet */
export const emptyTemplate = ({ id, name }) => ({ id, name, from: null, role: null, level: 'normal', alarm: 2, dispersalS: 0, moving: false,
  units: [] });

/**
 * A copy of a template of ours, as it stands at a level, in a layout and in a year.
 * @param {Object} resolved  what `resolveTemplate` gives at the origin, its front to the north
 */
export function copyOf({ id: from, role, level, alarm, dispersalS, moving, units }, { id, name }) {
  return { id, name, from, role, level, alarm, dispersalS, moving, units: units.map(({ type, part, x, y, headingDeg }) => (
    { type, part, ahead: x, right: y, headingDeg })) };
}

/**
 * A template from groups of the map that make one thing. Their vehicles, their places and the crews are taken; not their routes. What is
 * made can be placed, kept and read again. Refused otherwise: TOO_WIDE, and as in `requireUsable`.
 * @param {import('./views.js').GroupView[]} groups  the main one first; ground groups and statics
 */
export function templateOfGroups(groups, { id, name }, tables) {
  const { skills } = tables.templates;
  const [main] = groups, first = main.units[0], left = PARTS.slice(1);
  const partOf = group => {
    if (group.category === 'static') return 'static';
    if (group === main) return PARTS[0];
    const named = left.find(part => group.name.endsWith(`-${part}`)) ?? left[0];
    if (!named) return `part${groups.indexOf(group) + 1}`;
    left.splice(left.indexOf(named), 1);
    return named;
  };
  const units = groups.flatMap(group => {
    const part = partOf(group);
    return group.units.map(({ type, x, y, headingDeg, look }) => {
      const { x: ahead, y: right } = offset({ x: 0, y: 0 }, -first.headingDeg, x - first.x, y - first.y);
      return { type, part, ahead: round(ahead), right: round(right), headingDeg: round(normalDeg(headingDeg - first.headingDeg)),
        ...(look && !isKnown({ type, part }, tables) && { look }) };
    });
  });
  const vehicles = groups.find(({ category }) => category === 'vehicle');
  const level = Object.keys(skills).find(one => skills[one] === vehicles?.units[0].skill) ?? 'normal';
  const { alarm = 0, dispersalS = 0 } = vehicles?.orders ?? {};
  if (units.some(({ ahead, right }) => Math.max(Math.abs(ahead), Math.abs(right)) > FURTHEST_M)) {
    throw new Refusal('TOO_WIDE', { distanceM: 2 * FURTHEST_M });
  }
  if (units.length > MOST_UNITS) throw new Refusal('GROUP_FULL', { maximum: MOST_UNITS });
  const dispersal = Math.min(LONGEST_DISPERSAL_S, Math.max(0, Math.round(dispersalS)));
  return requireUsable({ ...emptyTemplate({ id, name }), level, alarm, dispersalS: dispersal, units }, tables);
}

const round = value => Math.round(value * 10) / 10;

// ---- changes

const isPad = ({ type, part, look }, tables) => part === 'static'
  && (typeInfo(tables, 'static', type) ?? look)?.category === 'Heliports';

/** Is this place free of the others? What stands on a pad is on it. */
function isFree(units, unit, place, apartM, tables) {
  const from = { x: place.ahead, y: place.right };
  return isPad(unit, tables) || units.every(other => other === unit || isPad(other, tables)
    || distance(from, { x: other.ahead, y: other.right }) >= apartM);
}

const withUnits = (own, units) => ({ ...own, units });
const withUnit = (own, index, change) => withUnits(own, own.units.map((unit, i) => (i === index ? { ...unit, ...change } : unit)));

/** @param {OwnTemplate} own @param {number} index @param {{ ahead: number, right: number }} place  refused under 8 m from another */
export function moveUnit(own, index, { ahead, right }, tables) {
  const place = { ahead: round(ahead), right: round(right) };
  if (!isFree(own.units, own.units[index], place, MIN_SPACING_M, tables)) throw new Refusal('TOO_TIGHT', { minimum: MIN_SPACING_M });
  if (Math.max(Math.abs(ahead), Math.abs(right)) > FURTHEST_M) throw new Refusal('TOO_WIDE', { distanceM: 2 * FURTHEST_M });
  return withUnit(own, index, place);
}

export const turnUnit = (own, index, headingDeg) => withUnit(own, index, { headingDeg: normalDeg(headingDeg) });
export const removeUnit = (own, index) => withUnits(own, own.units.filter((_, i) => i !== index));
/** The DCS group that a vehicle goes to. Refused: GROUP_FULL. */
export const setPart = (own, index, part) => requireRoom(withUnit(own, index, { part }));

/** Refused: GROUP_FULL, for more vehicles in a group than DCS takes. */
function requireRoom(own) {
  const sizes = {};
  for (const { part } of own.units.filter(unit => unit.part !== 'static')) {
    const group = own.moving ? PARTS[0] : part;
    sizes[group] = (sizes[group] ?? 0) + 1;
    if (sizes[group] > MAX_VEHICLES) throw new Refusal('GROUP_FULL', { maximum: MAX_VEHICLES });
  }
  return own;
}

/** One more, at the free place that is closest to another unit, or to the middle. It is the last of the list. */
export function addUnit(own, { type, part }, tables, near = 0) {
  if (own.units.length >= MOST_UNITS) throw new Refusal('GROUP_FULL', { maximum: MOST_UNITS });
  const { ahead = 0, right = 0, headingDeg = 0 } = own.units[near] ?? {}, unit = { type, part, ahead, right, headingDeg };
  for (let i = 0; i < PLACES_TRIED; i++) {
    // a spiral, whose places are all as far from each other
    const { x, y } = offset({ x: ahead, y: right }, i * 137.5, NEW_APART_M * 0.6 * Math.sqrt(i));
    const place = { ahead: Math.round(x), right: Math.round(y) };
    if (isFree(own.units, unit, place, NEW_APART_M, tables)) return requireRoom(withUnits(own, [...own.units, { ...unit, ...place }]));
  }
  throw new Refusal('TOO_TIGHT', { minimum: MIN_SPACING_M });
}

// ---- as one of ours, and as a file

/**
 * The same thing in the form of data/tables/templates.json, for who works out and places a template. `own` says that its vehicles were
 * chosen one by one: neither the year nor the country changes them. The level only changes its crews, and an easy one is not on alert.
 */
export function asTemplate(own) {
  if (isEnsemble(own)) return asOneGroup(own);
  const { id, name, role, level: made, alarm, dispersalS, moving, units } = own;
  const levels = Object.fromEntries(['easy', 'normal', 'hard'].map(level => [level, { alarm: level === 'easy' ? 0 : alarm, dispersalS }]));
  const rows = units.map(({ type, ahead, right, headingDeg, part, look }) => (
    [0, type, ahead, right, headingDeg, part, ...(look && part === 'static' ? [look] : [])]));
  return { id, name, role, family: 'own', own: true, level: made, eras: [], levels, layouts: [{ id: 'A', moving, units: rows }] };
}

/** An ensemble in the same form, for the lists, their search and their pictures: who places one goes by `ensemble`, which is all of it. */
function asOneGroup(ensemble) {
  const rows = ensemble.groups.flatMap(({ category, units }) => units.map(({ type, ahead, right, headingDeg, look }) => (
    [0, type, ahead, right, headingDeg, category === 'vehicle' ? PARTS[0] : category, ...(look ? [look] : [])])));
  const level = { alarm: 0, dispersalS: 0 }, { id, name } = ensemble;
  return { id, name, role: 'ensemble', family: 'own', own: true, level: 'normal', eras: [],
    levels: { easy: level, normal: level, hard: level }, layouts: [{ id: 'A', moving: false, units: rows }], ensemble };
}

/** What is wrong with a template or an ensemble that comes from outside, or null. */
export const problemOf = template => (isEnsemble(template) ? problemOfEnsemble(template) : problemWith(TEMPLATE, template));

/** The text of a file that holds these templates and these ensembles. @param {(OwnTemplate | import('./ensembles.js').Ensemble)[]} list */
export const templatesFile = list => `${JSON.stringify({ format: FORMATS[list.some(isEnsemble) ? 1 : 0], templates: list }, null, 1)}\n`;

/**
 * The templates and the ensembles of a file, of the two formats. One that cannot be placed is left out, and does not take the others with it.
 * @param {string} text
 * @returns {{ templates: OwnTemplate[], broken: { name: string, reason: Refusal }[] }}  `broken`: those that are left out; one without a
 *   name has its place in the file. Refused: NOT_TEMPLATES
 */
export function readTemplates(text, tables) {
  let file;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Refusal('NOT_TEMPLATES');
  }
  if (problemWith(FILE, file)) throw new Refusal('NOT_TEMPLATES');
  const templates = [], broken = [];
  file.templates.forEach((template, i) => {
    try {
      templates.push(requireUsable(template, tables));
    } catch (reason) {
      if (!(reason instanceof Refusal)) throw reason;
      broken.push({ name: problemWith(TEMPLATE.properties.name, template?.name) ? `#${i + 1}` : template.name, reason });
    }
  });
  return { templates, broken };
}

/** Refuses what could not be kept or placed: BAD_TEMPLATE, UNKNOWN_TYPE, UNKNOWN_SHAPE, GROUP_FULL. @returns {OwnTemplate}  the same */
function requireUsable(template, tables) {
  if (isEnsemble(template)) return requireEnsemble(template, tables);
  const problem = problemOf(template);
  if (problem) throw new Refusal('BAD_TEMPLATE', { field: problem.params.field });
  const { role, units } = template;
  if (role && !tables.templates.templates.some(one => one.role === role)) throw new Refusal('BAD_TEMPLATE', { field: 'role' });
  const strange = units.find(unit => !isKnown(unit, tables) && !(unit.part === 'static' && unit.look));
  if (strange) throw new Refusal(strange.part === 'static' ? 'UNKNOWN_SHAPE' : 'UNKNOWN_TYPE', { type: strange.type });
  return requireRoom(template);
}

const isKnown = ({ type, part }, tables) => (part === 'static' ? ['static', 'plane', 'helicopter'] : ['vehicle'])
  .some(category => typeInfo(tables, category, type));
