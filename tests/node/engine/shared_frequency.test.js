/** The frequency that the players of a team share: it is told as long as they all have it, and said to be gone when one has not. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../../src/core/checks.js';
import { radiosOfFlight } from '../../../src/core/radios.js';
import { groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportPackages } from '../../../src/export/packages.js';
import { apply, inSlot, orderWith, play, tables } from './mission_kit.js';
import { terrain as syria } from './theatre.js';

const DRAWS = Number(process.env.MG_DRAWS || 1);
const by = (crew) => (type, role) => ({ type, count: 2, crew, ...(role && { role }) });
const [players, ai] = [by('players'), by('ai')];
const HINDS = players('Mi-24P');
const drawn = (flights, more = {}) => orderWith({ period: 'modern', sessionMin: 90, seed: 'R1', ...more, players: { flights } });
const sharedIn = (state) => state.meta.generator.summary.package?.commonMhz;
const checked = (state) => check(state, { terrain: syria, tables }).find(({ code }) => code === 'NO_COMMON_FREQUENCY');
const lineIn = (state) => writeBriefing(state, { lang: 'fr', terrain: syria }).sections.find(({ id }) => id === 'team').lines
  .find(({ key }) => key.endsWith('.common'))?.text.replace(/\u00a0/g, ' ');
const inPackage = (state) => exportPackages(state, { terrain: syria, createdAt: '' }).files[0].file.team.commonFrequency;
/** Where the players of a flight have this frequency. */
const channelOf = (state, id, mhz) => radiosOfFlight(state, tables, id).aircraft[0].radios
  .flatMap(({ radio, channels }) => channels.filter((one) => one.mhz === mhz).map(({ channel }) => ({ radio, channel })))[0];

test('taken out of one aircraft, it is no longer told; the check says where, and puts it back in one touch', () => {
  const { after } = play(drawn([HINDS, players('Mirage-F1CE', 'cap'), ai('F-16C_50', 'sead')]), syria);
  const mhz = sharedIn(after), said = `Fréquence commune des joueurs : ${mhz.toFixed(3).replace('.', ',')} MHz AM.`;
  assert.deepEqual([lineIn(after), inPackage(after), checked(after).state], [said, mhz, 'good']);

  const [{ id, name, units }] = inSlot(after, 'flight2'), { radio, channel } = channelOf(after, id, mhz);
  const put = (unitIds, value) => ({ op: 'set_radio', input: { unitIds, radio, channels: [{ channel, mhz: value }] } });
  for (const unitIds of [units.map((u) => u.id), [units[1].id]]) {
    const without = apply(after, [put(unitIds, 131)], syria), { state, params: { found }, refs } = checked(without);
    assert.deepEqual([lineIn(without), inPackage(without), state], [undefined, null, 'toSee']);
    assert.deepEqual(found, [{ name, mhz, fix: put(unitIds, mhz) }]);
    assert.deepEqual(refs, [{ kind: 'group', id }]);
    const again = apply(without, [found[0].fix], syria);
    assert.deepEqual([lineIn(again), inPackage(again), checked(again).state], [said, mhz, 'good']);
  }
  // on another channel, it is still there
  const elsewhere = apply(after, [put(units.map((u) => u.id), 131), { op: 'set_radio',
    input: { unitIds: units.map((u) => u.id), radio, channels: [{ channel: channel + 3, mhz }] } }], syria);
  assert.deepEqual([lineIn(elsewhere), checked(elsewhere).state], [said, 'good']);
});

test('without the AI, it is that of everybody; one flight of players has nobody to share it with', () => {
  const all = play(drawn([HINDS, players('Mirage-F1CE', 'cap')]), syria).after;
  assert.match(lineIn(all), /^Fréquence commune : /);
  const alone = play(drawn([HINDS, ai('Mirage-F1CE', 'cap'), ai('F-4E-45MC', 'strike')]), syria).after;
  assert.deepEqual([sharedIn(alone), lineIn(alone), checked(alone).state], [undefined, undefined, 'good']);
});

test('nothing is said to be lost after a draw, whatever the radios', () => {
  const others = ['MiG-19P', 'A-10C_2', 'Ka-50', 'SA342M', 'F-15C', 'JF-17', 'UH-1H', 'F-4E-45MC', 'F-14B', 'AJS37', 'AH-64D_BLK_II',
    'MiG-21Bis'];
  others.forEach((type, i) => {
    const third = others[(i + 1 + DRAWS) % others.length];
    const { after } = play(drawn([HINDS, players(type), players(third)], { seed: `R${i}` }), syria), found = checked(after);
    assert.equal(found.state, 'good', `${type}, ${third}: ${JSON.stringify(found.params)}`);
  });
});

test('a flight that somebody equipped keeps its radios at the next draw, and the others come to its frequency', () => {
  const flights = [HINDS, players('Mirage-F1CE', 'cap'), players('F-16C_50', 'sead')], first = play(drawn(flights), syria).after;
  const [{ id }] = inSlot(first, 'flight1'), mhz = sharedIn(first);
  const named = apply(first, [{ op: 'set_group', input: { groupId: id, name: 'HIND 1' } }], syria);
  for (const seed of ['R2', 'R3']) {
    const { after } = play(drawn([{ groupId: id }, ...flights.slice(1)], { seed }), syria, named);
    assert.equal(sharedIn(after), mhz);
    assert.equal(checked(after).state, 'good');
    const free = play(drawn(flights, { seed }), syria, first).after;
    assert.equal(checked(free).state, 'good');
  }
  // it had lost it: the draw takes another, and the check says who has not got it
  const place = channelOf(named, id, mhz), { units } = groups(named).find((g) => g.id === id);
  const lost = apply(named, [{ op: 'set_radio',
    input: { unitIds: units.map((u) => u.id), radio: place.radio, channels: [{ channel: place.channel, mhz: 131 }] } }], syria);
  const { after } = play(drawn([{ groupId: id }, ...flights.slice(1)], { seed: 'R2' }), syria, lost);
  assert.deepEqual(checked(after).params.found.map(({ name }) => name), ['HIND 1']);
});
