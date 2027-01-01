/** What we write, in a real Lua 5.1: each text loads, calls nothing that the catalogue has not got, and does what the sentence says. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get } from '../../../src/core/lua.js';
import { checkLua } from '../../../src/core/triggers/lua-check.js';
import { textsOf } from '../core/helpers.js';
import { CONVOY, EXAMPLES, TARGET, inRealLua, playing, storeWithTriggers } from './helpers.js';

const noLua = inRealLua([]) === null && 'there is no Lua 5.1 here (pip install lupa)';
const HELICOPTER = 'blue HELICOPTER',
  PLANE = 'blue AIRPLANE';
const MARK = `MG_1`;

/** Plays one sentence in each world, and gives what happened, the second first. */
async function play(recipe, values, ...worlds) {
  const { store, does } = await storeWithTriggers([]);
  does('add_trigger', { recipe, values: { ...EXAMPLES[recipe], ...values } });
  return inRealLua(worlds.map((world) => playing(store.state, world)));
}

const STORIES = [
  [
    'groupDestroyed',
    {},
    { events: [{ at: 5, dead: ['group 4'] }] },
    [
      [5, 'a_out_text_delay_s', 'blue', 'Well done.', 15, false, 0],
      [5, 'a_inc_flag', 'MG_POINTS', 100],
    ],
  ],
  ['playerNear', {}, { events: [{ at: 5, inside: [HELICOPTER] }] }, [[5, 'a_activate_group', CONVOY]]],
  ['playerNear', {}, { events: [{ at: 5, inside: [PLANE] }] }, [[5, 'a_activate_group', CONVOY]]],
  ['playerNear', {}, { events: [{ at: 5, inside: ['blue GROUND', 'red HELICOPTER'] }] }, []],
  [
    'playerNear',
    { flightId: 11 },
    {
      events: [
        { at: 3, inside: [HELICOPTER] },
        { at: 6, inside: ['group 11'] },
      ],
    },
    [[6, 'a_activate_group', CONVOY]],
  ],
  [
    'ambush',
    {},
    { events: [{ at: 0, inside: [PLANE] }] },
    [
      [2, 'a_group_off', TARGET],
      [3, 'a_group_on', TARGET],
    ],
  ],
  [
    'reinforceAtTime',
    { afterS: 60 },
    { until: 90 },
    [
      [61, 'a_activate_group', CONVOY],
      [61, 'a_out_text_delay_s', 'blue', 'Here they come.', 15, false, 0],
    ],
  ],
  [
    'reinforceMaybe',
    { afterS: 60, chancePercent: 30 },
    { until: 90, drawn: 30 },
    [
      [0, 'a_set_flag_random', MARK, 1, 100],
      [61, 'a_activate_group', CONVOY],
    ],
  ],
  ['reinforceMaybe', { afterS: 60, chancePercent: 30 }, { until: 90, drawn: 31 }, [[0, 'a_set_flag_random', MARK, 1, 100]]],
  [
    'reactToLosses',
    { delayS: 30 },
    { until: 60, events: [{ at: 5, dead: ['half 4'] }] },
    [
      [5, 'a_set_flag', MARK],
      [35, 'a_activate_group', CONVOY],
    ],
  ],
  [
    'convoyLeaves',
    { afterS: 60 },
    { until: 90 },
    [
      [2, 'a_group_stop', CONVOY],
      [61, 'a_group_resume', CONVOY],
    ],
  ],
  [
    'convoyLeaves',
    { afterS: 60 },
    { until: 90, events: [{ at: 20, inside: [HELICOPTER] }] },
    [
      [2, 'a_group_stop', CONVOY],
      [20, 'a_group_resume', CONVOY],
    ],
  ],
  [
    'fightWaits',
    {},
    { until: 90, events: [{ at: 20, inside: [HELICOPTER] }] },
    [
      [2, 'a_group_off', TARGET],
      [2, 'a_group_off', CONVOY],
      [20, 'a_group_on', TARGET],
      [20, 'a_group_on', CONVOY],
    ],
  ],
  [
    'fightWaits',
    { flights: [11, 14] },
    { until: 90, events: [{ at: 20, inside: [HELICOPTER] }, { at: 30, inside: ['group 14'] }] },
    [
      [2, 'a_group_off', TARGET],
      [2, 'a_group_off', CONVOY],
      [30, 'a_group_on', TARGET],
      [30, 'a_group_on', CONVOY],
    ],
  ],
  ['flightLanded', {}, { events: [{ at: 6, landed: ['112'] }] }, [[6, 'a_out_text_delay_s', 'blue', 'Aboard.', 15, false, 0]]],
  ['messageAtStart', {}, {}, [[2, 'a_out_text_delay_s', 'blue', 'Good hunting.', 20, false, 0]]],
  [
    'endMission',
    { afterS: 20 },
    { until: 30, events: [{ at: 5, dead: ['group 4'] }] },
    [
      [21, 'a_out_text_delay_s', 'blue', 'Over.', 15, false, 0],
      [21, 'a_end_mission', 'blue', 'Over.', 60],
    ],
  ],
];

test('each sentence does what it says, once', { skip: noLua }, async () => {
  for (const [recipe, values, world, expected] of STORIES) assert.deepEqual(await play(recipe, values, world), [expected], recipe);
});

