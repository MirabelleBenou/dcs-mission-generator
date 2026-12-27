/**
 * A user draws, looks, changes or locks a few groups, and draws again: over Syria, with what he did picked at random. Each draw is
 * followed by the same order, then by another seed. MG_DRAWS sets how many: 25 times that number (60 makes 1,500).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { airbaseSides, groups } from '../../../src/core/views.js';
import { OBJECTIVE_KINDS } from '../../../src/engine/kinds.js';
import { createRandom, pick } from '../../../src/engine/random.js';
import { LEVELS } from '../../../src/engine/templates.js';
import { apply, blank, contents, orderWith, play } from './mission_kit.js';
import { largeBases, syria } from './syria.js';

const DRAWS = 25 * Number(process.env.MG_DRAWS || 1);
const JETS = { coldWar: 'F-4E-45MC', modern: 'F-16C_50' };
/** All that the map may lack where the user put his flight. */
const MAY_BE_MISSING = ['NO_BRIDGE', 'NO_BUILDING', 'NO_AIRFIELD', 'NO_PLACE'];

/** An order, on a blank mission or on one where the user already placed his flight. */
function orderOf(random, i) {
  const period = pick(random, ['coldWar', 'modern']);
  const side = pick(random, ['blue', 'red']);
  const flights = Array.from({ length: 1 + Math.floor(random() * 4) }, () => (
    { type: random() < 0.6 ? 'Mi-24P' : JETS[period], count: 1 + Math.floor(random() * 4) }));
  const order = orderWith({
    period, side, difficulty: pick(random, LEVELS), seed: `T${i}`, sessionMin: pick(random, [60, 90, 120, 180]),
    objective: { kind: pick(random, ['any', ...OBJECTIVE_KINDS]) }, players: { flights },
    extras: { fighters: random() < 0.5, patrols: random() < 0.6, friendly: random() < 0.4 },
  });
  if (random() < 0.7) return { order, before: blank() };
  const country = side === 'blue' ? 'CJTF Blue' : 'CJTF Red';
  const flight = { side, country, type: 'Mi-24P', count: 2, player: true, start: 'parkingCold' };
  const before = apply(blank(), [{ op: 'add_flight', input: { ...flight, airbaseId: pick(random, largeBases).id } }], syria);
  return { order: { ...order, players: { flights: [{ groupId: groups(before)[0].id }] } }, before };
}

/** Locks, renames or turns one to three groups of the draw, as somebody would: { state, sites } */
function touched(random, state) {
  const sites = new Set();
  let next = state;
  for (let k = 1 + Math.floor(random() * 3); k > 0; k--) {
    const g = pick(random, groups(next).filter((one) => one.meta.source === 'generated'));
    const canTurn = g.category === 'vehicle' && !g.followsRoads && !g.meta.locked && g.meta.slot !== 'objective';
    next = apply(next, [pick(random, [
      { op: 'set_group', input: { groupId: g.id, locked: true } },
      { op: 'set_group', input: { groupId: g.id, locked: false, name: `Mine ${k}` } },
      ...(canTurn ? [{ op: 'rotate_objects', input: { refs: [{ kind: 'group', id: g.id }], byDeg: 3 } }] : []),
    ])], syria);
    sites.add(g.meta.site);
  }
  return { state: next, sites };
}

const everything = (state) => ({
  groups: contents(state), sides: airbaseSides(state), targets: state.meta.targets.map(({ id, zoneId, ...target }) => target),
});

test('drawn twice: the same order gives the same mission, what was touched stays with its site, and every rule holds', () => {
  const seen = { missions: 0, again: 0, keptGroups: 0, notDrawn: 0 };
  for (let i = 0; i < DRAWS; i++) {
    const random = createRandom('twice', i);
    const { order, before } = orderOf(random, i);
    const { result, after } = play(order, syria, before);
    if (!result.summary) {
      assert.ok(MAY_BE_MISSING.includes(result.refused[0].code), JSON.stringify([result.refused, order]));
      seen.notDrawn++;
      continue;
    }
    seen.missions++;
    assert.deepEqual(everything(play(order, syria, after).after), everything(after), JSON.stringify(order));

    const { state, sites } = touched(random, after);
    const kept = groups(state).filter((g) => sites.has(g.meta.site));
    for (const next of [order, { ...order, seed: `${order.seed}b` }]) {
      const again = play(next, syria, state);
      if (!again.result.summary) {
        assert.ok(MAY_BE_MISSING.includes(again.result.refused[0].code), JSON.stringify([again.result.refused, next]));
        continue;
      }
      seen.again++;
      const now = new Set(groups(again.after));
      kept.forEach((g) => assert.ok(now.has(g), `${g.name} is no longer the same: ${JSON.stringify(next)}`));
      seen.keptGroups += kept.length;
    }
  }
  console.log(`# ${JSON.stringify(seen)}`);
});
