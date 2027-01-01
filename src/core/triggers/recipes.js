/**
 * The blanks of a sentence: what each one takes, what stands in for one that is left out, and what it names in the mission. The table
 * `data/tables/trigger_recipes.json` says it all; nothing here knows one sentence from another.
 */
import { centre } from '../geo.js';
import { groupById, groups, zones } from '../views.js';
import { problemWith } from '../schema.js';
import { Refusal } from '../refusal.js';
import { isInfantry, isLoad } from '../transport.js';
import { resolveRef } from '../ops/refs.js';

const SIDES = ['blue', 'red']; // DCS shows its messages and its menus to these two only
const PLACE_KINDS = ['group', 'target', 'zone'],
  TARGET_KINDS = ['group', 'target'];
const MARK_RADIUS_M = 100; // for a zone of which only the middle counts

const refSchema = (kinds) => ({
  type: 'object',
  properties: { kind: { enum: kinds }, id: { type: 'integer' }, name: { type: 'string' } },
  required: ['kind'],
  additionalProperties: false,
});

const ID = { type: 'integer', minimum: 1 },
  COORDINATE = { type: 'number' };
const SCHEMAS = {
  group: () => ID,
  groups: ({ most }) => ({ type: 'array', minItems: 1, maxItems: most, items: ID }),
  point: () => ({ type: 'object', properties: { x: COORDINATE, y: COORDINATE }, required: ['x', 'y'], additionalProperties: false }),
  place: () => refSchema(PLACE_KINDS),
  target: () => refSchema(TARGET_KINDS),
  side: () => ({ enum: SIDES }),
  text: ({ optional }) => ({ type: 'string', minLength: optional ? 0 : 1 }),
  choice: ({ choices }) => ({ enum: Object.keys(choices) }),
  metres: ({ min, max }) => ({ type: 'number', minimum: min, maximum: max }),
  number: ({ min, max }) => ({ type: 'integer', minimum: min, maximum: max }),
};
SCHEMAS.seconds = SCHEMAS.percent = SCHEMAS.number;

/** One recipe of the table. Refused: UNKNOWN_RECIPE. */
export function recipeOf({ triggerRecipes: { recipes } }, name) {
  if (!Object.hasOwn(recipes, name)) throw new Refusal('UNKNOWN_RECIPE', { recipe: name, allowed: Object.keys(recipes) });
  return recipes[name];
}

/** The JSON Schema of the values of a sentence. What may be left out: what has a usual value, and the side, which is found. */
export function schemaOfValues(recipe) {
  const all = Object.entries(recipe.fields),
    asked = ([, field]) => !field.optional && field.default === undefined && field.type !== 'side';
  return {
    type: 'object',
    properties: Object.fromEntries(all.map(([name, field]) => [name, SCHEMAS[field.type](field)])),
    required: all.filter(asked).map(([name]) => name),
    additionalProperties: false,
  };
}

/** What the blanks hold when the screen opens a new sentence: numbers, choices, and texts in one of our two languages. */
export function startValues(tables, recipe, language) {
  const starts = Object.entries(recipeOf(tables, recipe).fields).map(([name, field]) => [name, field.default ?? field.start?.[language]]);
  return Object.fromEntries(starts.filter(([, value]) => value !== undefined));
}

/** The texts that say which place they are about, for a mission that has several: by the name of the blank. `mark`: its name on the map. */
export function thereValues(tables, recipe, language, mark) {
  const all = Object.entries(recipeOf(tables, recipe).fields).filter(([, { there }]) => there);
  return Object.fromEntries(all.map(([name, { there }]) => [name, there[language].replace('{to}', () => mark)]));
}

/**
 * The values of a sentence with nothing left to guess: the usual ones filled in, each ref by its id, the side found.
 * Refused: BAD_VALUE, MISSING_FIELD, UNKNOWN_FIELD, NOT_FOUND, AMBIGUOUS_NAME, NOT_FOR_CATEGORY, KEPT_AS_IS, NOT_ON_FOOT, NOT_A_LOAD.
 */