test('a radio command can be used again; the one that switches a threat off works once', { skip: noLua }, async () => {
  const chosen = { until: 20, events: [5, 12].map((at) => ({ at, flags: { [MARK]: 1 } })) };
  const [smoke] = await play('radioCommand', { colour: 'orange' }, chosen);
  const done = smoke.filter(([, name]) => name === 'a_explosion_marker');
  assert.deepEqual(
    done.map(([at, , , altitude, colour, name]) => [at, altitude, colour, name]),
    [
      [5, 1, '3', MARK],
      [12, 1, '3', MARK],
    ],
  );
  const [cut] = await play('threatSwitchedOff', {}, chosen);
  assert.deepEqual(
    cut.map(([at, name]) => [at, name]),
    [
      [2, 'a_add_radio_item_for_coalition'],
      [5, 'a_group_off'],
    ],
  );
});

const HOSTILE = [
  '"]]',
  ']]--[[ "',
  'a\nb\r\nc',
  '\\',
  '\\"',
  '\\n%d%s',
  '") ; os.exit() --',
  '\0\u0001\u007f',
  'é ж 日本 🚁',
  'getValueDictByKey("x")',
  '-- end of ["text"]',
  '},\n}',
];

test('a hostile text never gets out of its string', { skip: noLua }, async () => {
  for (const text of HOSTILE) {
    const { store, does } = await storeWithTriggers([]);
    does('add_trigger', { recipe: 'messageAtStart', name: text, values: { text, side: 'blue' } });
    does('add_trigger', { recipe: 'threatSwitchedOff', name: text, values: { menuText: text, groupId: TARGET } });
    const [log] = inRealLua([playing(store.state, {})]);
    assert.deepEqual(
      log.map(([, name, , shown]) => [name, shown]),
      [
        ['a_out_text_delay_s', text],
        ['a_add_radio_item_for_coalition', text],
      ],
      JSON.stringify(text),
    );
    const trig = JSON.stringify(Object.values(get(store.state.docs.mission.root, 'trig', 'actions').values));
    assert.ok(text.length < 3 || !trig.includes(JSON.stringify(text).slice(1, -1)), 'the text stays in the dictionary');
  }
});

test('scripts load in the order of the list, libraries first', { skip: noLua }, async () => {
  const { store, does } = await storeWithTriggers([]);
  for (const [name, loadAt] of [['mine.lua', 'afterLibraries'], ['b.lua'], ['a.lua']])
    does('add_file', { name, text: 'x = 1', ...(loadAt && { loadAt }) });
  const files = () => inRealLua([playing(store.state, {})])[0].map(([at, , file]) => [at, file]);
  assert.deepEqual(files(), [
    [0, 'b.lua'],
    [0, 'a.lua'],
    [2, 'mine.lua'],
  ]);
  does('reorder_files', { names: ['a.lua', 'mine.lua', 'b.lua'] });
  assert.deepEqual(files(), [
    [0, 'a.lua'],
    [0, 'b.lua'],
    [2, 'mine.lua'],
  ]);
});

/** Programs that are read the same way by any Lua, then with a word taken away, twice said or changed for another. */
const PROGRAMS = [
  'local a, b = 1, "x" .. 2 ^ -3; function a.b:c(d, ...) return self, arg, ... end',
  "for i = 1, 10, 2 do if i % 2 == 0 then break elseif not i then goto = 1 else print 'x' end end",
  'for k, v in pairs { 1, [2] = 3, x = 4; 5 } do t[k].v = function() return v end end',
  'repeat local x <= 1 until x ~= nil',
  'repeat local x = f(a)(b)[1]:c "d" until x ~= nil',
  'while (a or b) and #c > 0x1F do do local z end end return a, (b)',
  'a = [[ long\n]] b = [==[ ]] ]==] --[[ gone ]] c = "\\65\\\n\\"" -- end',
  'a.b, c[1] = f()\n(g or h)(1)',
];
const WORDS = /\[=*\[|\]=*\]|[A-Za-z_]\w*|\d+|\.+|[^\s]/g;

test('our reader takes the scripts that Lua takes, and no other', { skip: noLua }, () => {
  const scripts = PROGRAMS.flatMap((program) => {
    const words = [...program.matchAll(WORDS)].map(({ index, 0: word }) => ({ index, end: index + word.length, word }));
    const swap = ({ index, end }, word) => program.slice(0, index) + word + program.slice(end);
    return [
      program,
      ...words.flatMap((at, i) => [swap(at, ''), swap(at, `${at.word} ${at.word}`), swap(at, words[(i + 5) % words.length].word)]),
    ];
  });
  const verdicts = inRealLua(scripts.map((script) => ({ script })));
  assert.ok(verdicts.includes(true) && verdicts.includes(false));
  scripts.forEach((script, i) => assert.equal(checkLua(script).ok, verdicts[i], script));
});

test('nothing of the mission is lost on the way: the dictionary holds the texts, `trig` their keys', async () => {
  const { store, does } = await storeWithTriggers([]);
  does('add_trigger', { recipe: 'messageAtStart', values: EXAMPLES.messageAtStart });
  assert.match(textsOf(store.state).dictionary, /\["DictKey_ActionText_10"\] = "Good hunting\."/);
  assert.match(textsOf(store.state).mission, /getValueDictByKey\(\\"DictKey_ActionText_10\\"\)/);
});
