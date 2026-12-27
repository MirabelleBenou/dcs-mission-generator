/**
 * DCS keeps each trigger twice: as its author wrote it (`trigrules`), and as the text of the Lua that the game runs (`trig`). Its editor
 * writes the second from the first when it saves; so do we, to the letter.
 */
import { get, isTable, list } from '../lua.js';

const OR = 'or';
const IN_THE_DICTIONARY = 'getValueDictByKey',
  IN_THE_RESOURCES = 'getValueResourceByKey';
const DIGITS = 14; // Lua 5.1 writes a number with "%.14g"

/** The text that Lua 5.1 gives to a number. */
export function numberText(value) {
  if (!Number.isFinite(value)) throw new TypeError(`${value} cannot be written in a trigger`);
  const [digits, power] = value.toExponential(DIGITS - 1).split('e'),
    exponent = Number(power);
  if (exponent >= -4 && exponent < DIGITS) return String(Number(value.toPrecision(DIGITS)));
  return `${Number(digits)}e${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
}

/** The text that Lua 5.1 gives to a string with "%q". Whatever the string holds, it does not get out of its quotes. */
export function quoted(text) {
  const inside = text.replace(/["\\\n\r\0]/g, (c) => ({ '\r': '\\r', '\0': '\\000' })[c] ?? `\\${c}`);
  return `"${inside}"`;
}

function valueText(value) {
  return typeof value === 'string' ? quoted(value) : typeof value === 'number' ? numberText(value) : String(value);
}

/** One argument of a call. The editor puts the default in the place of what is missing, and of what is false. */
function argumentText(item, { field, type, default: usual = '' }) {
  const orUsual = (value) => (value === undefined || value === false ? usual : value);
  if (type === 'text' || type === 'luaKey')
    return `${IN_THE_DICTIONARY}(${valueText(orUsual(get(item, `KeyDict_${field}`) ?? get(item, field)))})`;
  const value = orUsual(get(item, field));
  if (type === 'file') return `${IN_THE_RESOURCES}(${valueText(value)})`;
  if (type === 'task') return [1, 2].map((i) => valueText(isTable(value) ? (get(value, i) ?? '') : '')).join(', ');
  if (type === 'megahertz') return numberText(value * 1000);
  return valueText(value);
}

/** One condition or one action as a call, or null when the catalogue does not know it. */
export function callText({ predicates }, item) {
  const predicate = get(item, 'predicate');
  if (!Object.hasOwn(predicates, predicate)) return null;
  return `${predicate}(${predicates[predicate].args.map((argument) => argumentText(item, argument)).join(', ')})`;
}

/**
 * The conditions of a trigger one after the other, with what stands between them: `{ join }` or `{ item }`. Two conditions that nothing
 * joins are joined by « and »; an « or » that comes first, or after another, does not count.
 */
export function joined(items) {
  const parts = [];
  for (const item of items) {
    const isOr = get(item, 'predicate') === OR,
      follows = parts.at(-1)?.item !== undefined;
    if (follows) parts.push({ join: isOr ? OR : 'and' });
    if (!isOr) parts.push({ item });
  }
  return parts;
}

function conditionText(catalog, rule) {
  const parts = joined(list(get(rule, 'rules')));
  if (!parts.some(({ item }) => item)) return 'return(true)';
  const texts = parts.map(({ join, item }) => join ?? callText(catalog, item));
  return texts.includes(null) ? null : `return(${texts.join(' ')} )`;
}

function actionText(catalog, rule, index) {
  const calls = list(get(rule, 'actions')).map((item) => callText(catalog, item));
  if (calls.includes(null)) return null;
  const done = get(rule, 'predicate') === 'triggerOnce' ? ` mission.trig.${listOf(rule)}[${index}]=nil;` : '';
  return calls.map((call) => `${call};`).join('') + done;
}

/** The event that wakes a trigger up, or an empty text: then DCS looks at it every second. */
export function eventOf(rule) {
  return get(rule, 'eventlist') || '';
}

function listOf(rule) {
  return eventOf(rule) ? `events["${eventOf(rule)}"]` : 'func';
}

function runText(rule, index) {
  const when = `if mission.trig.conditions[${index}]() then `,
    act = `mission.trig.actions[${index}]()`,
    flag = `mission.trig.flag[${index}]`;
  if (get(rule, 'predicate') !== 'triggerFront' || eventOf(rule)) return `${when}${act} end`;
  return `${when}if not ${flag} then ${act}; ${flag} = true;end; else ${flag} = false; end;`;
}

/**
 * What DCS runs for one trigger, by the path of each text inside `trig`: `[[path, value]…]`.
 * @param {object} catalog  `tables.triggerCatalog`
 * @param {object} rule  one entry of `trigrules`
 * @param {number} index  its place in the list, from 1
 * @returns {[(string | number)[], string | true][] | null}  null when a predicate is not in the catalogue
 */
export function compileRule(catalog, rule, index) {
  const condition = conditionText(catalog, rule),
    action = actionText(catalog, rule, index);
  if (condition === null || action === null) return null;
  const event = eventOf(rule),
    start = get(rule, 'predicate') === 'triggerStart' ? 'funcStartup' : 'func';
  const run = [event ? ['events', event, index] : [start, index], runText(rule, index)],
    never = event && !Object.hasOwn(catalog.events, event); // the editor writes nothing for an event it does not have
  return [[['conditions', index], condition], [['actions', index], action], ...(never ? [] : [run]), [['flag', index], true]];
}

/** Says the same as another one when, and only when, DCS does the same thing with both. Null when the catalogue cannot tell. */
export function meaningOf(catalog, rule) {
  const compiled = compileRule(catalog, rule, 0);
  return compiled && JSON.stringify(compiled);
}
