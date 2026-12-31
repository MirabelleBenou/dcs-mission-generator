/** What the briefing says of the flights of our side that the AI flies, and nothing of those of the enemy. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { briefing, groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { withDcsTexts } from '../../../src/export/in_dcs.js';
import { exportWork } from '../../../src/export/work.js';
import { assertKeeps, outputsOf } from './checks.js';
import { joint } from './joint.js';
import { GOAL, HOME, addSecrets, strike, tables } from './missions.js';

const plain = (text) => text.replaceAll('\u00a0', ' ');
const near = (north, east) => ({ x: GOAL.x + north, y: GOAL.y + east });
const high = (place, etaS) => ({ ...place, etaS, altM: 4000 });
const OVER = [HOME, high(near(-20000, -20000), 1800), high(near(200, 100), 3300), { ...HOME, etaS: 5000 }];

/** The usual strike with one flight of the AI, « RHINO », that is told these things: `[index, task, params, more]`. */
function withRhino({ task = 'Ground Attack', route = OVER, late, side = 'blue', type = 'F-4E-45MC' } = {}, told = () => []) {
  const m = addSecrets(strike());
  m.flight(side, 'RHINO', type, 2, route, { player: false, base: 38, task, late });
  const store = createStore(m.state, { terrain: null, tables }),
    idOf = (name) => groups(store.state).find((g) => g.name === name).id;
  for (const [index, name, params, more] of told(idOf)) {
    const done = store.run('add_task', { groupId: idOf('RHINO'), index, task: name, params, ...more });
    assert.ok(done.ok, JSON.stringify(done.error));
  }
  return store.state;
}

const linesOf = (state, options) =>
  writeBriefing(state, options)
    .sections.find(({ id }) => id === 'execution')
    .lines.map(({ text }) => plain(text));
const said = (state, options) => linesOf(state, options).filter((line) => line.startsWith('RHINO'));

test('a flight that strikes says what, and at what hour', () => {
  const onObjective = withRhino({ task: 'Ground Attack' }, () => [[1, 'bombPoint', { pos: { x: GOAL.x, y: GOAL.y } }]]);
  assert.deepEqual(said(onObjective), ['RHINO (2 F-4E, IA) attaque l’objectif à 6 h 25. Départ de Taftanaz. 305,000 MHz AM.']);
  assert.deepEqual(said(onObjective, { lang: 'en' }), [
    'RHINO (2 F-4E, AI) attacks the objective at 06:25. Take-off from Taftanaz. 305.000 MHz AM.',
  ]);
  const nest = (idOf) => [[1, 'attackGroup', { targetId: idOf('Falcon nest') }]],
    onGuns = withRhino({ task: 'CAS' }, nest);
  assert.match(said(onGuns)[0], /attaque le site SA-8, en 37S CV 47 59, à 6 h 2\d\./);
  assert.match(said(onGuns, { intel: 'none' })[0], /attaque une autre cible à 6 h 2\d\./);
  assert.match(said(withRhino({ task: 'CAS' }))[0], /attaque l’objectif à 6 h 25/, 'its route passes over it');
  assert.match(said(withRhino({ task: 'CAS', route: OVER.with(2, high(near(30000, 0), 3300)) }))[0], /attaque les forces au sol\./);
});

test('one that covers, escorts or helps the others says so', () => {
  const orbit = [1, 'orbit', { pattern: 'raceTrack', altM: 6000, speedKmh: 700 }, { until: { atS: 5400 } }];
  assert.match(said(withRhino({ task: 'CAP' }, () => [orbit]))[0], /couvre la zone de 6 h à 7 h\./);
  assert.match(said(withRhino({ task: 'CAP' }, () => [orbit.slice(0, 3)]))[0], /couvre la zone à partir de 6 h\./);
  const huey = { type: 'UH-1H', task: 'Escort' },
    withHind = (task) => (idOf) => [[1, task, { targetId: idOf('HIND 1'), ...(task === 'escort' && { engageWithinKm: 5 }) }]];
  assert.match(said(withRhino(huey, withHind('escort')))[0], /escorte HIND 1 à partir de 6 h\./);
  assert.match(said(withRhino(huey, withHind('follow')))[0], /suit HIND 1 à partir de 6 h\./);
  const alone = { SEAD: 'fait taire les radars', AWACS: 'surveille le ciel', Refueling: 'ravitaille', Transport: 'du transport' };
  for (const [task, words] of Object.entries(alone)) assert.ok(said(withRhino({ task }))[0].includes(words), task);
});

test('it is in the task of its side and in the work file, and corrected by level', () => {
  const state = withRhino(),
    [line] = said(state),
    { blueTask, redTask, situation } = briefing(withDcsTexts(state, { tables }).state);
  assert.ok(plain(blueTask).includes(line) && !redTask && !situation.includes('RHINO'));
  const { mission } = JSON.parse(exportWork(state).file.keys.briefing_state_v2);
  assert.ok(mission.objectives.map(plain).includes(line));
});

test('a flight of the enemy is told by no line, and a target that is kept secret by no place', () => {
  assert.deepEqual(linesOf(withRhino({ side: 'red', type: 'MiG-21Bis', task: 'CAP' })), linesOf(addSecrets(strike()).state));
  for (const name of ['Fox walk', 'Night bite', 'Quiet corner', 'Iron fist']) {
    const state = withRhino({ task: 'CAS' }, (idOf) => [[1, 'attackGroup', { targetId: idOf(name) }]]),
      enemy = groups(state).filter((g) => g.side === 'red');
    for (const intel of ['known', 'none']) {
      assert.match(said(state, { intel })[0], /attaque une autre cible/, name);
      for (const output of outputsOf(state, { intel })) assertKeeps(state, output, enemy);
    }
  }
});

test('aircraft that stay parked, and those that come later, are not told; nor is anybody told twice', () => {
  assert.deepEqual(said(withRhino({ route: [HOME] })), []);
  assert.deepEqual(said(withRhino({ late: true })), []);
  assert.match(said(withRhino({ late: true }), { intel: 'exact' })[0], /arrive plus tard, en renfort/);
  const { state } = joint({ ai: ['MIRAGE 1'] }).m;
  assert.ok(!linesOf(state).some((line) => line.startsWith('MIRAGE 1 (')), 'the table of who does what has it');
});

test('a long list is cut, and says how many are left', () => {
  const m = strike();
  for (let i = 0; i < 14; i++) m.flight('blue', `RHINO ${i}`, 'F-4E-45MC', 1, OVER, { player: false, base: 38, task: 'CAP' });
  const lines = linesOf(m.state);
  assert.equal(lines.filter((line) => line.startsWith('RHINO')).length, 12);
  assert.equal(lines.at(-2), '2 autres vols de l’IA sont dans la mission.');
  assert.match(lines.at(-1), /pylônes\.$/); // the helicopters of the players fly low
});
