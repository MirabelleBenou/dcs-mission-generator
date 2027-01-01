/** When the two forces of a close support begin to fight, when somebody chose it: read in the written file, with the flights it has. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { createRandom } from '../../../src/engine/random.js';
import { trainingFrom } from '../../../src/engine/training.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { storyOf } from '../../../src/export/story.js';
import { apply, blank, contents, inSlot, named, orderWith, tables } from './mission_kit.js';
import { terrain } from './theatre.js';

const HINDS = { type: 'Mi-24P', count: 2 }, PHANTOMS = { type: 'F-4E-45MC', count: 2 };
const supportOf = (fight, { flight = HINDS, ...changes } = {}) => orderWith({ genre: 'support', ...(fight && { fight }), ...changes,
  players: { flights: [flight] } });
const before = (minutes) => ({ starts: 'before', minutes }), AT_ONCE = { starts: 'atOnce' };
const fightsIn = (state) => runOperation({ state, terrain, tables }, 'list_triggers', {}).sentences
  .filter(({ recipe }) => recipe === 'fightWaits');
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const codes = ({ refused }) => refused.map(({ code }) => code);

async function written(order, from = blank()) {
  const result = draw(order, { terrain, state: from, tables, tries: {} });
  assert.ok(result.summary, JSON.stringify(result.refused));
  return { ...result, state: await openMiz(await saveMiz(apply(from, result.operations, terrain))) };
}

/** When a flight comes within the distance of the sentence, by the hours of its points in the file; and when it is over the objective. */
function hoursOf(state) {
  const [{ values: { groupId, distanceM } }] = fightsIn(state), watched = groups(state).find(({ id }) => id === groupId);
  const [{ route }] = inSlot(state, 'flight1'), overS = route.find(({ name }) => name === 'OBJ').etaS;
  for (let i = 1; i < route.length; i++) {
    const [a, b] = [route[i - 1], route[i]];
    for (let k = 0; k < 400; k++) {
      const at = { x: a.x + (b.x - a.x) * k / 400, y: a.y + (b.y - a.y) * k / 400 };
      // the clock of the first leg counts the start of the engines too: nobody is further than its end before that
      if (metres(at, watched) < distanceM) return { overS, wakesS: i === 1 ? null : a.etaS + (b.etaS - a.etaS) * k / 400 };
    }
  }
  return { overS, wakesS: null };
}

test('the first shots come as long before the flight as was asked, for tanks and for lighter vehicles alike', async () => {
  let read = 0;
  for (const kind of ['armour', 'mechanised']) for (const minutes of [1, 3, 6]) for (const seed of ['A', 'B']) {
    const { state, summary, refused } = await written(supportOf(before(minutes), { seed, objective: { kind } }));
    const { overS, wakesS } = hoursOf(state), { drivesS } = summary.contact.waits;
    if (codes({ refused }).includes('FIGHT_NOT_SO_SOON') || wakesS === null) continue;
    const earlyS = overS - (wakesS + drivesS);
    assert.ok(Math.abs(earlyS - minutes * 60) < 40, `${kind} ${minutes} min: ${Math.round(earlyS)} s`);
    read++;
  }
  assert.ok(read >= 8, `${read} of 12 fights could be read`);
});

test('what is further than sensible is brought back, and the page says the minutes that the flights really have', async () => {
  const { state, refused, summary } = await written(supportOf(before(10), { flight: PHANTOMS, objective: { kind: 'armour' }, seed: 'A' }));
  const { params } = refused.find(({ code }) => code === 'FIGHT_NOT_SO_SOON');
  assert.deepEqual([params.asked, params.rangeM], [10, summary.contact.waits.distanceM]);
  assert.ok(params.minutes >= 1 && params.minutes < 10, `${params.minutes}`);
  const { overS, wakesS } = hoursOf(state);
  assert.ok(wakesS === null || Math.abs((overS - wakesS) / 60 - params.minutes) < 1, `${(overS - wakesS) / 60} ${params.minutes}`);
});

