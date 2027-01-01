/**
 * From what the assistant asks to operations of the core: places turned into metres, the country of a side, a template worked out, and the
 * closest free ground when the one that was asked takes nothing. What is not for him is refused here, before anything runs. No DOM.
 */
import { freeName, usedNames } from '../../core/edit.js';
import { distance } from '../../core/geo.js';
import { listOperations, runOperation, withEarlier } from '../../core/ops/registry.js';
import { fields } from '../../core/ops/define.js';
import { taskParams } from '../../core/ops/jobs.js';
import { Refusal } from '../../core/refusal.js';
import { problemWith } from '../../core/schema.js';
import { schemaOfValues } from '../../core/triggers/recipes.js';
import { clock, groupById, groups, tasksAt } from '../../core/views.js';
import { everyTemplate, findTemplate, isFlotilla, workOut } from '../../engine/templates.js';
import { countryFor } from '../countries.js';
import { closestRoom } from '../map/room.js';
import { facing } from '../map/facing.js';
import { groundPlaces, seaPlaces } from '../map/tools/template_places.js';
import { localName } from '../names.js';
import { attempt, withBatch } from './draft.js';
import { aircraftNamed } from './flights.js';
import { HINTS } from './hints.js';
import { SET_LIFE, lifeAskedFor } from './life.js';
import { SAID_PLACE, pointOf, withPoints } from './places.js';
import { signature } from './signature.js';

/** What the page does for the generator, for its own map and for its files; the scripts and the padlocks belong to the user. */
const NOT_HIS = ['new_mission', 'add_file', 'set_file', 'remove_file', 'reorder_files', 'set_generator', 'set_event', 'set_drawings',
  'show_drawings', 'write_drawings', 'set_briefing_maps', 'lock_groups', 'apply_batch', 'place_template', 'place_ensemble', 'set_life'];
/** Fields of operations that are his, that would do what is not. */
const NOT_HIS_FIELDS = ['meta', 'touch', 'locked'];
const SCRIPT = 'runScript';

/** Three thousand metres from where it was asked, it would no longer be there. */
const AROUND_M = 3000;
const LABEL = 'assistant';
/** Closer than that, two sites would be one on top of the other. */
const APART_M = 300;

export const PUT_TEMPLATE = {
  name: 'put_template',
  kind: 'write',
  summary: 'Puts a ready-made group: a missile battery, a tank company, a column, a depot, a flotilla (`list_templates` gives them). '
    + 'Its units are laid out on ground that takes them.',
  input: fields({ template: { type: 'string', minLength: 1 }, side: { enum: ['blue', 'red'] }, pos: SAID_PLACE,
    'level?': { enum: ['easy', 'normal', 'hard'] }, 'headingDeg?': { type: 'number' }, 'name?': { type: 'string', minLength: 1 } }),
  refuses: [{ code: 'UNKNOWN_TEMPLATE', when: 'there is no such template; `allowed` gives them' },
    { code: 'BAD_GROUND', when: 'no ground within 3 km takes it' }],
  returns: { groupIds: 'its groups, the main one first', unitIds: 'the units of each' },
};

/** The operations that the assistant may ask for, as `listOperations` gives them. */
export const hisOperations = () => [PUT_TEMPLATE, SET_LIFE,
  ...listOperations().filter(({ name, kind }) => kind === 'write' && !NOT_HIS.includes(name))];
const known = new Map(hisOperations().map((op) => [op.name, op]));
export const operationNamed = (name) => known.get(name);

const CATEGORY_OF = { add_group: 'vehicle', add_ships: 'ship', add_static: 'static', add_support: 'plane' };
/** They go to the closest place that takes them by themselves. */
const FINDS_ROOM = ['move_objects', 'rotate_objects', 'duplicate_objects'];
/** They take an aircraft by the name that people give it too. */
const TAKES_AIRCRAFT = ['add_flight', 'set_flight_type'];
/** What is put, and has to be told where it stands: the field that says where it was asked. */
const SPOT_OF = { add_group: 'pos', add_static: 'pos', add_farp: 'pos', add_ships: 'pos', put_template: 'pos', carry_troops: 'to' };
/** What can go a little further, by the field that says where. */
const GOES_ASIDE = { add_group: ['pos', 'vehicle'], add_static: ['pos', 'static'], add_farp: ['pos', 'static'],
  carry_troops: ['to', 'vehicle'] };
/** Two things asked at one place would stand one in the other. */
const TOUCHING_M = 12;

/**
 * A list of operations on the draft, all or nothing. What the ground does not take, or what would stand on something else, goes to the
 * closest place that takes it: `aside` says how far. `spots`: the points that were asked, each at the place of its operation.
 * @param {import('./draft.js').Draft} draft @param {{ op: string, input: object }[]} asked @param {import('./order.js').Env} env
 */
