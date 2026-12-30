/** The frequency of a flight and the channel that follows it, as in the DCS editor; what somebody set himself stays, and is said. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { modulationsAt, radiosOf } from '../../../src/core/equipment.js';
import { openMiz } from '../../../src/core/miz.js';
import { hasChannelFor, isSameMhz, radiosOfFlight } from '../../../src/core/radios.js';
import { createStore } from '../../../src/core/store.js';
import { groupById, groups } from '../../../src/core/views.js';
import { smallStore, tables } from './helpers.js';
import { GOAL, HOME, Mission } from '../export/missions.js';

const flightOf = (type, more = {}) => ({
  ...{
    side: 'blue',
    country: 'CJTF Blue',
    type,
    count: 2,
    player: true,
    start: 'air',
    pos: { x: 1000, y: 2000 },
    route: [{ pos: { x: 9000, y: 2000 } }],
  },
  ...more,
});
/** What the players find on the channels that follow their flight, by radio. */
const tiedIn = (state, id) =>
  radiosOfFlight(state, tables, id).aircraft.map(({ radios }) =>
    Object.fromEntries(radios.flatMap(({ radio, channels }) => channels.filter(({ tied }) => tied).map(({ mhz }) => [radio, mhz]))),
  );
const apart = (state) => check(state, { terrain: null, tables }).find(({ code }) => code === 'CHANNEL_APART');

test('the channel that DCS ties to the flight has its frequency from the start, and follows it', async () => {
  const { store, does } = await smallStore();
  const { groupId } = does('add_flight', flightOf('Mi-24P'));
  assert.deepEqual(tiedIn(store.state, groupId), [{ 1: 251 }, { 1: 251 }]);
  const before = store.state;
  does('set_group', { groupId, frequencyMhz: 251.5 });
  assert.deepEqual(tiedIn(store.state, groupId), [{ 1: 251.5 }, { 1: 251.5 }]);
  const [{ radios }] = radiosOfFlight(store.state, tables, groupId).aircraft;
  assert.deepEqual([radios[0].channels[0].shown, radios[0].channels[1].mhz], [0, 135], 'the cockpit calls it 0, and the next one stays');
  assert.equal(apart(store.state).state, 'good');
  store.undo();
  assert.equal(store.state, before, 'one step');
});

test('it is not the same radio for every type, and one follows only where it can be set', async () => {
  const { store, does } = await smallStore();
  const after = (type, ...all) => {
    const { groupId } = does('add_flight', flightOf(type, { count: 1 }));
    return all.map((frequencyMhz) => {
      does('set_group', { groupId, frequencyMhz });
      return tiedIn(store.state, groupId)[0];
    });
  };
  assert.deepEqual(after('A-10C', 270), [{ 2: 270 }]);
  // one radio of the F-16 has the high band, the other the low one
  assert.deepEqual(after('F-16C_50', 290, 130, 291), [
    { 1: 290, 2: 127 },
    { 1: 305, 2: 130 },
    { 1: 291, 2: 127 },
  ]);
  assert.deepEqual(after('F-14B', 260), [{}], 'DCS ties nothing for a Tomcat');
  assert.equal(apart(store.state).state, 'good');
});

test('a channel that somebody set stays; it is said, with what puts it right', async () => {
  const { store, does } = await smallStore();
  const { groupId, unitIds } = does('add_flight', flightOf('Mi-24P'));
  does('set_radio', { unitIds: [unitIds[1]], radio: 1, channels: [{ channel: 1, mhz: 140, name: 'Tower' }] });
  does('set_group', { groupId, frequencyMhz: 260 });
  assert.deepEqual(tiedIn(store.state, groupId), [{ 1: 260 }, { 1: 140 }]);
  const { state, severity, params, refs } = apart(store.state),
    [{ fix, ...said }] = params.found;
  assert.deepEqual([state, severity, refs], ['toSee', 'warning', [{ kind: 'group', id: groupId }]]);
  assert.deepEqual(said, { name: groupById(store.state, groupId).name, frequencyMhz: 260, mhz: 140, channel: 0 });
  assert.deepEqual(fix.input.unitIds, [unitIds[1]]);
  does(fix.op, fix.input);
  assert.deepEqual(tiedIn(store.state, groupId), [{ 1: 260 }, { 1: 260 }]);
  assert.equal(apart(store.state).state, 'good');
  does('set_group', { groupId, frequencyMhz: 261 });
  assert.deepEqual(tiedIn(store.state, groupId), [{ 1: 261 }, { 1: 261 }], 'and it follows again');
});

