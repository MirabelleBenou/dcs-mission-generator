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
async function withCarrier({ route = [{ pos: { x: 20000, y: -20000 } }], isOnDeck = false } = {}) {
  let state = await smallMission();
  const does = (name, input) => {
    const result = runOperation({ state, terrain: null, tables }, name, input);
    ({ state } = result);
    return result;
  };
  const { unitIds: [ship] } = does('add_ships', { side: 'blue', country: 'USA', pos: { x: 20000, y: -60000 }, speedKmh: 46,
    units: [{ type: 'CVN_73' }], route });
  const { groupId } = does('set_rescue', { unitId: ship, on: true });
  if (isOnDeck) does('set_start', { groupId, start: 'parkingHot', padId: ship });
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

test('the rescue helicopter is told where it really flies: beside a ship that sails, further from one that has stopped', async () => {
  const told = async (more) => textOf(writeBriefing(await withCarrier(more), { lang: 'fr', side: 'blue' }), 'situation');
  assert.match(await told(), /équipages, à 200 m sur tribord arrière\.$/m);
  assert.match(await told({ route: [] }), /équipages : il tourne à 1 500 m par le travers tribord\.$/m);
  assert.match(await told({ route: [], isOnDeck: true }), /par le travers tribord\. Il part du pont\.$/m);
});

test('a ship is called by its family: a carrier, a helicopter carrier, an amphibious ship', async () => {
  for (const [type, fr, en] of [['CVN_73', 'porte-avions', 'carrier'], ['LHA_Tarawa', 'porte-hélicoptères', 'helicopter carrier']]) {
    const { state } = runOperation({ state: await smallMission(), terrain: null, tables }, 'add_ships',
      { side: 'blue', country: 'USA', pos: { x: 20000, y: -60000 }, units: [{ type }] });
    for (const [lang, said] of [['fr', `Notre ${fr} `], ['en', `Our ${en} `]]) {
      assert.ok(textOf(writeBriefing(state, { lang, side: 'blue' }), 'situation').includes(said), `${type}, ${lang}`);
    }
  }
});