export function changeDraft(draft, asked, env) {
  return attempt(() => {
    const aside = [], setAside = (index) => (metres) => metres && aside.push({ index, metres });
    const ready = [];
    // the life of the bases goes around what the same list has just put
    const soFar = () => (ready.length ? withBatch(draft, env, ready).draft : draft) ?? draft;
    asked.forEach(({ op, input = {} }, index) => ready.push(at(index, op, () => (op === SET_LIFE.name
      ? lifeAskedFor(soFar().state, input, env) : prepared(draft, { op, input }, { ...env, setAside: setAside(index) })))));
    const where = { state: draft.state, ...env }, spots = asked.map(({ op, input }, index) => (
      input?.[SPOT_OF[op]] ? at(index, op, () => pointOf(where, input[SPOT_OF[op]])) : null));
    const run = () => withBatch(draft, env, ready, { notes: { aside: [...aside] } });
    let done = run();
    for (let index = toMove(done, ready, aside); index >= 0; index = toMove(done, ready, aside)) {
      const before = index ? withBatch(draft, env, ready.slice(0, index)) : { ok: true, draft, results: [] };
      const found = before.ok && elsewhere(before, ready[index], env);
      if (!found) break;
      ready[index] = { ...ready[index], input: { ...ready[index].input, ...found.input } };
      aside.push({ index, metres: found.metres });
      done = run();
    }
    return done.ok ? { ...done, aside, spots } : done;
  });
}

/** The operation that has to go elsewhere, by its place in the list, or -1. None goes twice. */
function toMove(done, ready, aside) {
  const isNew = (index) => ready[index].op in GOES_ASIDE && !aside.some((one) => one.index === index);
  if (!done.ok) {
    const { code, params } = done.error;
    return code === 'OPERATION_FAILED' && params.code === 'BAD_GROUND' && isNew(params.index) ? params.index : -1;
  }
  const all = groups(done.draft.state), unitsOf = (id) => all.find((group) => group.id === id)?.units ?? [];
  return ready.findIndex((_, index) => {
    const id = done.results[index].groupId;
    if (!id || !isNew(index)) return false;
    const own = unitsOf(id), others = all.filter((group) => group.id !== id).flatMap((group) => group.units);
    return own.some((unit) => others.some((other) => distance(unit, other) < TOUCHING_M));
  });
}

/** A refusal before the batch runs says which operation it is about, as the batch does. */
function at(index, op, run) {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    throw new Refusal('OPERATION_FAILED', { index, op, code: error.code, params: error.params });
  }
}

function prepared({ state }, { op, input }, env) {
  const own = known.get(op);
  if (!own) {
    const isReal = NOT_HIS.includes(op);
    throw new Refusal(isReal ? 'NOT_FOR_ASSISTANT' : 'UNKNOWN_OPERATION', { op, ...(!isReal && { allowed: [...known.keys()] }) });
  }
  const wrong = NOT_HIS_FIELDS.find((name) => Object.hasOwn(input, name));
  if (wrong) throw new Refusal('NOT_FOR_ASSISTANT', { op, field: wrong });
  requireNoScript(state, op, input);
  const where = { state, terrain: env.terrain, language: env.language, aims: env.aims };
  if (op === PUT_TEMPLATE.name) {
    const problem = problemWith(own.input, withoutPoint(input));
    if (problem) throw new Refusal(problem.code, problem.params);
    return templateAt(state, withPoints(where, input), env);
  }
  const placed = withPoints(where, input);
  if (TAKES_AIRCRAFT.includes(op) && typeof placed.type === 'string')
    placed.type = aircraftNamed(placed.type, { year: yearOf(state), isAi: !placed.player,
      side: placed.side ?? groupById(state, placed.groupId)?.side }, env);
  if (FINDS_ROOM.includes(op)) placed.nearbyM ??= AROUND_M;
  return { op, input: withCountry(state, op, placed, env) };
}

/** `pos` may be metres already; the schema of a template only tells of named places. */
const withoutPoint = (input) => (Number.isFinite(input.pos?.x) ? { ...input, pos: { place: 'here' } } : input);

/** A task that runs a script is a script: nobody but the user adds one, changes it or takes it away. */
function requireNoScript(state, op, { groupId, index, taskIndex, task }) {
  const isThere = () => groupById(state, groupId) && tasksAt(state, groupId, index)
    .some((one, i) => one.task === SCRIPT && (taskIndex === undefined || taskIndex === i));
  if (task === SCRIPT || (['change_task', 'remove_task'].includes(op) && isThere()))
    throw new Refusal('NOT_FOR_ASSISTANT', { op, task: SCRIPT });
}

/** DCS wants a country for everything; who says a side means the usual one that has these types. */
function withCountry(state, op, input, { tables }) {
  const schema = known.get(op).input;
  if (!schema.required.includes('country') || input.country || !input.side) return input;
  const type = [input.type, ...(input.units ?? []).map((unit) => unit.type)].filter(Boolean);
  const category = CATEGORY_OF[op] ?? (tables.aircraft.types[input.type]?.helicopter ? 'helicopter' : 'plane');
  const country = countryFor(state, tables, { side: input.side, category: op === 'add_farp' ? 'static' : category, types: type })
    ?? anyCountry(state, tables, input.side);
  return country ? { ...input, country } : input;
}

