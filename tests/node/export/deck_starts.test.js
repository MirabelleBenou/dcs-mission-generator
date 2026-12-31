/** A start from a ship has its own words, in the briefing as on the sheet. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { loadTables } from '../../../src/core/tables.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportPackage } from '../../../src/export/packages.js';
import { rescueOf } from '../../../src/core/rescue.js';
import { shipRadio } from '../../../src/core/ships.js';
import { groupById } from '../../../src/core/views.js';
import { createSession } from '../../../src/ui/session.js';
import { handMadeTerrain, smallMission } from '../core/helpers.js';

const tables = loadTables(), terrain = handMadeTerrain();
const SEA = { x: -340000, y: 0 };

async function fromDeck(ship, type, start) {
  let state = await smallMission();
  const run = (name, input) => {
    const result = runOperation({ state, terrain, tables }, name, input);
    state = result.state;
    return result;
  };
  const { unitIds: [padId] } = run('add_ships', { side: 'blue', country: 'USA', pos: SEA, units: [{ type: ship }] });
  run('add_flight', {
    side: 'blue', country: 'USA', type, count: 2, player: true, start, padId,
    route: [{ pos: { x: -330000, y: 30000 } }, { pos: SEA, type: 'land', padId }],
  });
  return state;
}
const sectionText = (state, lang, wanted) => writeBriefing(state, { lang, terrain }).sections
  .find(({ id }) => id === wanted).lines.map(({ text }) => text).join('\n');
const flightsText = (state, lang) => sectionText(state, lang, 'flights');

const WAYS = [
  ['Stennis', 'FA-18C_hornet', 'parkingCold', /sur le pont .*, moteurs coupés/, /on the deck .*, engines off/],
  ['Stennis', 'FA-18C_hornet', 'parkingHot', /sur le pont .*, moteurs tournants/, /on the deck .*, engines running/],
  ['Stennis', 'FA-18C_hornet', 'runway', /à la catapulte .*, moteurs tournants/, /on the catapult .*, engines running/],
  ['PERRY', 'UH-1H', 'runway', /prêts? à décoller sur le pont/, /ready to take off from the deck/],
];
for (const [ship, type, start, fr, en] of WAYS) {
  test(`the briefing says a ${start} start from ${ship}`, async () => {
    const state = await fromDeck(ship, type, start);
    assert.match(flightsText(state, 'fr'), fr);
    assert.match(flightsText(state, 'en'), en);
    assert.doesNotMatch(flightsText(state, 'fr'), /plot/);
    const way = start === 'runway' && ship === 'Stennis' ? /départ à la catapulte / : /départ du pont /;
    assert.match(sectionText(state, 'fr', 'execution'), way);
    // Mission Plan has no word for a deck: the file says neither a stand nor a base
    const { file } = exportPackage(state, { terrain });
    assert.equal(file.flights.at(-1).departure.airdromeId, null);
  });
}

test('a copy of a carrier group has a name, a frequency and a plane guard of its own', async () => {
  let state = await smallMission();
  const run = (name, input) => {
    const result = runOperation({ state, terrain, tables }, name, input);
    state = result.state;
    return result;
  };
  const made = { side: 'blue', country: 'USA', pos: SEA, name: 'Groupe aéronaval américain', units: [{ type: 'Forrestal' }] };
  const { groupId, unitIds: [carrier] } = run('add_ships', made);
  run('set_rescue', { unitId: carrier, on: true, name: 'Secours en mer' });
  const [{ id }] = run('duplicate_objects', { refs: [{ kind: 'group', id: groupId }], to: { x: SEA.x, y: 20000 } }).created;
  const copy = groupById(state, id);
  assert.equal(copy.name, 'Groupe aéronaval américain 2');
  assert.equal(copy.units[0].name, 'CV-59 Forrestal 2');
  assert.notEqual(shipRadio(state, copy.units[0].id).towerMhz, shipRadio(state, carrier).towerMhz);
  const guard = rescueOf(state, copy.units[0].id);
  assert.equal(groupById(state, guard).name, 'Secours en mer 2');
});

test('the flight that waits for its first point is forgotten when its tool is left', () => {
  const session = createSession({ store: { subscribe: () => () => {} } });
  session.tool.set('flight', { from: { x: 1, y: 2 } });
  session.tool.set('choose');
  session.tool.set('flight');
  assert.equal(session.tool.get().options.from, null);
});
