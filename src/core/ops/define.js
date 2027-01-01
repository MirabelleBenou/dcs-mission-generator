/**
 * What every operation is made of. An operation is a pure function: a state goes in, another comes out, and the first is still there to
 * undo.
 */
import { PLAYER_SKILLS } from '../kinds.js';
import { MARCH_FORMATIONS, WAYPOINT_TYPES } from '../route.js';
import { GROUP_META } from '../meta.js';
import { problemWith } from '../schema.js';
import { Refusal } from '../refusal.js';
import { SIDES, CATEGORIES } from '../state.js';

/**
 * @typedef {{ state: import('../state.js').State, terrain: object | null, tables: object }} Context
 * @typedef {{ kind: string, id: number }} Ref
 * @typedef {{ state?: object, changed?: Ref[], warnings?: { code: string, params: object, refs: Ref[] }[] }} Result  with the other
 *   values it returns
 */

/**
 * @param {{ name: string, summary: string, input: object, refuses?: { code: string, when: string }[], returns?: object,
 *   kind?: 'read' | 'write' | 'file', touches?: boolean, run: (ctx: Context, input: object) => Result }} op
 *   `touches`: it changes groups that are there, and marks them so. It then takes `touch: false`, for who puts by batch
 */
export function defineOp({ kind = 'write', refuses = [], returns = {}, touches = false, input, ...op }) {
  const properties = touches ? { ...input.properties, touch: { type: 'boolean' } } : input.properties;
  return Object.freeze({ kind, refuses, returns, input: { ...input, properties }, ...op });
}

/**
 * Runs an operation from inside another one: what it is given is checked as `runOperation` does, for it may come from a file.
 * @param {{ input: object, run: (ctx: Context, input: object) => Result }} op
 */
export function runChecked(op, ctx, input) {
  const problem = problemWith(op.input, input);
  if (problem) throw new Refusal(problem.code, problem.params);
  return op.run(ctx, input);
}

/** The schema of an object that takes these fields and no other. A name that ends with ? is optional. */
export function fields(shape) {
  const names = Object.keys(shape),
    bare = (name) => name.replace(/\?$/, '');
  return {
    type: 'object',
    properties: Object.fromEntries(names.map((name) => [bare(name), shape[name]])),
    required: names.filter((name) => !name.endsWith('?')),
    additionalProperties: false,
  };
}

export const TEXT = { type: 'string' };
/** A text that DCS shows: letters, tabs and, but for a title, new lines. Other control characters are refused, and half a letter too. */
export const TITLE = { type: 'string', pattern: '^[^\\u0000-\\u0008\\u000a-\\u001f\\u007f\\ud800-\\udfff]*$' };
export const LONG_TEXT = { type: 'string', pattern: '^[^\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f\\ud800-\\udfff]*$' };
export const NAME = { type: 'string', minLength: 1 };
export const YES_NO = { type: 'boolean' };
/** No map is as wide as that: past it, nothing could be drawn. */
export const METRES = { type: 'number', minimum: 0, maximum: 3000000 };
export const DEGREES = { type: 'number' };
/** An hour, in seconds from the start of the mission. */
export const SECONDS = { type: 'number', minimum: 0 };
export const ID = { type: 'integer', minimum: 1 };
export const SIDE = { enum: SIDES };
export const CATEGORY = { enum: CATEGORIES };
export const POINT = fields({ x: { type: 'number' }, y: { type: 'number' } });
export const AI_SKILLS = ['Average', 'Good', 'High', 'Excellent', 'Random'];
export const SKILL = { enum: [...AI_SKILLS, ...PLAYER_SKILLS] };
export const META = GROUP_META;
/**
 * What a group is told at its start. Rules of engagement: 2 free, 3 return fire, 4 hold. Alarm: 0 automatic, 1 green, 2 red. Dispersal
 * under fire, in seconds. src/core/orders.js says who can be told what.
 */
