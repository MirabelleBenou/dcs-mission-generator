/** « Who does what »: the flights that work together, in the briefing, in DCS, in Mission Plan and in each package. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { withMeta } from '../../../src/core/state.js';
import { briefing, groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { withDcsTexts } from '../../../src/export/in_dcs.js';
import { exportPackages } from '../../../src/export/packages.js';
import { LEVELS } from '../../../src/export/picture.js';
import { teamOf } from '../../../src/core/team.js';
import { exportWork } from '../../../src/export/work.js';
import { LANGUAGES } from '../../../src/export/words.js';
import { assertKeeps, assertSound, contentsOf, outputsOf } from './checks.js';
import { H_S, joint } from './joint.js';
import { PLACES, addSecrets, tables } from './missions.js';

const linesOf = ({ sections }, id) =>
  (sections.find((s) => s.id === id)?.lines ?? []).map(({ text }) => text.replaceAll('\u00a0', ' '));
const teamIn = (state, options) => linesOf(writeBriefing(state, { terrain: PLACES, ...options }), 'team');
const generatorWith = (state, change) => {
  const { generator } = state.meta;
  return withMeta(state, { generator: { ...generator, summary: { package: change(generator.summary.package) } } });
};

test('one line for each flight, in the order in which they arrive, in French', () => {
  assert.deepEqual(teamIn(joint({ ai: ['MIRAGE 1'] }).m.state), [
    'Heure H : 8 h 20, le vol principal est sur l’objectif.',
    'MIRAGE 1 : 2 Mirage F1CE (IA), couverture (CAP), départ de Palmyra. Décollage à 7 h 43, sur zone de 8 h 05 à 8 h 40. 127,500 MHz AM.',
    'FALCON 1 : 2 F-16C, SEAD, départ de Palmyra. Décollage à 7 h 46, sur zone de 8 h 08 à 8 h 30. ' +
      'Cible : le site SA-8, en 37S CV 47 59. 305,000 MHz AM.',
    'PHANTOM 1 : 2 F-4E, attaque, départ de Palmyra. Décollage à 7 h 53, sur l’objectif à 8 h 15. 305,000 MHz AM.',
    'HIND 1 : 4 Mi-24P, attaque, départ de Taftanaz. Décollage à 7 h 47, sur l’objectif à 8 h 20. 251,000 MHz AM.',
  ]);
});

/** The same mission with a frequency on the second channel of every player. */
function tuned(state, mhz) {
  const store = createStore(state, { terrain: PLACES, tables });
  for (const { units } of groups(state).filter(({ players }) => players)) {
    const unitIds = units.map(({ id }) => id);
    assert.ok(store.run('set_radio', { unitIds, radio: 1, channels: [{ channel: 2, mhz }] }, 'test').ok);
  }
  return store.state;
}

test('the frequency that they share comes with the hour', () => {
  const { state } = joint().m,
    noted = generatorWith(state, (team) => ({ ...team, commonMhz: 265 })),
    shared = tuned(noted, 265);
  assert.equal(teamIn(shared)[1], 'Fréquence commune : 265,000 MHz AM.');
  const [{ file }] = exportPackages(shared, { terrain: PLACES, createdAt: '2026-01-01T00:00:00.000Z', seed: 's' }).files;
  assert.ok(JSON.stringify(file).includes('"commonFrequency":265'));
});

test('and in English', () => {
  const [hour, mirage, falcon] = teamIn(joint({ ai: ['MIRAGE 1'] }).m.state, { lang: 'en' });
  assert.equal(hour, 'H-hour: 08:20, the main flight is over the objective.');
  assert.equal(
    mirage,
    'MIRAGE 1: 2 Mirage F1CE (AI), air cover (CAP), from Palmyra. Take-off at 07:43, on station from 08:05 to 08:40. 127.500 MHz AM.',
  );
  assert.match(falcon, /Target: the SA-8 site, at 37S CV 47 59\./);
});

test('what this level hides of a target is not told: the role says enough', () => {
  const { state } = addSecrets(joint().m);
  const falcon = teamIn(state, { intel: 'none' }).find((line) => line.startsWith('FALCON 1')),
    enemy = groups(state).filter((g) => g.side === 'red');
  assert.match(falcon, /Cible : les radars de l’adversaire\./);
  for (const intel of ['known', 'none'])
    for (const output of outputsOf(state, { intel, terrain: PLACES })) assertKeeps(state, output, enemy);
  for (const lang of LANGUAGES) for (const intel of LEVELS) assertSound(writeBriefing(state, { lang, intel, terrain: PLACES }), intel);
});

test('a target that is not the objective is named as such, even when it is not told', () => {
  const onGuns = joint({ noted: (f) => (f.name === 'PHANTOM 1' ? { ...f, targetId: idOf('Hornet nest') } : f) }).m.state;
  const phantom = (options) => teamIn(onGuns, options).find((line) => line.startsWith('PHANTOM 1'));
  assert.match(phantom(), /sur sa cible à 8 h 15\. Cible : les canons antiaériens, en 37S CV 45 57\./);
  assert.match(phantom({ intel: 'none' }), /sur sa cible à 8 h 15\. Cible : les défenses de l’objectif\./);
});

const idOf = (name) => groups(joint().m.state).find((g) => g.name === name).id;

