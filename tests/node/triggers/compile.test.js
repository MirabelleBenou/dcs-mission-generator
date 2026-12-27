import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromJS } from '../../../src/core/lua.js';
import { compileRule, numberText, quoted } from '../../../src/core/triggers/compile.js';
import { tables } from '../core/helpers.js';

const catalog = tables.triggerCatalog;
const rule = (fields) => fromJS({ predicate: 'triggerOnce', eventlist: '', rules: [], actions: [], ...fields });
const compiled = (fields, index = 7) => Object.fromEntries(compileRule(catalog, rule(fields), index).map(([p, v]) => [p.join(' '), v]));
const conditionOf = (...rules) => compiled({ rules })['conditions 7'];
const actionOf = (action) => compiled({ predicate: 'triggerFront', actions: [action] })['actions 7'];
const A = { predicate: 'c_time_after', seconds: 1 },
  B = { predicate: 'c_flag_is_true', flag: 'x' },
  OR = { predicate: 'or' };

test('a number is written as Lua 5.1 writes it', () => {
  const texts = {
    12: 12,
    0.1: 0.1,
    27.777777777778: 100 / 3.6,
    0.3: 0.1 + 0.2,
    '1e+15': 1e15,
    12345678901234: 12345678901234,
    '1e-05': 1e-5,
    '-2.5': -2.5,
  };
  for (const [text, value] of Object.entries(texts)) assert.equal(numberText(value), text);
  assert.throws(() => numberText(NaN), TypeError);
});

test('a text stays between its quotes, whatever it holds', () => {
  assert.equal(quoted('a "b" \\ ]]\n\r\0'), '"a \\"b\\" \\\\ ]]\\\n\\r\\000"');
});

test('conditions are joined by « and », and « or » counts only between two of them', () => {
  assert.equal(conditionOf(), 'return(true)');
  assert.equal(conditionOf(OR), 'return(true)');
  assert.equal(conditionOf(A, B), 'return(c_time_after(1) and c_flag_is_true("x") )');
  assert.equal(conditionOf(OR, A, OR, OR, B, A), 'return(c_time_after(1) or c_flag_is_true("x") and c_time_after(1) )');
});

test('texts, files, tasks and frequencies are written as DCS asks for them', () => {
  const message = { predicate: 'a_out_text_delay', text: 'DictKey_ActionText_1', KeyDict_text: 'DictKey_ActionText_2', seconds: 5 };
  assert.equal(actionOf(message), 'a_out_text_delay(getValueDictByKey("DictKey_ActionText_2"), 5, false, 0);');
  assert.equal(
    actionOf({ predicate: 'a_do_script_file', file: 'ResKey_Action_3' }),
    'a_do_script_file(getValueResourceByKey("ResKey_Action_3"));',
  );
  assert.equal(actionOf({ predicate: 'a_set_ai_task', set_ai_task: [4, 2] }), 'a_set_ai_task(4, 2);');
  assert.match(actionOf({ predicate: 'a_radio_transmission', frequency: 127.5, zone: 1, file: 'k' }), /, false, false, 127500, 100, /);
  assert.equal(actionOf({ predicate: 'a_do_script', text: 'print("a")\nx = 1' }), 'a_do_script("print(\\"a\\")\\\nx = 1");');
});

test('each kind of trigger has its own way to run', () => {
  const actions = [{ predicate: 'a_set_flag', flag: '1' }],
    plain = 'if mission.trig.conditions[7]() then mission.trig.actions[7]() end';
  assert.deepEqual(compiled({ actions }), {
    'conditions 7': 'return(true)',
    'actions 7': 'a_set_flag("1"); mission.trig.func[7]=nil;',
    'func 7': plain,
    'flag 7': true,
  });
  assert.equal(compiled({ actions, eventlist: 'dead' })['actions 7'], 'a_set_flag("1"); mission.trig.events["dead"][7]=nil;');
  assert.equal(compiled({ actions, eventlist: 'dead' })['events dead 7'], plain);
  assert.equal(compiled({ actions, predicate: 'triggerStart' })['funcStartup 7'], plain);
  assert.equal(compiled({ actions, predicate: 'triggerContinious' })['actions 7'], 'a_set_flag("1");');
  assert.equal(
    compiled({ actions, predicate: 'triggerFront' })['func 7'],
    'if mission.trig.conditions[7]() then if not mission.trig.flag[7] then mission.trig.actions[7](); mission.trig.flag[7] = true;end;' +
      ' else mission.trig.flag[7] = false; end;',
  );
});

test('a predicate that is not in the catalogue is not guessed', () => {
  assert.equal(compileRule(catalog, rule({ rules: [{ predicate: 'c_cockpit_highlight_visible' }] }), 1), null);
  assert.equal(compileRule(catalog, rule({ actions: [{ predicate: 'constructor' }] }), 1), null);
});

test('the catalogue has a sentence in both languages for all it knows, about the same values', () => {
  const blanks = (text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();
  for (const [name, { args, fr, en }] of Object.entries(catalog.predicates)) {
    assert.deepEqual(blanks(fr), blanks(en), name);
    assert.ok(
      blanks(fr).every((blank) => args.some(({ field }) => field === blank)),
      name,
    );
  }
});
