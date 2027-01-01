/** What the tests of the triggers share: the small mission with triggers of its own, and a real Lua to run what we write. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileRule } from '../../../src/core/triggers/compile.js';
import { fromJS, get, list, relist, setIn } from '../../../src/core/lua.js';
import { withRoot } from '../../../src/core/state.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { indexOf } from '../../../src/core/walk.js';
import { smallStore, tables, textsOf } from '../core/helpers.js';

const REAL_LUA = fileURLToPath(new URL('./real_lua.py', import.meta.url));

/** The groups of the small mission that the tests name. */
export const CONVOY = 3,
  TARGET = 4,
  RESERVE = 5, // waits already
  DEPOT = 6, // a static
  HAWK = 7,
  VIPER = 11, // two planes, blue
  HIP = 14; // one player, red

const OPENED = 'opened';

/** One value for each blank that has no usual one, for the small mission. */
export const EXAMPLES = {
  groupDestroyed: { target: { kind: 'group', id: TARGET }, text: 'Well done.' },
  playerNear: { around: { kind: 'group', id: TARGET }, spawnId: CONVOY },
  ambush: { groupId: TARGET },
  reinforceAtTime: { spawnId: CONVOY, text: 'Here they come.' },
  reinforceMaybe: { spawnId: CONVOY },
  reactToLosses: { groupId: TARGET, spawnId: CONVOY },
  convoyLeaves: { groupId: CONVOY },
  fightWaits: { groupId: HAWK, otherId: TARGET, side: 'blue' },
  flightLanded: { flightId: VIPER, around: { kind: 'group', id: HAWK }, text: 'Aboard.' },
  radioCommand: { menuText: 'Smoke', at: { kind: 'group', id: TARGET } },
  threatSwitchedOff: { menuText: 'Cut it', groupId: TARGET },
  messageAtStart: { text: 'Good hunting.', side: 'blue' },
  endMission: { target: { kind: 'group', id: TARGET }, text: 'Over.' },
  troopsCarried: { flightId: 17, troops: [15, 16], to: { x: 30000, y: 20000 }, text: 'All down.' },
  troopsTogether: { enough: 3, groups: 4, text: 'All of them.', side: 'blue' },
  loadDelivered: { loadId: 18, to: { x: 30000, y: 20000 }, text: 'Delivered.' },
  troopsArrived: { troops: [15, 16], to: { x: 30000, y: 20000 }, text: 'In place.' },
};

const BLUE = { side: 'blue', country: 'CJTF Blue' };
/** What the last two speak of, that the small mission has not: two squads, 15 and 16, two helicopters, 17, and a crate, 18. */
export const CARRIED = [
  ['add_group', { ...BLUE, name: 'MEN-1', pos: { x: 20000, y: 10000 }, units: [{ type: 'Soldier M4', count: 8 }], spacingM: 8 }],
  ['add_group', { ...BLUE, name: 'MEN-2', pos: { x: 20080, y: 10000 }, units: [{ type: 'Soldier M4', count: 8 }], spacingM: 8 }],
  ['add_flight', { ...BLUE, name: 'LIFT', type: 'UH-1H', count: 2, player: false, start: 'groundCold', pos: { x: 21000, y: 10000 } }],
  ['add_static', { ...BLUE, name: 'CRATE', type: 'ammo_cargo', pos: { x: 20000, y: 10300 } }],
  ['set_payload', { groupId: 17, pylons: {}, fuelShare: 0.8 }], // light enough for eight men
];

/** The kit, with the men, the helicopters and the crate in its mission. */
export function withTroops(kit) {
  for (const [op, input] of CARRIED) kit.does(op, input);
  kit.store.replace(Object.freeze({ ...kit.store.state }), OPENED); // one more step: undoing goes back to here
  return kit;
}

/** A mission where a flight has other aircraft, and its orders as they were: as a file may have them, and no operation leaves them. */
export function withAircraft(state, groupId, type) {
  const { path, table } = indexOf(state.docs.mission.root).groups.get(groupId),
    units = get(table, 'units'),
    changed = setIn(table, ['units'], relist(units, list(units).map((unit) => setIn(unit, ['type'], type))));
  return withRoot(state, 'mission', setIn(state.docs.mission.root, path, changed));
}

/** Triggers as another author would have written them: once with an event, each time, and one that the catalogue does not know. */
export const FILE_RULES = [
  {
    rules: [{ predicate: 'c_group_dead', group: TARGET }],
    eventlist: 'dead',
    comment: 'On an event',
    predicate: 'triggerOnce',
    actions: [{ predicate: 'a_activate_group', group: RESERVE }],
  },
  {
    rules: [{ predicate: 'c_unit_in_zone', unit: 111, zone: 1 }, { predicate: 'or' }, { predicate: 'c_time_after', seconds: 600 }],
    eventlist: '',
    comment: 'Each time',
    predicate: 'triggerFront',
    actions: [{ predicate: 'a_do_script', text: 'local a = "mission.trig.func[2]=nil;"\nprint(a)' }],
  },
];

/** A mission with these triggers in the place of its own. */
export function withFileRules(state, rules) {
  const written = rules.map(fromJS),
    texts = written.flatMap((rule, i) => compileRule(tables.triggerCatalog, rule, i + 1) ?? []);
  const lists = { conditions: {}, actions: {}, func: {}, funcStartup: {}, events: {}, flag: {}, custom: {}, customStartup: {} };
  const trig = texts.reduce((table, [path, value]) => setIn(table, path, value), fromJS(lists)),
    root = setIn(setIn(state.docs.mission.root, ['trigrules'], written), ['trig'], trig);
  return withRoot(state, 'mission', root);
}

/** The small mission with the triggers above in the place of its own, saved and opened again, in a store. */
export async function storeWithTriggers(rules = FILE_RULES) {
  const kit = await smallStore();
  kit.store.replace(await openMiz(await saveMiz(withFileRules(kit.store.state, rules))), OPENED);
  return kit;
}

/** Undoes everything that was done since the mission was opened: its texts must be those of the start, to the byte. */
export function undoesToTheStart(store, before) {
  while (store.undoLabel !== OPENED) assert.ok(store.undo());
  assert.deepEqual(textsOf(store.state), before);
}

/** Saves the mission and opens it again, as the page does. */
export async function reopened(state) {
  return createStore(await openMiz(await saveMiz(state)), { tables });
}

/** What each job gives in a real Lua (see real_lua.py), or null where there is none. */
export function inRealLua(jobs) {
  const { stdout, stderr, status } = spawnSync('python3', ['-I', REAL_LUA], { input: JSON.stringify(jobs), encoding: 'utf8' });
  if (status === null) return null;
  if (status !== 0) throw new Error(stderr);
  const out = JSON.parse(stdout);
  return out.missing ? null : out;
}

/** The job that plays the triggers of a mission. */
export function playing(state, world) {
  const { mission, dictionary, mapResource } = textsOf(state);
  return { mission, dictionary, mapResource, predicates: Object.keys(tables.triggerCatalog.predicates), ...world };
}