export function completeValues({ state, tables }, recipeName, values) {
  const recipe = recipeOf(tables, recipeName),
    problem = problemWith(schemaOfValues(recipe), values, 'values');
  if (problem) throw new Refusal(problem.code, problem.params);
  const complete = {};
  for (const [name, field] of Object.entries(recipe.fields)) {
    const value = values[name] ?? field.default;
    if (value === undefined || value === '') continue;
    if (field.type === 'group') requireCategory(state, name, field, value);
    if (field.type === 'groups') for (const id of value) requireCategory(state, name, field, id);
    complete[name] = field.type === 'place' || field.type === 'target' ? resolveRef(state, value) : value;
    if (field.type === 'place') requireStill(state, complete[name]);
  }
  if (complete.flightId) delete complete.aircraft; // one flight, or a kind of aircraft: the flight says more
  for (const field of ['flights', 'others']) if (complete[field]) complete[field] = [...new Set(complete[field])];
  // those who count later are beside some who count at once, and have their hour
  const hasOthers = complete.flights && OF_OTHERS.every((field) => complete[field]);
  if (!hasOthers) for (const field of OF_OTHERS) delete complete[field];
  if (complete.otherId) requireFoes(state, complete);
  if (complete.troops) requireTroops({ state, tables }, complete);
  if (complete.loadId) requireLoad(state, complete.loadId);
  if (recipe.fields.side && !complete.side) complete.side = sideOf(state, complete);
  return complete;
}

/** Those who wake a fight from an hour on, that hour, and how near they come. */
const OF_OTHERS = ['others', 'othersAfterS', 'othersM'];

function requireCategory(state, field, { categories }, id) {
  const { kind } = resolveRef(state, { kind: 'group', id }),
    { category } = groupById(state, id);
  if (!categories.includes(category)) throw new Refusal('NOT_FOR_CATEGORY', { kind, id, field, category, allowed: categories });
}

/** Refuses two forces of one side for a fight: BAD_VALUE, with `why`. */
function requireFoes(state, { groupId, otherId }) {
  const [side, other] = [groupId, otherId].map((id) => groupById(state, id).side);
  if (side === other) throw new Refusal('BAD_VALUE', { field: 'values.otherId', side, why: 'sameSide' });
}

/** The men that a sentence carries, each group once; as many as there are is « all of them ». Refused: NOT_ON_FOOT. */
function requireTroops({ state, tables }, complete) {
  complete.troops = [...new Set(complete.troops)];
  const strange = complete.troops.map((id) => groupById(state, id)).find((group) => !isInfantry(tables, group));
  if (strange) throw new Refusal('NOT_ON_FOOT', { id: strange.id, type: strange.units[0].type });
  if (complete.enough >= complete.troops.length) delete complete.enough;
}

/** Refuses a static that nobody can sling: NOT_A_LOAD. */
function requireLoad(state, id) {
  const [unit] = groupById(state, id).units;
  if (!isLoad(unit)) throw new Refusal('NOT_A_LOAD', { id, type: unit.type });
}

/**
 * Whose sentence it is: that of the flight it watches, of the load or of the men, else that of the only side with players, else the one
 * that faces what it names.
 */
function sideOf(state, { flightId, flights, loadId, troops, groupId, target, around, at, spawnId }) {
  const own = flightId ?? flights?.[0] ?? loadId ?? troops?.[0];
  const facing = (id) => ({ blue: 'red', red: 'blue' })[groupById(state, id)?.side];
  const withPlayers = SIDES.filter((side) => groups(state).some((group) => group.side === side && group.players));
  const named = [groupId, ...[target, around, at].map((ref) => (ref?.kind === 'group' ? ref.id : undefined)), spawnId].find(Boolean);
  const side = (own && groupById(state, own).side) ?? (withPlayers.length === 1 ? withPlayers[0] : facing(named));
  if (!SIDES.includes(side)) throw new Refusal('MISSING_FIELD', { field: 'values.side' });
  return side;
}

/** The groups and the other things that a sentence names, by the name of the blank: `[{ field, kind, id }]`. */
export function refsOfValues(values) {
  return Object.entries(values).flatMap(([field, value]) => {
    if (field.endsWith('Id')) return [{ field, kind: 'group', id: value }];
    if (Array.isArray(value)) return value.map((id) => ({ field, kind: 'group', id }));
    return value?.kind ? [{ field, kind: value.kind, id: value.id }] : [];
  });
}

/** Where a thing is, or null when it is gone. */
export function placeOf(state, { kind, id }) {
  const find = { group: () => groupById(state, id), target: () => targetOf(state, id), zone: () => zones(state).find((z) => z.id === id) },
    found = find[kind]();
  return found ? { x: found.x, y: found.y } : null;
}

/** Refuses a zone that follows a unit: the file says where it is from there, and it moves. */
function requireStill(state, { kind, id }) {
  if (kind === 'zone' && zones(state).find((zone) => zone.id === id).linkedTo) throw new Refusal('KEPT_AS_IS', { kind, id, why: 'linked' });
}

function targetOf(state, id) {
  return state.meta.targets.find((target) => target.id === id);
}

const SHARE_OF_WAY = 0.7,
  LEAST_M = 500;

