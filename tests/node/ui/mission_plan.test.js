import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missionPlanFrom } from '../../../src/ui/mission_plan.js';

const PUBLIC = { address: 'https://mirabellebenou.github.io/dcs-mission-plan/', isNear: false };
const from = (address) => missionPlanFrom(new URL(address));

test('Mission Plan is in the folder next to ours, wherever the two are', () => {
  for (const [ours, theirs] of [
    ['https://mirabellebenou.github.io/dcs-mission-generator/', 'https://mirabellebenou.github.io/dcs-mission-plan/'],
    ['https://tools.test/mission-generator/index.html?a=1#b', 'https://tools.test/mission-plan/'],
    ['http://127.0.0.1:8080/mission-generator/old/my-mission-generator-2/', 'http://127.0.0.1:8080/mission-generator/old/my-mission-plan-2/'],
    ['https://tools.test/dcs-mission-generator/dist/dcs_mission_generator.html', 'https://tools.test/dcs-mission-plan/'],
  ])
    assert.deepEqual(from(ours), { address: theirs, isNear: true });
});

test('from a disk, or where no folder has our name, it is the public one, that listens to no such page', () => {
  assert.deepEqual(from('file:///C:/dcs-mission-generator/dcs_mission_generator.html'), PUBLIC);
  assert.deepEqual(from('https://tools.test/dcs_mission_generator.html'), PUBLIC);
  assert.deepEqual(from('https://tools.test/mission-generator'), PUBLIC, 'a file of that name, not a folder');
});