test('a player who takes a seat, one more aircraft and another type have the frequency of their flight', async () => {
  const { store, does } = await smallStore();
  const { groupId, unitIds } = does('add_flight', flightOf('Mi-24P', { count: 1, player: false }));
  does('set_group', { groupId, frequencyMhz: 263 });
  assert.deepEqual(radiosOfFlight(store.state, tables, groupId), {
    flightMhz: 263,
    aircraft: [{ id: unitIds[0], type: 'Mi-24P', player: false, radios: [] }],
    shared: [],
  });
  does('set_unit', { unitId: unitIds[0], skill: 'Client' });
  assert.deepEqual(tiedIn(store.state, groupId), [{ 1: 263 }]);
  does('set_unit', { unitId: unitIds[0], type: 'UH-1H' });
  assert.deepEqual([groupById(store.state, groupId).frequencyMhz, tiedIn(store.state, groupId)], [263, [{ 1: 263 }]]);
  does('add_unit', { groupId });
  assert.deepEqual(tiedIn(store.state, groupId), [{ 1: 263 }, { 1: 263 }]);
});

test('what a flight has in all of its aircraft: a frequency that one of them lacks is not there', async () => {
  const { store, does } = await smallStore();
  const { groupId, unitIds } = does('add_flight', flightOf('Mi-24P')),
    has = (mhz) => hasChannelFor(store.state, tables, groupId, mhz);
  does('set_radio', { unitIds, radio: 1, channels: [{ channel: 2, mhz: 264 }] });
  assert.deepEqual([has(264), has(264.0001), has(251), has(265)], [true, true, true, false]);
  does('set_radio', { unitIds: [unitIds[0]], radio: 1, channels: [{ channel: 2, mhz: 270 }] });
  assert.equal(has(264), false);
  // on another channel, it is there all the same
  does('set_radio', { unitIds: [unitIds[0]], radio: 1, channels: [{ channel: 9, mhz: 264 }] });
  assert.equal(has(264), true);
  const { shared } = radiosOfFlight(store.state, tables, groupId);
  assert.deepEqual(
    [...shared].sort((a, b) => a - b),
    shared,
  );
  assert.equal(new Set(shared).size, shared.length);
});

test('of a type that our tables do not know, nobody can tell', async () => {
  const { store, does } = await smallStore();
  const { groupId } = does('add_flight', flightOf('Mi-24P'));
  const { 'Mi-24P': _, ...types } = tables.aircraft.types,
    fewer = { ...tables, aircraft: { ...tables.aircraft, types } };
  assert.equal(radiosOfFlight(store.state, fewer, groupId).shared, null);
  assert.equal(hasChannelFor(store.state, fewer, groupId, 251), null);
});

test('the channel that follows is one of its radio, for every type', () => {
  const all = Object.keys(tables.equipment.radios).flatMap((type) => radiosOf(tables, type).map((radio) => ({ type, ...radio })));
  assert.deepEqual(
    all.filter(({ tied, channels }) => tied !== null && !Object.hasOwn(channels, tied)),
    [],
  );
  assert.ok(all.filter(({ tied }) => tied !== null).length > 40);
});

