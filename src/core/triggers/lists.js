/**
 * The two lists where a trigger sits, `trigrules` and `trig`, kept in step. Both count from 1 without a hole, and the texts of `trig` say
 * the number of their own trigger: when one goes away, those that follow it move up and their number changes. Nothing else of a trigger
 * that is not ours ever does.
 */
import { fromJS, get, isTable, keys, list, relist, removeIn, sameValue, setIn } from '../lua.js';
import { withRoot } from '../state.js';
import { mission } from '../edit.js';
import { Refusal } from '../refusal.js';
import { compileRule } from './compile.js';

const RE_DONE = /( mission\.trig\.(?:func|events\["[^"]*"\])\[)\d+(\]=nil;)$/;
const RE_OWN = /(mission\.trig\.(?:conditions|actions|flag)\[)\d+(\])/g;

/** How each list of `trig` says its number: nowhere, at the end of its text, or all along. */
const RENUMBER = {
  conditions: (text) => text,
  flag: (value) => value,
  actions: (text, n) => text.replace(RE_DONE, `$1${n}$2`),
  func: (text, n) => text.replace(RE_OWN, `$1${n}$2`),
};
RENUMBER.funcStartup = RENUMBER.func;
const LISTS = Object.keys(RENUMBER);

/** The triggers as the file holds them, in order. */
export function rulesOf(state) {
  return list(get(mission(state), 'trigrules'));
}

/**
 * The state with these rules at these places. What there is more of goes to the end of the list; what there is less of goes away.
 * Refused: TRIGGERS_OUT_OF_STEP when the two lists of the file do not have the same numbers.
 * @param {number[]} places
 * @param {object[]} rules  plain JavaScript, as in `trigrules`
 */
export function putRules(state, catalog, places, rules) {
  requireInStep(state);
  const count = rulesOf(state).length;
  let root = mission(state);
  rules.forEach((rule, i) => (root = withRule(root, catalog, places[i] ?? count + 1 + i - places.length, fromJS(rule))));
  for (const place of places.slice(rules.length).sort((a, b) => b - a)) root = withoutRule(root, place);
  return withRoot(state, 'mission', root);
}

function requireInStep(state) {
  const count = rulesOf(state).length,
    trig = get(mission(state), 'trig');
  const lists = [get(mission(state), 'trigrules'), ...LISTS.map((name) => get(trig, name)), ...eventLists(trig).map(([, table]) => table)];
  const beyond = lists.filter(isTable).some((table) => keys(table).some((key) => typeof key === 'number' && key > count));
  if (beyond) throw new Refusal('TRIGGERS_OUT_OF_STEP', { count });
}

function eventLists(trig) {
  const events = get(trig, 'events');
  return isTable(events)
    ? keys(events)
        .map((event) => [event, get(events, event)])
        .filter(([, table]) => isTable(table))
    : [];
}

function withRule(root, catalog, place, rule) {
  const old = get(root, 'trig'),
    texts = compileRule(catalog, rule, place);
  const stays = (path) => texts.some(([[list0, event]]) => list0 === path[0] && (list0 !== 'events' || event === path[1]));
  const cleared = isTable(old) ? eachList(old, (table, renumber, path) => (stays(path) ? table : removeIn(table, [place]))) : fromJS({});
  const trig = texts.reduce((table, [path, value]) => setIn(table, path, value), cleared);
  const same = sameValue(get(root, 'trigrules', place), rule);
  return setIn(same ? root : setIn(root, ['trigrules', place], rule), ['trig'], trig);
}

function withoutRule(root, place) {
  const rules = get(root, 'trigrules');
  const next = relist(
    rules,
    list(rules).filter((rule, i) => i !== place - 1),
  );
  return setIn(
    setIn(root, ['trigrules'], next),
    ['trig'],
    eachList(get(root, 'trig'), (table, renumber) => moveUp(table, place, renumber)),
  );
}

/** `trig` with each of its lists changed. An event that nothing waits for any more goes away. */
function eachList(trig, change) {
  let next = trig;
  for (const name of LISTS) if (isTable(get(trig, name))) next = setIn(next, [name], change(get(trig, name), RENUMBER[name], [name]));
  for (const [event, table] of eventLists(trig)) {
    const left = change(table, RENUMBER.func, ['events', event]);
    next = keys(left).length ? setIn(next, ['events', event], left) : removeIn(next, ['events', event]);
  }
  return next;
}

/** The list without the entry of `place`; those that follow take the number before theirs. */
function moveUp(table, place, renumber) {
  const later = keys(table)
    .filter((key) => typeof key === 'number' && key > place)
    .sort((a, b) => a - b);
  const kept = [place, ...later].reduce((t, key) => removeIn(t, [key]), table);
  return later.reduce((t, key) => setIn(t, [key - 1], renumber(get(table, key), key - 1)), kept);
}
