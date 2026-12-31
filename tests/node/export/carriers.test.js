/** What the briefing says of a carrier: to its side alone, with its beacons, and the helicopter that guards it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { loadTables } from '../../../src/core/tables.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { LANGUAGES } from '../../../src/export/words.js';
import { smallMission } from '../core/helpers.js';
import { assertSound } from './checks.js';

const tables = loadTables();
async function withCarrier() {
  let state = await smallMission();
  const does = (name, input) => {
    const result = runOperation({ state, terrain: null, tables }, name, input);
    ({ state } = result);
    return result;
  };
  const { unitIds: [ship] } = does('add_ships', { side: 'blue', country: 'USA', pos: { x: 20000, y: -60000 }, speedKmh: 46,
    units: [{ type: 'CVN_73' }], route: [{ pos: { x: 20000, y: -20000 } }] });
  does('set_rescue', { unitId: ship, on: true });
  return state;
}
const textOf = ({ sections }, id) => sections.find((section) => section.id === id).lines
  .map(({ text }) => text.replace(/[\u00a0\u202f]/g, ' ')).join('\n');

test('its side reads where it is, where it goes, how to find it, and who guards it', async () => {
  const told = writeBriefing(await withCarrier(), { lang: 'fr', side: 'blue' });
  const situation = textOf(told, 'situation');
  assert.match(situation, /Notre porte-avions CVN-73 George Washington est au départ, en .+, cap 090 à 25 nœuds\./);
  assert.match(situation, /un UH-60A se tient prêt à repêcher les équipages/);
  assert.match(textOf(told, 'frequencies'), /CVN-73 George Washington : 307,000 MHz, TACAN 73X WSH, ICLS 13, Link 4 333(,0)? MHz, ACLS\./);
  assert.ok(!/Plane guard/.test(JSON.stringify(told)), 'the helicopter is told once');
});

test('the other side reads nothing of it, and every line is sound', async () => {
  const state = await withCarrier();
  for (const lang of LANGUAGES) {
    for (const side of ['blue', 'red']) assertSound(writeBriefing(state, { lang, side }), `${lang} ${side}`);
    const red = JSON.stringify(writeBriefing(state, { lang, side: 'red' }));
    assert.ok(!/George Washington|73X/.test(red));
  }
});
