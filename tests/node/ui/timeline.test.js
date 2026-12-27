/** The scale of the timeline: H in the middle, every bar inside, and few enough numbers for a phone. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { teamOf } from '../../../src/export/team.js';
import { scaleOf } from '../../../src/ui/panels/timeline.js';
import { H_S, joint } from '../export/joint.js';

const member = (from, to) => ({ startS: H_S + from * 60, untilS: H_S + to * 60 });

test('H is in the middle, and no bar goes out of the width', () => {
  const { m } = joint(), team = teamOf(m.state, groups(m.state)), { at, ticks } = scaleOf(team);
  assert.equal(at(H_S), 50);
  for (const { startS, untilS } of team.members) assert.ok(at(startS) >= 0 && at(untilS) <= 100 && at(startS) < at(untilS));
  assert.deepEqual(ticks, [-30, -15, 15, 30]);
});

test('whatever the length, the numbers are round, as many before as after, and three at most', () => {
  for (const longest of [1, 14, 21, 29, 41, 58, 75, 100, 160, 400]) {
    const { ticks, at } = scaleOf({ atS: H_S, members: [member(-longest, 2)] }), after = ticks.filter((minutes) => minutes > 0);
    assert.deepEqual(ticks, [...after.toReversed().map((minutes) => -minutes), ...after]);
    assert.ok(after.length >= 1 && after.length <= 3, `${longest} min: ${ticks}`);
    assert.ok(ticks.every((minutes) => at(H_S + minutes * 60) > 1 && at(H_S + minutes * 60) < 99));
  }
});
