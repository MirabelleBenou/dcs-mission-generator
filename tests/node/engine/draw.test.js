import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { OBJECTIVE_KINDS } from '../../../src/engine/kinds.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { REASONS, REFUSALS } from '../../../src/engine/why.js';
import { flatland } from './flatland.js';
import { judge } from './judge.js';
import { apply, blank, orderWith, play, tables } from './mission_kit.js';

const EVERYTHING = { fighters: true, patrols: true, friendly: true };
const byRole = (state, role) => groups(state).filter((g) => g.meta && g.meta.role === role);

test('each of the thirteen objectives makes a mission that keeps the rules, for both sides and both periods', () => {
  for (const kind of OBJECTIVE_KINDS) {
    for (const side of ['blue', 'red']) {
      for (const period of ['coldWar', 'modern']) {
        const players = { flights: [{ type: 'F-4E-45MC', count: 4 }] };
        const order = orderWith({ side, period, objective: { kind }, extras: EVERYTHING, players });
        const { result, before, after } = play(order, flatland);
        assert.equal(result.summary.kind, kind);
        assert.deepEqual(judge({ before, after }, order, result, { terrain: flatland, tables }), [], `${kind} ${side} ${period}`);
      }
    }
  }
});

test('same order, same seed, same mission: same batch, to the byte', () => {
  const order = orderWith({ extras: { patrols: true } });
  const once = () => JSON.stringify(draw(order, { terrain: flatland, state: blank(), tables }));
  assert.equal(once(), once());
  assert.notEqual(once(), JSON.stringify(draw({ ...order, seed: 'S2' }, { terrain: flatland, state: blank(), tables })));
});

test('every reason and every refusal is one the screen knows, with its values', () => {
  for (let i = 0; i < 40; i++) {
    const order = orderWith({ seed: `R${i}`, difficulty: LEVELS[i % 3], extras: EVERYTHING });
    const { after, result } = play(order, flatland);
    result.refused.forEach((r) => assert.ok(REFUSALS.includes(r.code), r.code));
    groups(after).flatMap((g) => g.meta.why || []).forEach(({ code, params }) => {
      assert.deepEqual(Object.keys(params), REASONS[code], code);
      Object.values(params).forEach((v) => assert.ok(v !== undefined && v !== null && !Number.isNaN(v), code));
    });
  }
});