/** For somebody who is this far when the mission starts, a distance at which he is not there yet, in round numbers. */
export function shortOf(metres) {
  const most = metres * SHARE_OF_WAY,
    step = most >= 1000 ? 1000 : 100;
  return Math.max(LEAST_M, Math.floor(most / step) * step);
}

/** What the zone of a sentence goes around, as a ref, or null: what it names, or the group that waits. */
export function middleOf({ around, at, distanceM, groupId }) {
  return around ?? at ?? (distanceM ? { kind: 'group', id: groupId } : null);
}

/** What one must know of a sentence as it is filled in: with a flight or a kind of aircraft, it no longer watches the whole side. */
export function trapsOf(tables, { recipe, values: { flightId, flights, aircraft } }) {
  const watches = flightId || flights ? 'WATCHES_ONE_FLIGHT' : aircraft ? 'WATCHES_HELICOPTERS' : 'WATCHES_THE_SIDE';
  return recipeOf(tables, recipe).traps.map((trap) => (trap === 'WATCHES_THE_SIDE' ? watches : trap));
}

/** Does a group leave the place where it starts? */
export const rolls = ({ route }) => route.length > 1;

/**
 * The zone that a sentence needs, or null. `carrier`: the unit that it goes with, when what it is about has a way to go; the players then
 * meet it somewhere else than where it starts. A convoy that the sentence itself holds stands still, and a group that is not there yet
 * carries nothing.
 */
export function zoneOfValues(state, { recipe, values }) {
  if (values.to) return { ...values.to, radiusM: values.radiusM ?? values.distanceM, carrier: null };
  const middle = middleOf(values),
    place = middle && placeOf(state, middle);
  if (!place) return null;
  const group = middle.kind === 'group' && middle.id !== values.spawnId && recipe !== 'convoyLeaves' && groupById(state, middle.id),
    carrier = group && rolls(group) && !group.lateActivation ? group.units[0] : null;
  return { ...place, radiusM: values.distanceM ?? MARK_RADIUS_M, carrier };
}

/** The men that a sentence carries. */
export const menOfValues = (state, { troops }) => troops.flatMap((id) => groupById(state, id).units);

/**
 * The other zone of a sentence that has two, or null. That of a fight that also counts `others` is a wider one around the same force: they
 * pass further away. Of one that carries troops, it is beside the men who wait (`made.beside`), unless somebody says where: its middle is
 * where the crews have a mark on their map, and nobody is to land on the men.
 */
export function fromZoneOfValues(state, values, { beside } = {}) {
  const { from, troops, flightId, radiusM, others, othersM } = values;
  if (others) return zoneOfValues(state, { values: { ...values, distanceM: othersM } });
  if (!troops || !flightId) return null; // whom the AI takes, it finds by itself
  const { x, y } = from ?? centre(menOfValues(state, values)),
    step = from ? undefined : beside;
  return { x: x + (step?.x ?? 0), y: y + (step?.y ?? 0), radiusM, carrier: null };
}

/**
 * The units and the zones that a sentence names without the user saying so. Refused: CANNOT_BE_SEEN, for what no condition of DCS sees
 * destroyed: a runway, or a target of the map that has no zone.
 */
export function namedBy(state, { target, flightId, loadId, troops }, recipe) {
  if (target?.kind === 'target') {
    const { kind, zoneId } = targetOf(state, target.id);
    if (kind === 'runway' || !zoneId) throw new Refusal('CANNOT_BE_SEEN', { ...target, why: kind === 'runway' ? 'runway' : 'noZone' });
    return { targetZoneId: zoneId };
  }
  const units = (id) => ({ unitIds: groupById(state, id).units.map((unit) => unit.id) });
  if (target) return groupById(state, target.id).category === 'static' ? units(target.id) : {}; // DCS names a static by its unit
  if (loadId) return units(loadId);
  if (troops && flightId) return { ...units(flightId), men: Math.max(...troops.map((id) => groupById(state, id).units.length)) };
  return recipe === 'flightLanded' ? units(flightId) : {};
}

const WORD = /\{(men|kg|s)\}/g;

/** The texts of a sentence as the players read them, by the name of the field: with the men of a load, their mass and the wait in them. */
export function textsOf({ triggerRecipes: { recipes } }, { recipe, values, made }) {
  const waits = { boarding: values.boardS, leaving: values.leaveS },
    { men, kg } = { men: made.men, kg: made.men * values.manKg };
  const isText = ([, { type }]) => type === 'text',
    said = (field) => values[field]?.replace(WORD, (word, name) => ({ men, kg, s: waits[field] })[name] ?? word);
  return Object.fromEntries(
    Object.entries(recipes[recipe]?.fields ?? {})
      .filter(isText)
      .map(([field]) => [field, made.men ? said(field) : values[field]]),
  );
}