const anyCountry = (state, tables, side) => countryFor(state, tables, { side, category: 'vehicle', types: [] });

/** What a schema leaves open, because it depends on a word of the input: the values of a sentence, those of a task. */
export function moreOf(name, tables) {
  const hint = HINTS[name] && { hint: HINTS[name] }, signed = (entries) => Object.fromEntries(entries);
  if (['add_trigger', 'set_trigger'].includes(name)) return { ...hint, recipes: signed(Object.entries(tables.triggerRecipes.recipes)
    .map(([id, recipe]) => [id, `"${recipe.en}" values: ${signature(schemaOfValues(recipe))}${usualOf(recipe)}`])) };
  if (['add_task', 'change_task'].includes(name)) return { ...hint, params: signed(Object.entries(taskParams())
    .filter(([task]) => task !== SCRIPT).map(([task, schema]) => [task, signature(schema)])) };
  return hint ?? {};
}

/** What a sentence takes when nothing is said: `; usual: {"afterS":600}`. */
function usualOf({ fields: blanks }) {
  const usual = Object.entries(blanks).filter(([, field]) => field.default !== undefined).map(([name, field]) => [name, field.default]);
  return usual.length ? `; usual: ${JSON.stringify(Object.fromEntries(usual))}` : '';
}

// ---- where it goes

const yearOf = (state) => Number(clock(state).date.slice(0, 4));

function templateNamed(id, tables) {
  const all = [...everyTemplate(tables), ...tables.templates.sites];
  if (!all.some((one) => one.id === id)) throw new Refusal('UNKNOWN_TEMPLATE', { template: id, allowed: all.map((one) => one.id) });
  return findTemplate(id, tables);
}

/** The first way of a template that the ground takes, there or close by: the work is done here, for its units each have their place. */
function templateAt(state, { template: id, side, pos, level = 'normal', headingDeg, name }, env) {
  const { terrain, tables } = env, template = templateNamed(id, tables), isAtSea = isFlotilla(template), year = yearOf(state);
  const category = isAtSea ? 'ship' : 'vehicle', types = isAtSea
    ? workOut(template, { level, layout: 'A', year, side }, tables).units.map(({ type }) => type) : [];
  const country = countryFor(state, tables, { side, category, types }) ?? anyCountry(state, tables, side);
  const how = { wanted: { level, layout: 'A', year, side, country }, ahead: headingDeg ?? facing(state, side, pos),
    name: name ?? freeName(localName(template.name), usedNames(state).group) };
  const { inputsAt, spotsFirst } = (isAtSea ? seaPlaces : groundPlaces)({ terrain, tables }, template, how);
  const store = storeOf(state, env), stepsAt = (spot) => [...inputsAt(spot)].map((input) => [{ op: 'place_template', input }]);
  const isAlone = groups(state).every((group) => distance(group, pos) > APART_M);
  // a column takes the road, when there is one around
  const drives = template.layouts.find(({ id: layout }) => layout === 'A')?.moving;
  const goes = (operations) => store.run('apply_batch', { label: LABEL, operations, dryRun: true }).ok;
  const isFree = isAlone && !drives && stepsAt(pos).find(goes);
  const room = isFree ? { operations: isFree }
    : closestRoom(store, pos, { label: LABEL, category, operationsAt: stepsAt, spotsFirst, withinM: AROUND_M });
  if (!room) throw new Refusal('BAD_GROUND', { why: isAtSea ? 'land' : terrain?.ground(pos), x: pos.x, y: pos.y, withinM: AROUND_M });
  env.setAside(room.spot ? Math.round(distance(room.spot, pos)) : 0);
  return room.operations[0];
}

/** What `closestRoom` asks of a store: to try, and no more. */
const storeOf = (state, { terrain, tables }) => ({ state, terrain,
  run: (op, input) => attempt(() => ({ ok: true, ...runOperation({ state, terrain, tables }, op, input) })) });

/** What changes in the input for the same thing to be on the closest ground that takes it, or null. Its units go along. */
function elsewhere({ draft: { state }, results }, { op, input: written }, env) {
  const [field, category] = GOES_ASIDE[op], input = withEarlier(written, results), from = input[field];
  if (!from) return null;
  const movedTo = ({ x, y }) => {
    const shifted = ({ pos, ...unit }) => ({ ...unit, ...(pos && { pos: { x: pos.x + x - from.x, y: pos.y + y - from.y } }) });
    return { [field]: { x, y }, ...(input.units && { units: input.units.map(shifted) }) };
  };
  const room = closestRoom(storeOf(state, env), from, { label: LABEL, category, withinM: AROUND_M,
    operationsAt: (spot) => [[{ op, input: { ...input, ...movedTo(spot) } }]] });
  return room && { input: movedTo(room.spot), metres: Math.round(distance(room.spot, from)) };
}
