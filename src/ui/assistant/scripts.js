/**
 * No script goes in, out or through by the assistant. What is looked at is the mission that came out, whatever the operations were: what
 * may be written is a short list, and anything else has to be what was there already, in the same group. No DOM.
 */
import { JOB_NAMES, dcsNameOf } from '../../core/jobs.js';
import { get, isTable, keys, list, toJS } from '../../core/lua.js';
import { Refusal } from '../../core/refusal.js';
import { isScript, textOfScript } from '../../core/scripts.js';
import { CATEGORIES } from '../../core/state.js';
import { loadTables } from '../../core/tables.js';
import { NOTES_FILE } from '../../core/triggers/notes.js';
import { sentencesOf } from '../../core/triggers/ours.js';
import { SCRIPTS } from '../../core/triggers/sentences.js';
import { translated } from '../../core/dictionary.js';
import { groupById } from '../../core/views.js';
import { indexOf } from '../../core/walk.js';

const SCRIPT = 'runScript';
/**
 * What a group may be told, by the names of DCS: our jobs but the script, what wraps them, and what only its editor writes. None of them
 * runs a text. Whatever is not here stays where it is, and goes nowhere else.
 */
const WRAPS = ['ComboTask', 'ControlledTask', 'WrappedAction', 'Option', 'NoTask'];
const OF_THE_EDITOR = ['EPLRS', 'EWR', 'SetInvisible', 'SetImmortal', 'SetUnlimitedFuel', 'SetFrequencyForUnit', 'StopRoute',
  'StopTransmission', 'DeactivateBeacon', 'DeactivateICLS', 'DeactivateLink4', 'DeactivateACLS', 'CarpetBombing', 'Strafing',
  'EngageUnit', 'FAC_EngageGroup', 'GroundEscort', 'FollowBigFormation', 'DisembarkFromTransport', 'CargoTransportation', 'Paratroopers'];
const SCRIPTED = ['Script', 'ScriptFile'];
const MAY = new Set([...WRAPS, ...OF_THE_EDITOR, ...JOB_NAMES.filter((job) => job !== SCRIPT)
  .flatMap((job) => CATEGORIES.map((category) => dcsNameOf(job, category))).filter(Boolean)]);
/** A Lua text that DCS runs to know whether a task begins or ends. */
const CONDITION = 'condition';


/** Does a task of this name run nothing but what DCS gives it to do? */
export const isKnownTask = (id) => MAY.has(id) || SCRIPTED.includes(id);

// ---- the texts of the scripts, wherever they are

/** Where DCS runs a text: under these names, and under those of a message when the predicate says so. */
const LUA_KEYS = [CONDITION, 'command', 'initScript'], RUNS_LUA = /^(a_do_script|c_lua_predicate)$/, TEXT_KEYS = ['text', 'KeyDict_text'];
export const isLua = (name, { predicate }) => LUA_KEYS.includes(name) || (RUNS_LUA.test(predicate) && TEXT_KEYS.includes(name));
/** A shorter one says nothing, and would be found in any word. */
const LEAST = 5;

const inTable = new WeakMap();
function luaIn(table, isAll = false) {
  if (!isTable(table)) return [];
  if (!inTable.has(table)) {
    const predicate = get(table, 'predicate');
    inTable.set(table, keys(table).flatMap((key) => {
      const value = get(table, key);
      return typeof value === 'string' ? (isAll || isLua(key, { predicate }) ? [value] : []) : luaIn(value, isAll);
    }));
  }
  return inTable.get(table);
}

/**
 * Every Lua text of a mission, the longest first: in the tasks and their conditions, the triggers, what DCS made of them (`trig`, where
 * all is Lua), the goals, the script of the start and the files. None of them goes out to a model.
 * @param {object} state @returns {string[]}
 */