const folder = process.env.MG_PRIVATE_MISSIONS;
test(
  'real missions: the channel that we say follows the flight does so',
  { skip: !folder && 'MG_PRIVATE_MISSIONS is not set' },
  async () => {
    const wrong = new Set(),
      seen = new Set();
    for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.miz'))) {
      const state = await openMiz(new Uint8Array(fs.readFileSync(path.join(folder, name))));
      for (const { id, players, units } of groups(state)) {
        if (!players || !tables.aircraft.types[units[0].type]) continue;
        const { flightMhz, aircraft } = radiosOfFlight(state, tables, id);
        for (const { type, radios } of aircraft)
          for (const { bandsMhz, channels } of radios ?? [])
            for (const { mhz } of channels.filter(({ tied }) => tied)) {
              if (bandsMhz.length && !bandsMhz.some(([low, high]) => flightMhz >= low && flightMhz <= high)) continue;
              seen.add(type);
              if (!isSameMhz(mhz, flightMhz)) wrong.add(type);
            }
      }
    }
    assert.deepEqual([...wrong], []);
    assert.ok(seen.size >= 5);
  },
);

// ---------------------------------------------------------------- AM or FM

const heard = (type, radio, mhz) => modulationsAt(radiosOf(tables, type).find((one) => one.radio === radio), mhz).join(' ');

test('AM or FM is chosen on four aircraft alone; elsewhere the band or the radio fixes it', () => {
  const choices = Object.keys(tables.equipment.radios).flatMap((type) =>
    radiosOf(tables, type)
      .filter(({ modulations }) => modulations.some((word) => word?.includes(' ')))
      .map(({ radio }) => `${type} ${radio}`),
  );
  assert.deepEqual(choices, ['A-10C_2 1', 'FA-18C_hornet 1', 'FA-18C_hornet 2', 'JF-17 1', 'MiG-29 Fulcrum 1']);
  assert.deepEqual([heard('FA-18C_hornet', 1, 40), heard('FA-18C_hornet', 1, 125), heard('FA-18C_hornet', 1, 140)], ['FM', 'AM', 'FM AM']);
  assert.deepEqual([heard('FA-18C_hornet', 2, 305), heard('JF-17', 1, 127.5)], ['AM FM', 'AM FM']);
  assert.deepEqual([heard('Mi-24P', 1, 127.5), heard('Mi-24P', 2, 40)], ['AM', 'FM']);
  assert.deepEqual([heard('SA342M', 1, 40), heard('OH58D', 3, 40)], ['FM', 'FM']);
  assert.equal(heard('F-14B', 2, 40), '', 'DCS does not tell');
});

test('each band has its word, or the radio has one', () => {
  for (const type of Object.keys(tables.equipment.radios))
    for (const { bandsMhz, modulations } of radiosOf(tables, type)) {
      assert.ok(!modulations.length || modulations.length === Math.max(1, bandsMhz.length), type);
      assert.ok(modulations.every((word) => word === null || /^(AM|FM|AM FM|FM AM)$/.test(word)), type);
    }
});

test('a channel is not set to what its band has not, and takes what the band fixes when it goes there', async () => {
  const { store, does } = await smallStore(),
    { groupId, unitIds } = does('add_flight', flightOf('FA-18C_hornet'));
  const set = (channel) => does('set_radio', { unitIds, radio: 1, channels: [{ channel: 3, ...channel }] });
  const said = () => radiosOfFlight(store.state, tables, groupId).aircraft[0].radios[0].channels[2].modulation;
  const refused = store.run('set_radio', { unitIds, radio: 1, channels: [{ channel: 3, mhz: 40, modulation: 'AM' }] });
  assert.deepEqual([refused.error?.code, refused.error?.params.allowed], ['BAD_VALUE', ['FM']]);
  set({ mhz: 140, modulation: 'FM' });
  assert.equal(said(), 'FM');
  set({ mhz: 141 });
  assert.equal(said(), 'FM', 'the choice stays where there is one');
  set({ mhz: 125 });
  assert.equal(said(), 'AM');
});