test('DCS, Mission Plan and each package have the same lines, those that somebody corrected too', () => {
  const { m, ids } = joint({ ai: ['MIRAGE 1'] }),
    key = `fr.blue.known.team.${ids['HIND 1']}`;
  m.corrected({ [key]: { text: 'HIND 1 passe en dernier.', from: '' } });
  const lines = teamIn(m.state),
    plain = (text) => text.replaceAll('\u00a0', ' ');
  assert.equal(lines.at(-1), 'HIND 1 passe en dernier.');

  const { blueTask, redTask, situation } = briefing(withDcsTexts(m.state, { tables, terrain: PLACES }).state);
  assert.ok(blueTask.includes(['QUI FAIT QUOI', ...lines].join('\n')));
  assert.ok(!redTask && !/MIRAGE|FALCON/.test(situation));

  const { keys } = exportWork(m.state, { terrain: PLACES }).file,
    { mission, phases } = JSON.parse(keys.briefing_state_v2);
  assert.deepEqual(mission.objectives.map(plain).filter((line) => lines.includes(line)), lines);
  assert.ok(plain(phases.find(({ subgroup }) => subgroup === 'FALCON 1').notes).startsWith(lines[2]));

  const { files } = exportPackages(m.state, { terrain: PLACES });
  assert.equal(files.length, 3, 'one for each flight of players');
  for (const { file } of files) {
    assert.deepEqual(file.team.flights.map(({ text }) => plain(text)), lines.slice(1));
    assert.equal(file.flights.length, 1);
  }
  const [mirage] = files[0].file.team.flights;
  const { crew, startUp, takeOff, onStation, until } = mirage;
  assert.deepEqual([crew, startUp, takeOff, onStation, until], ['ai', '07:33:00', '07:43:00', '08:05:00', '08:40:00']);
});

test('the other side reads nothing of it', () => {
  const { m } = joint();
  m.flight('red', 'FISHBED 1', 'MiG-21Bis', 1, [{ x: 40000, y: 160000 }], { start: 'Turning Point' });
  const { redTask } = briefing(withDcsTexts(m.state, { tables, terrain: PLACES }).state);
  assert.ok(redTask.includes('FISHBED 1') && !/MIRAGE|FALCON|PHANTOM|HIND|QUI FAIT QUOI/.test(redTask));
});

test('a frequency or an hour that the table says is not said twice', () => {
  const briefed = writeBriefing(joint().m.state, { terrain: PLACES });
  assert.deepEqual(linesOf(briefed, 'frequencies'), []);
  assert.ok(linesOf(briefed, 'timings').includes('HIND 1 : mise en route à 7 h 37, IP à 8 h 17, objectif à 8 h 20 et arrivée à 8 h 43.'));
});

test('a flight that no longer flies at its hours is told without them, and H goes with the main one', () => {
  const { m, ids } = joint(),
    store = createStore(m.state, { tables });
  // in another editor, which knows nothing of the notes
  const late = store.run('set_waypoint', { groupId: ids['PHANTOM 1'], index: 1, etaS: H_S + 900, touch: false });
  assert.ok(late.ok, JSON.stringify(late.error));
  const line = (name) => teamIn(store.state).find((text) => text.startsWith(name));
  assert.equal(line('PHANTOM 1'), 'PHANTOM 1 : 2 F-4E, attaque, départ de Palmyra. Cible : l’objectif. 305,000 MHz AM.');
  assert.match(line('Heure H'), /8 h 20/);
  assert.ok(store.run('delete_objects', { refs: [{ kind: 'group', id: ids['HIND 1'] }] }).ok);
  assert.ok(!teamIn(store.state).some((text) => /Heure H|HIND/.test(text)));
});

test('one whose hour somebody changed here is told at its new one, and H is not told once the main one is late', () => {
  const { m, ids } = joint(),
    store = createStore(m.state, { tables }),
    line = (name) => teamIn(store.state).find((text) => text.startsWith(name));
  assert.ok(store.run('set_waypoint', { groupId: ids['PHANTOM 1'], index: 1, etaS: H_S + 900 }).ok);
  assert.match(line('PHANTOM 1'), /sur l’objectif à 8 h 35\./);
  assert.match(line('Heure H'), /8 h 20/);
  const index = groups(store.state).find(({ id }) => id === ids['HIND 1']).route.findIndex(({ name }) => name === 'OBJ');
  assert.ok(store.run('set_waypoint', { groupId: ids['HIND 1'], index, etaS: H_S + 300 }).ok);
  assert.match(line('HIND 1'), /sur l’objectif à 8 h 25\./);
  assert.equal(line('Heure H'), undefined);
});

test('without a package, or with one flight, nothing of this is said', () => {
  const { state } = joint().m,
    alone = generatorWith(state, ({ atS, flights }) => ({ atS, flights: flights.slice(0, 1) })),
    without = withMeta(state, { generator: { ...state.meta.generator, summary: {} } });
  for (const old of [alone, without]) {
    assert.ok(!writeBriefing(old).sections.some(({ id, lines }) => id === 'team' || !lines.length), 'no title over nothing');
    assert.ok(!('team' in exportPackages(old).files[0].file));
    assert.ok(linesOf(writeBriefing(old), 'frequencies').length > 1);
  }
});

test('a package that makes no sense is no package', () => {
  const { state } = joint().m;
  const read = (change) => teamOf(generatorWith(state, change), groups(state));
  const nobody = { atS: 3000, flights: [null, 3, {}, { role: 'cook' }] };
  for (const wrong of [null, 'text', { atS: 'noon', flights: [] }, { atS: 3000, flights: 'all' }, nobody])
    assert.equal(read(() => wrong), null, JSON.stringify(wrong));
  const backwards = read(({ atS, flights }) => ({ atS, flights: flights.map((f, i) => (i ? f : { ...f, untilS: 0 })) }));
  assert.equal(backwards.members.length, 3, 'one whose hours run backwards is left out');
  assert.ok(contentsOf(backwards));
});