export function scriptsIn(state) {
  const { docs: { mission: { root } }, files } = state, start = get(root, 'initScript');
  const tables = [...indexOf(root).all.map(({ table }) => table), get(root, 'trigrules'), get(root, 'goals')];
  const written = [...tables.flatMap((table) => luaIn(table)), ...luaIn(get(root, 'trig'), true),
    ...(typeof start === 'string' ? [start] : [])];
  const inFiles = files.filter(isScript).map((file) => textOfScript(file) ?? '');
  const all = [...written, ...written.map((text) => translated(state, text)), ...inFiles];
  return [...new Set(all.map((text) => text.trim()))].filter((text) => text.length >= LEAST && !text.startsWith('DictKey_'))
    .sort((a, b) => b.length - a.length);
}

// ---- what a batch may do to them

/** All that a group holds and that the list does not know, each as a text: `{ said, isScript }`. */
function strangeIn(table, found = []) {
  if (!isTable(table)) return found;
  const id = get(table, 'id'), lua = get(table, CONDITION);
  if (typeof id === 'string' && isTable(get(table, 'params')) && !MAY.has(id))
    found.push({ said: JSON.stringify(toJS(table)), isScript: SCRIPTED.includes(id) });
  if (typeof lua === 'string' && lua.trim()) found.push({ said: lua, isScript: true });
  for (const key of keys(table)) strangeIn(get(table, key), found);
  return found;
}
const known = new WeakMap();
function strangeOf(table) {
  if (!known.has(table)) known.set(table, strangeIn(table));
  return known.get(table);
}

/** The first of a list that the other has not as many times, or undefined. */
function lacking(list, others) {
  const rest = others.map(({ said }) => said);
  return list.find(({ said }) => {
    const at = rest.indexOf(said);
    if (at >= 0) rest.splice(at, 1);
    return at < 0;
  });
}

/** Does this group of a mission hold a script? */
export const hasScript = ({ docs }, groupId) => {
  const placement = indexOf(docs.mission.root).groups.get(groupId);
  return Boolean(placement && strangeOf(placement.table).some(({ isScript }) => isScript));
};

/**
 * Refused: NOT_FOR_ASSISTANT, when a script came, went, was copied or changed: in a group that stays, in a trigger, among the files. A
 * group that goes away whole takes its own with it: the card names it.
 * @param {object} before @param {object} after  two states
 */
export function requireNoScript(before, after) {
  const [was, is] = [before, after].map(({ docs }) => indexOf(docs.mission.root));
  for (const { id, table } of is.all) {
    const old = was.groups.get(id)?.table;
    if (old === table) continue;
    const [had, has] = [old ? strangeOf(old) : [], strangeOf(table)], fresh = lacking(has, had);
    const isGone = lacking(had.filter(({ isScript }) => isScript), has);
    if (isGone || fresh) no(isGone || fresh.isScript ? 'script' : 'unknown', groupById(after, id).name);
  }
  requireSameTriggers(before, after);
  const files = ({ files: all }) => all.filter(({ name }) => name !== NOTES_FILE), [old, now] = [before, after].map(files);
  if (old.length !== now.length || old.some((file) => !now.includes(file))) no('file');
  for (const key of ['initScript', 'initScriptFile']) {
    if (get(before.docs.mission.root, key) !== get(after.docs.mission.root, key)) no('ofMission');
  }
}

const no = (why, name = '') => { throw new Refusal('NOT_FOR_ASSISTANT', { why, name }); };

/** A new trigger says what one of our sentences says; one that goes away was one of ours. Those that load a script are the user's. */
function requireSameTriggers(before, after) {
  const rulesIn = (state) => get(state.docs.mission.root, 'trigrules'), textsOf = (state) => state.docs.dictionary?.root;
  // a file may have its briefing and a script read the same text: to write the one again would change the other
  if (rulesIn(before) === rulesIn(after) && textsOf(before) === textsOf(after)) return;
  const others = [before, after].map((state) => {
    const ours = sentencesOf(state, loadTables()).filter(({ recipe }) => recipe !== SCRIPTS).flatMap(({ places }) => places);
    return list(rulesIn(state)).filter((_, i) => !ours.includes(i + 1)).map((rule) => read(state, rule)).sort();
  });
  if (others[0].join('\n') !== others[1].join('\n')) no('ofMission');
}

/** A rule with its texts in full: their keys may change. */
const read = (state, rule) => JSON.stringify(toJS(rule), (_, value) => (typeof value === 'string' ? translated(state, value) : value));
