/** The year and the side of a ship are for its author to choose: DCS puts any of them. The draw says what is strange, and refuses none. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { hasStood, neverStood } from '../../../src/core/deck-places.js';
import { deckTakes, shipInfo } from '../../../src/core/hulls.js';
import { groups } from '../../../src/core/views.js';
import { fleetsOf, othersOf, whyOther } from '../../../src/engine/fleet.js';
import { blank, orderWith, play, tables } from './mission_kit.js';
import { seaTest, terrain } from './theatre.js';

const categoryOf = (type) => (tables.aircraft.types[type].helicopter ? 'helicopter' : 'plane');
const offered = (setting, type) => othersOf(setting, { type, category: categoryOf(type) }, tables);
const leadsOf = (setting, type) => offered(setting, type).map(({ lead }) => lead);
const COLD = { period: 'coldWar', date: '1985-06-15' }, YEAR = 1985;
function drawn(type, template, { alone, ...setting }) {
  // one alone: a container ship has room for no more
  const flights = [{ type, count: 1, ship: { template, rescue: true, ...(alone && { alone }) } }];
  return play(orderWith({ genre: 'strike', seed: `any ${template}`, ...COLD, ...setting, players: { flights } }), terrain, blank());
}

test('every deck where an aircraft was seen to stand is offered in any year, to both sides', () => {
  const seen = (type) => Object.keys(tables.decks.tried).filter((ship) => hasStood(tables, ship, type));
  const settings = ['blue', 'red'].flatMap((side) => [1960, YEAR, 2010].map((year) => ({ side, year })));
  for (const type of ['Mi-24P', 'FA-18C_hornet', 'Su-33', 'AV8BNA']) for (const setting of settings) {
    const category = categoryOf(type), what = `${type}, ${JSON.stringify(setting)}`;
    const first = fleetsOf(setting, { type, category }, tables).filter(({ lead, why }) => lead && !why);
    const all = new Set([...first.map(({ lead }) => lead), ...leadsOf(setting, type)]);
    seen(type).filter((ship) => deckTakes(tables, ship, category, type)).forEach((ship) => assert.ok(all.has(ship), `${what}: ${ship}`));
    for (const ship of all) assert.ok(!neverStood(tables, ship, type), `${what}: ${ship}`);
  }
  // a type that nobody tried goes where another of its sort was
  assert.deepEqual(leadsOf({ side: 'blue', year: YEAR }, 'UH-1H'), leadsOf({ side: 'blue', year: YEAR }, 'Mi-24P'));
  // every model of a plane that DCS was seen to put on a carrier goes there
  for (const type of ['F-14A-135-GR-Early', 'F-14A-95-GR', 'F-14BU']) {
    assert.ok(leadsOf({ side: 'blue', year: 2010 }, type).includes('Forrestal'), type);
  }
});

test('what the draw finds by itself is still of the year and of the side', () => {
  for (const side of ['blue', 'red']) for (let year = 1955; year <= 2015; year += 10) {
    for (const { lead } of fleetsOf({ side, year }, { type: 'Mi-24P', category: 'helicopter' }, tables)) {
      const { years: [from, until] } = lead ? shipInfo(tables, lead) : { years: [0, null] };
      assert.ok(!lead || from <= year, `${lead} in ${year}`);
      assert.ok(until === null || year <= until || lead === 'Forrestal', `${lead} in ${year}`);
    }
  }
});

for (const side of ['blue', 'red']) {
  test(`any of them is put for the ${side} side, whole or alone, the flight leaves from it, and it is said`, () => {
    for (const type of ['Mi-24P', 'FA-18C_hornet']) for (const { template, lead } of offered({ side, year: YEAR }, type)) {
      const { after, result } = drawn(type, template.id, { side, alone: Boolean(template.lone) });
      const fleet = groups(after).find(({ category }) => category === 'ship');
      const said = result.refused.filter(({ role }) => role === 'flight');
      if (!fleet) {
        const none = terrain.isLandlocked ? 'NO_SEA' : 'NO_SEA_NEAR';
        assert.ok(said.some(({ code }) => code === none), `${template.id}: ${JSON.stringify(said)}`);
        continue;
      }
      assert.deepEqual([fleet.side, fleet.units[0].type], [side, lead], template.id);
      assert.equal(groups(after).find(({ players }) => players > 0).route[0].padUnitId, fleet.units[0].id, template.id);
      const [from, until] = shipInfo(tables, lead).years, isStrange = YEAR < from || (until !== null && YEAR > until);
      const codes = said.map(({ code }) => code);
      assert.ok(!codes.some((code) => ['NO_SHIP_THEN', 'SHIP_REFUSES'].includes(code)), `${template.id}: ${codes}`);
      assert.equal(codes.includes('SHIP_OF_OTHER_YEARS'), isStrange, `${template.id}: ${codes}`);
      const { state } = check(after, { terrain, tables }).find(({ code }) => code === 'TOO_RECENT');
      if (YEAR < from) assert.equal(state, 'toSee', `${template.id}: the checks of the mission say it too`);
    }
  });
}

seaTest('a ship of the other side goes by the joint force, and it is said; that of an ally does not', () => {
  const kuznetsov = drawn('Mi-24P', 'east-carrier-group', { side: 'blue' }), codes = kuznetsov.result.refused.map(({ code }) => code);
  assert.ok(codes.includes('SHIP_OF_OTHER_SIDE') && codes.includes('SHIP_OF_OTHER_YEARS'), `${codes}`);
  assert.equal(groups(kuznetsov.after).find(({ category }) => category === 'ship').country, 'CJTF Blue');
  const usual = drawn('Mi-24P', 'nato-amphibious-group', { side: 'blue' });
  assert.ok(!usual.result.refused.some(({ code }) => /SHIP/.test(code)));
});

test('each other ship says why it is one, and only what is true of it', () => {
  const why = (side, year, ship) => {
    const found = othersOf({ side, year }, { type: 'Mi-24P', category: 'helicopter' }, tables).find(({ template }) => template.id === ship);
    return whyOther(found, { side, year }, tables).map(({ code }) => code);
  };
  assert.deepEqual(why('blue', 1986, 'ship:VINSON'), ['nobody']);
  assert.deepEqual(why('red', 1985, 'ship:KUZNECOW'), ['years']);
  assert.deepEqual(why('blue', 1986, 'ship:KUZNECOW'), ['years', 'side']);
  assert.deepEqual(why('red', 1985, 'ship:Forrestal'), ['side']);
  // a plane is offered no ship alone by the draw: one of the year and of the side has nothing to say
  const carrier = othersOf({ side: 'blue', year: 1986 }, { type: 'F-14B', category: 'plane' }, tables)
    .find(({ template }) => template.id === 'ship:CVN_71');
  assert.deepEqual(whyOther(carrier, { side: 'blue', year: 1986 }, tables), []);
});