test('from the start, nothing holds the two forces, the flights are those of a fight that waits, and it is said that they may be late',
  async () => {
    for (const kind of ['armour', 'mechanised']) {
      const [waiting, atOnce] = [await written(supportOf(null, { objective: { kind } })),
        await written(supportOf(AT_ONCE, { objective: { kind } }))];
      assert.deepEqual([fightsIn(waiting.state).length, fightsIn(atOnce.state).length], [1, 0]);
      const bare = ({ state }) => contents(state).map(({ meta, ...group }) => group);
      assert.deepEqual(bare(atOnce), bare(waiting));
      assert.ok(codes(atOnce).includes('FRIENDS_GONE') && !codes(waiting).includes('FRIENDS_GONE'));
      const story = storyOf(atOnce.state, groups(atOnce.state), 'blue');
      assert.deepEqual([story.atOnce, story.atS, story.waits], [true, atOnce.summary.contact.atS, undefined]);
    }
  });

test('the briefing says the choice, and a sentence written by hand since takes its place', async () => {
  const told = (state) => JSON.stringify(writeBriefing(state, { tables, terrain, lang: 'fr', intel: 'known' })).replaceAll('\u00a0', ' ');
  const { state } = await written(supportOf(AT_ONCE));
  assert.match(told(state), /Le combat commence dès le début de la mission, sans attendre les vols/);
  const sooner = (await written(supportOf(before(3), { objective: { kind: 'armour' } }))).state;
  assert.match(told(sooner), /Les premiers tirs viennent environ 3 min avant que ce vol soit sur place/);
  const [enemy, ours] = ['OBJ-01', 'FRD-01'].map((name) => named(state, name).id);
  const waits = apply(state, [{ op: 'add_trigger', input: { recipe: 'fightWaits', values: { groupId: enemy, otherId: ours,
    distanceM: 8000, side: 'blue' } } }], terrain);
  assert.match(told(waits), /Le combat attend l’arrivée d’un vol/);
  assert.doesNotMatch(told(waits), /sans attendre les vols/);
});

test('an order that says nothing of it, or that says the usual, is the same mission', () => {
  const [none, usual] = [undefined, { starts: 'onArrival' }].map((fight) => (
    draw(supportOf(fight), { terrain, state: blank(), tables, tries: {} })));
  const bare = ({ operations }) => operations.filter(({ op }) => op !== 'set_generator');
  assert.deepEqual(bare(usual), bare(none));
  assert.deepEqual(usual.summary, none.summary);
});

test('two forces of a draw that fought from the start are made to wait by the next one, when they are held', () => {
  const on = { terrain, tables, tries: {} }, first = draw(supportOf(AT_ONCE), { ...on, state: blank() });
  const there = apply(blank(), first.operations, terrain), ids = ['OBJ-01', 'FRD-01'].map((name) => named(there, name).id);
  const held = apply(there, ids.map((groupId) => ({ op: 'set_group', input: { groupId, locked: true } })), terrain);
  const again = (fight) => fightsIn(apply(held, draw(supportOf(fight), { ...on, state: held }).operations, terrain));
  assert.equal(again(null).length, 1);
  assert.equal(again(AT_ONCE).length, 0);
});

test('a training begins its fight as the real mission does', () => {
  const real = apply(blank(), draw(supportOf(AT_ONCE), { terrain, state: blank(), tables, tries: {} }).operations, terrain);
  const train = (state) => trainingFrom(state, { terrain, tables, random: createRandom('chance') }).state;
  assert.equal(fightsIn(train(real)).length, 0);
  assert.equal(fightsIn(train(train(real))).length, 0);
});

test('minutes that make no sense are named, and three are meant when none are said', () => {
  const ask = (fight) => draw(supportOf(fight), { terrain, state: blank(), tables, tries: {} });
  const wrong = (fight) => ask(fight).refused.map(({ code, params }) => `${code} ${params.field}`);
  assert.deepEqual(wrong({ starts: 'later' }), ['BAD_ORDER fight.starts']);
  assert.deepEqual([wrong(before(0)), wrong(before(11))], [['BAD_ORDER fight.minutes'], ['BAD_ORDER fight.minutes']]);
  assert.deepEqual(ask({ starts: 'before' }).summary, ask(before(3)).summary);
});
