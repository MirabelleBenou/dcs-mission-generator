/** « A fight waits for the players », written by hand: what it does in a real Lua, and what is said when it will not do what one thinks. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { zones } from '../../../src/core/views.js';
import { inLanguage } from '../../../src/ui/i18n.js';
import { refusalText } from '../../../src/ui/refusals.js';
import { smallStore } from '../core/helpers.js';
import { EXAMPLES, HIP, VIPER, inRealLua, playing, storeWithTriggers } from './helpers.js';

const noLua = inRealLua([]) === null && 'there is no Lua 5.1 here (pip install lupa)';
const texts = (code) => JSON.parse(readFileSync(`src/i18n/${code}.json`, 'utf8'));
const OTHERS = { flights: [VIPER], others: [HIP], othersAfterS: 60, othersM: 15000 };
const [BLUE, RED] = [{ side: 'blue', country: 'CJTF Blue' }, { side: 'red', country: 'CJTF Red' }];

test('those who count later wake nobody before their hour, even when they came long before it; the first ones wake them at once',
  { skip: noLua }, async () => {
    const { store, does } = await storeWithTriggers([]);
    does('add_trigger', { recipe: 'fightWaits', values: { ...EXAMPLES.fightWaits, ...OTHERS } });
    const wokenAt = (...events) => inRealLua([playing(store.state, { until: 120, events })])[0]
      .filter(([, done]) => done === 'a_group_on').map(([at]) => at);
    const [first, later] = [`group ${VIPER}`, `group ${HIP}`];
    assert.deepEqual(wokenAt(), []);
    assert.deepEqual(wokenAt({ at: 20, inside: [later] }, { at: 30, inside: [] }), [61, 61], 'it came and went');
    assert.deepEqual(wokenAt({ at: 90, inside: [later] }), [90, 90]);
    assert.deepEqual(wokenAt({ at: 20, inside: [later] }, { at: 30, inside: [first] }), [30, 30]);
  });

test('those who count later have a wider zone of their own, which goes away with them', async () => {
  const { store, does, add } = await facing(6000), before = zones(store.state).length;
  const sentenceId = add(OTHERS);
  const radii = () => zones(store.state).slice(before).map(({ radiusM }) => radiusM);
  assert.deepEqual(radii(), [9000, 15000]);
  assert.deepEqual(does('list_triggers', {}).sentences[0].problems.map(({ code }) => code), ['WATCHED_IS_FOE']);
  does('set_trigger', { sentenceId, values: { others: null } });
  assert.deepEqual([radii(), Object.keys(does('list_triggers', {}).sentences[0].values)],
    [[9000], ['groupId', 'otherId', 'flights', 'distanceM', 'side']]);
});

/** Two forces of four vehicles that face each other, so many metres apart, and the sentence that holds them. */
async function facing(apartM, how = {}) {
  const { store, does } = await smallStore();
  const force = (side, x, rest) => does('add_group', { ...side, name: `${side.side} force`, pos: { x, y: 60000 },
    units: Array.from({ length: 4 }, () => ({ type: 'T-55' })), ...rest }).groupId;
  const [groupId, otherId] = [force(BLUE, 60000), force(RED, 60000 + apartM, how)];
  const add = (more = {}) => does('add_trigger', { recipe: 'fightWaits', values: { groupId, otherId, side: 'blue', ...more } }).sentenceId;
  const codes = () => does('list_triggers', {}).sentences.map(({ problems }) => problems.map(({ code }) => code));
  return { store, does, add, codes, groupId, otherId };
}

test('two forces that are too near, or too far for ever, are said; a route that brings them together says nothing more', async () => {
  const codesAt = async (...how) => {
    const { add, codes } = await facing(...how);
    add();
    return codes()[0];
  };
  assert.deepEqual(await codesAt(6000), []);
  assert.deepEqual(await codesAt(300), ['FORCES_TOO_NEAR']);
  assert.deepEqual(await codesAt(20000), ['FORCES_TOO_FAR']);
  assert.deepEqual(await codesAt(20000, { route: [{ pos: { x: 63000, y: 60000 }, speedKmh: 20 }] }), []);
});

test('a force or a flight that changes sides, a force that comes later and a second sentence on the same two are said', async () => {
  const { does, add, codes, otherId } = await facing(6000);
  add({ flights: [VIPER] });
  assert.deepEqual(codes(), [[]]);
  const second = add({ distanceM: 4000 });
  assert.deepEqual(codes(), [['FIGHT_TWICE'], ['FIGHT_TWICE']]);
  does('delete_trigger', { sentenceId: second });
  does('change_side', { groupId: VIPER, country: 'CJTF Red' });
  assert.deepEqual(codes(), [['WATCHED_IS_FOE']]);
  does('change_side', { groupId: VIPER, country: 'CJTF Blue' });
  does('change_side', { groupId: otherId, country: 'CJTF Blue' });
  assert.deepEqual(codes(), [['FORCES_OF_ONE_SIDE']]);
  does('change_side', { groupId: otherId, country: 'CJTF Red' });
  does('set_group', { groupId: otherId, lateActivation: true });
  assert.deepEqual(codes(), [['FORCE_LATER']]);
});

test('two groups of one side are refused, and the refusal says why', async () => {
  const { store, does, groupId } = await facing(6000);
  const twin = does('add_group', { ...BLUE, pos: { x: 58000, y: 60000 }, units: [{ type: 'M-60' }, { type: 'M-60' }] }).groupId;
  const { ok, error } = store.run('add_trigger', { recipe: 'fightWaits', values: { groupId, otherId: twin, side: 'blue' } });
  assert.deepEqual([ok, error.code, error.params.why], [false, 'BAD_VALUE', 'sameSide']);
  const said = ['fr', 'en'].map((code) => inLanguage(code, texts(code), () => refusalText(error)));
  assert.match(said[0], /même camp/);
  assert.match(said[1], /same side/);
});