test('a mission that holds another modulation is told of it, not corrected, and the check puts it right', () => {
  const found = (state) => check(state, { terrain: null, tables }).find(({ code }) => code === 'MODULATION_APART');
  const holding = (modulations) => {
    const m = new Mission(),
      radios = { 1: { channels: { 1: 127.5 } }, 2: { channels: { 1: 21.5, 3: 30 }, modulations } };
    return [m.flight('blue', 'HIND 1', 'Mi-24P', 2, [HOME, GOAL], { base: 38, radios }), m.state];
  };
  for (const right of [{}, { 3: 1 }]) assert.equal(found(holding(right)[1]).ok, true);
  const [id, state] = holding({ 3: 0 }),
    [{ fix, ...params }] = found(state).params.found;
  assert.deepEqual(params, { name: 'HIND 1', radio: 'R-828 (VHF FM)', channels: [2], modulation: 'AM', wanted: 'FM' });
  const { units } = groupById(state, id);
  const input = { unitIds: units.map((u) => u.id), radio: 2, channels: [{ channel: 3, mhz: 30, modulation: 'FM' }] };
  assert.deepEqual(fix, { op: 'set_radio', input });
});

test('a radio that is wrong both ways is told one way at a time, each with what puts it right', () => {
  const m = new Mission(), radios = { 1: { channels: { 1: 251, 2: 251, 3: 109, 4: 40 }, modulations: { 3: 1, 4: 0 } } };
  m.flight('blue', 'HOG 1', 'A-10C_2', 1, [HOME, GOAL], { base: 38, radios });
  const store = createStore(m.state, { terrain: null, tables });
  const wrong = () => check(store.state, { terrain: null, tables }).find(({ code }) => code === 'MODULATION_APART').params?.found ?? [];
  for (const [modulation, wanted, mhz] of [['FM', 'AM', 109], ['AM', 'FM', 40]]) {
    const [{ fix, ...said }] = wrong();
    assert.deepEqual([said.modulation, said.wanted, said.channels.length], [modulation, wanted, 1]);
    assert.deepEqual(fix.input.channels.map((one) => [one.mhz, one.modulation]), [[mhz, wanted]]);
    assert.ok(store.run(fix.op, fix.input).ok);
  }
  assert.deepEqual(wrong(), []);
});

test('a channel that follows its flight into another band takes the modulation of that band', async () => {
  const { store, does } = await smallStore();
  const { groupId, unitIds } = does('add_flight', flightOf('A-10C_2'));
  does('set_group', { groupId, frequencyMhz: 109 });
  const radio = () => radiosOfFlight(store.state, tables, groupId).aircraft[0].radios
    .find(({ channels }) => channels.some(({ tied }) => tied));
  const said = () => radio().channels.find(({ tied }) => tied);
  const { channel, mhz } = said();
  does('set_radio', { unitIds, radio: radio().radio, channels: [{ channel, mhz, modulation: 'AM' }] });
  for (const [to, modulation] of [[31, 'FM'], [300, 'AM'], [40, 'FM'], [109, 'AM']]) {
    does('set_group', { groupId, frequencyMhz: to });
    assert.deepEqual([said().mhz, said().modulation], [to, modulation]);
  }
});

test('what a band alone decided does not follow a channel into one that has both', async () => {
  const { store, does } = await smallStore();
  const { groupId, unitIds } = does('add_flight', flightOf('A-10C_2'));
  const set = (mhz, modulation) => {
    does('set_radio', { unitIds, radio: 1, channels: [{ channel: 2, mhz, ...(modulation && { modulation }) }] });
  };
  const said = () => radiosOfFlight(store.state, tables, groupId).aircraft[0].radios
    .find(({ radio }) => radio === 1).channels[1].modulation;
  set(40, 'FM');
  set(300);
  assert.equal(said(), 'AM');
  set(300, 'FM');
  set(301);
  assert.equal(said(), 'FM', 'the choice stays where there is one');
});
