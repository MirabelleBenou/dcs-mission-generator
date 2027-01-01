/** The part of `tests/node/core/cases.js` that is about triggers: an input that works for each operation, one for each refusal. */
import { TRANSPORT_BEFORE, TRANSPORT_REFUSED, TRANSPORT_WORKS } from '../core/transport-cases.js';
import { CONVOY, DEPOT, EXAMPLES, TARGET } from './helpers.js';

const add = (recipe, values = {}) => ['add_trigger', { recipe, values: { ...EXAMPLES[recipe], ...values } }];
const file = (name, more) => ['add_file', { name, text: 'x = 1', ...more }];
const runway = ['add_target', { kind: 'runway', pos: { x: 500, y: 500 } }],
  onRunway = { target: { kind: 'target', id: 1 } },
  onEscort = { around: { kind: 'zone', id: 3 } }; // this zone follows the carrier

export const TRIGGER_WORKS = {
  add_trigger: { recipe: 'playerNear', name: 'Patrol', values: EXAMPLES.playerNear },
  set_trigger: { sentenceId: 1, name: 'Later', values: { afterS: 60, spawnId: TARGET, text: null } },
  delete_trigger: { sentenceId: 1 },
  add_file: { name: 'mine.lua', text: 'print("é")\n', loadAt: 'afterLibraries' },
  set_file: { name: 'a.lua', text: 'y = 2', loadAt: 'afterLibraries' },
  remove_file: { name: 'a.lua' },
  reorder_files: { names: ['b.lua', 'a.lua'] },
  ...TRANSPORT_WORKS,
};

const called = add('reinforceAtTime', { spawnId: CONVOY });
export const TRIGGER_BEFORE = {
  set_trigger: [called],
  delete_trigger: [called],
  set_file: [file('a.lua')],
  remove_file: [file('a.lua')],
  reorder_files: [file('a.lua'), file('b.lua')],
  ...TRANSPORT_BEFORE,
};

const values = (recipe, changes) => add(recipe, changes)[1],
  change = (changes) => ({ sentenceId: 1, values: changes });
export const TRIGGER_REFUSED = [
  ['add_trigger', 'UNKNOWN_RECIPE', { recipe: 'other', values: {} }],
  ['add_trigger', 'NOT_FOUND', values('ambush', { groupId: 999 })],
  ['add_trigger', 'NOT_FOR_CATEGORY', values('ambush', { groupId: DEPOT })],
  ['add_trigger', 'CANNOT_BE_SEEN', values('endMission', { ...onRunway, side: 'blue' }), [runway]],
  ['add_trigger', 'KEPT_AS_IS', values('playerNear', onEscort)],
  ['add_trigger', 'NOTHING_TO_DO', values('groupDestroyed', { text: '', points: 0 })],
  ['set_trigger', 'NOT_FOUND', { sentenceId: 999 }],
  ['set_trigger', 'NOT_OURS', { sentenceId: 1 }, [file('a.lua')]],
  ['set_trigger', 'NOT_FOR_CATEGORY', change({ groupId: DEPOT }), [add('ambush')]],
  ['set_trigger', 'CANNOT_BE_SEEN', change(onRunway), [runway, add('endMission')]],
  ['set_trigger', 'KEPT_AS_IS', change(onEscort), [add('playerNear')]],
  ['set_trigger', 'NOTHING_TO_DO', change({ text: null, points: 0 }), [add('groupDestroyed')]],
  ['delete_trigger', 'NOT_FOUND', { sentenceId: 999 }],
  ['delete_trigger', 'NOT_OURS', { sentenceId: 1 }, [file('a.lua')]],
  ['add_file', 'BAD_LUA', { name: 'a.lua', text: 'if' }],
  ['add_file', 'LUA_LIMIT', { name: 'a.lua', text: `x = ${'('.repeat(300)}` }],
  ['add_file', 'BAD_NAME', { name: '../a.lua', text: '' }],
  ['add_file', 'NAME_TAKEN', { name: 'Script.lua', text: '' }],
  ['set_file', 'NOT_FOUND', { name: 'script.lua' }],
  ['set_file', 'BAD_LUA', { name: 'a.lua', text: 'if' }, [file('a.lua')]],
  ['set_file', 'LUA_LIMIT', { name: 'a.lua', text: `x = ${'('.repeat(300)}` }, [file('a.lua')]],
  ['remove_file', 'NOT_FOUND', { name: 'script.lua' }],
  ['reorder_files', 'NOT_FOUND', { names: ['script.lua'] }],
  ['reorder_files', 'BAD_VALUE', { names: [] }, [file('a.lua')]],
  ...TRANSPORT_REFUSED,
];