export const ORDERS = fields({
  'roe?': { enum: [2, 3, 4] },
  'alarm?': { enum: [0, 1, 2] },
  'dispersalS?': { type: 'integer', minimum: 0, maximum: 3600 },
  'immortal?': YES_NO,
  'invisible?': YES_NO,
});
export const WAYPOINT_FIELDS = {
  'name?': TEXT,
  'altM?': { type: 'number', minimum: -500, maximum: 30000 },
  'altRef?': { enum: ['MSL', 'AGL'] },
  'speedKmh?': { type: 'number', minimum: 1, maximum: 3000 },
  'etaS?': SECONDS,
  'type?': { enum: WAYPOINT_TYPES },
  'formation?': { enum: MARCH_FORMATIONS },
  'airbaseId?': ID,
  'padId?': ID,
};
export const WAYPOINT = fields({ pos: POINT, ...WAYPOINT_FIELDS });

/** Things that can be moved, turned or taken away, by id, or by name when only one has it. */
export function refs(kinds) {
  return { type: 'array', minItems: 1, items: fields({ kind: { enum: kinds }, 'id?': { type: 'integer' }, 'name?': TEXT }) };
}

/** What an operation says of the flights that followed the objective. Any that moves it gives it, whether it says so here or not. */
export const FOLLOWED =
  'the flights whose points moved with the objective: `[{ groupId, name, indexes, tasks, byBearingDeg, byDistanceM }]`, `indexes` in ' +
  'their route; `tasks`: how many of their tasks aim at its new place';

/**
 * Refusals that several operations share. NOT_UTF8 can come from any that writes a text, when the file is in another encoding. Two more can
 * come from any that changes a group: AMBIGUOUS_ID, when the file has two things with one id, and
 * KEPT_AS_IS, when a group of the file has no unit, no point or no place, or no list of tasks where one is needed. LOCKED comes from any
 * that would move a group whose padlock is on, or take it away (`src/core/locks.js`).
 */
export const REFUSALS = {
  notFound: { code: 'NOT_FOUND', when: 'nothing has this id or this name; `close` gives the names that look like it' },
  badGround: { code: 'BAD_GROUND', when: 'a unit would stand in water, forest, a town, an airfield or on a steep slope; `why` says which' },
  outside: { code: 'OUTSIDE_THEATRE', when: 'the place is not on the map' },
  nameTaken: { code: 'NAME_TAKEN', when: 'the name is taken; `free` gives one that is not' },
  unknownType: { code: 'UNKNOWN_TYPE', when: 'DCS has no such type: it would turn an aircraft into an A-10C and drop anything else' },
  notFlyable: { code: 'NOT_FLYABLE', when: 'no player can fly this type' },
  playerTaken: {
    code: 'PLAYER_TAKEN',
    when: 'the mission has its one « Player » already; `unitId` says who. Several players are « Client »',
  },
  wrongStand: { code: 'WRONG_STAND', when: 'the stand is for another kind of aircraft, or too small' },
  headingFromRoute: { code: 'HEADING_FROM_ROUTE', when: 'a heading and a route: DCS turns the units along the first leg' },
  notInCountry: { code: 'TYPE_NOT_IN_COUNTRY', when: 'this country does not have this type' },
  otherSide: {
    code: 'COUNTRY_ON_OTHER_SIDE',
    when: 'the country belongs to another side in this mission, or it is neutral and has groups; `side` says which',
  },
  unknownCountry: { code: 'UNKNOWN_COUNTRY', when: 'DCS has no such country' },
  parked: { code: 'PARKED', when: 'the group starts from a stand, a runway or a pad, and stays there' },
  water: { code: 'BAD_GROUND', when: 'a point is where the group cannot stand, or a leg off the roads crosses water' },
  notForCategory: { code: 'NOT_FOR_CATEGORY', when: 'the field means nothing for this kind of group' },
  noTime: { code: 'UNREACHABLE_TIME', when: 'the hour of a point cannot be kept; `earliestS` gives the first one that can' },
  speedAndTime: {
    code: 'SPEED_AND_TIME',
    when: 'a point has a fixed speed or a fixed hour; a flight may have both, and waits before it goes, unless this speed is too slow',
  },
};
