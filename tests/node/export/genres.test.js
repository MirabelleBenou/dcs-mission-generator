/** What a briefing says of close support, an interdiction and an air defence mission; and when it says nothing of them any more. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withMeta } from '../../../src/core/state.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { dcsTexts } from '../../../src/export/in_dcs.js';
import { distance } from '../../../src/core/geo.js';
import { pictureOf } from '../../../src/export/picture.js';
import { exportLayers } from '../../../src/export/layers.js';
import { toldHour } from '../../../src/export/story.js';
import { GOAL, HOME, Mission, PLACES, ROUTE } from './missions.js';

const near = (north, east) => ({ x: GOAL.x + north, y: GOAL.y + east });
const drawnAs = (role) => ({ source: 'generated', role, site: 'OBJ-01' });
const START_S = 5.5 * 3600;

/** Notes what a draw would have noted. */
function noted(mission, summary) {
  mission.state = withMeta(mission.state, { generator: { order: { side: 'blue' }, summary } });
  return mission.state;
}

/** Tanks come to ours, which wait 2 km to the south-west; the players are there 5 min after the first shots. */
function support({ start = near(4000, 1000), friends = near(-1500, -1500), foeAt = GOAL, genre = 'support', red = false } = {}) {
  const m = new Mission(),
    foe = m.vehicles('red', start, ['T-55', 'T-55', 'T-55', 'T-55'], { name: 'Zebra', meta: drawnAs('objective'), route: [foeAt] }),
    ours = m.vehicles('blue', friends, ['M-60', 'M-60', 'M-60'], { name: 'Lion', meta: drawnAs('friendly') });
  m.objective({ group: foe }).flight('blue', 'HIND 1', 'Mi-24P', 2, ROUTE, { base: 28 });
  if (red) m.flight('red', 'FISHBED', 'MiG-21Bis', 1, ROUTE, { base: 28 });
  return noted(m, {
    genre,
    objective: { x: foeAt.x, y: foeAt.y },
    start: near(4000, 1000),
    contact: { stance: 'holds', ...near(-1500, -1500), atS: 720, holdsMin: 17 },
    signals: [{ sentenceId: 1, on: 'friends', colour: 'green', menuText: 'Demander le fumigène' }],
    success: { code: 'FRIENDS_HOLD', groupId: foe, friendsId: ours },
    flights: [{ slot: 'flight1', overS: 1020 }],
    startUpMin: 10,
  });
}

const END = near(-9000, -7000);
/** Trucks that pass the usual objective, and what they must not reach. */
function interdiction({ start = near(8000, 9000), red = false } = {}) {
  const m = new Mission(),
    meta = { ...drawnAs('objective') },
    column = m.vehicles('red', start, ['Ural-375', 'Ural-375', 'Ural-375'], { name: 'Zebra', meta, route: [GOAL, END] });
  m.vehicles('red', near(8200, 9200), ['ZSU-23-4 Shilka'], { name: 'Hornet', meta: drawnAs('airDefence'), route: [GOAL, END] });
  m.objective({ group: column }).flight('blue', 'HIND 1', 'Mi-24P', 2, ROUTE, { base: 28 });
  if (red) m.flight('red', 'FISHBED', 'MiG-21Bis', 1, ROUTE, { base: 28 });
  return noted(m, {
    genre: 'interdiction',
    objective: { ...GOAL },
    start: near(8000, 9000),
    meeting: { ...GOAL, atS: 1040 },
    end: { ...END, atS: 2530 },
    success: { code: 'STOP_BEFORE', groupId: column },
    flights: [{ slot: 'flight1', overS: 1020 }],
    startUpMin: 10,
  });
}

/** Phantoms first, then helicopters close to the ground. */
function airDefence({ laterS = 900, red = false } = {}) {
  const m = new Mission(),
    site = m.vehicles('red', GOAL, ['Osa 9A33 ln', 'Osa 9A33 ln'], { name: 'Zebra', meta: drawnAs('objective') });
  const later = ROUTE.map((p, i) => ({ ...p, ...(i && { etaS: p.etaS + laterS }), ...(i > 1 && i < 5 && { altM: 30 }) }));
  m.objective({ group: site }).flight('blue', 'RHINO', 'F-4E-45MC', 2, ROUTE, { base: 28 });
  m.flight('blue', 'HIND 1', 'Mi-24P', 2, later, { base: 28 });
  if (red) m.flight('red', 'FISHBED', 'MiG-21Bis', 1, ROUTE, { base: 28 });
  return noted(m, {
    genre: 'airDefence',
    objective: { ...GOAL },
    success: { code: 'SILENCE_SITE', groupId: site },
    flights: [{ slot: 'flight1', overS: 1020 }, { slot: 'flight2', overS: 1920 }],
    startUpMin: 10,
  });
}

const plain = (text) => text.replaceAll('\u00a0', ' ');
const read = (state, id, options = {}) => {
  const { sections } = writeBriefing(state, { terrain: PLACES, ...options });
  return sections.find((s) => s.id === id).lines.map((line) => plain(line.text));
};

test('close support, in both languages', () => {
  assert.deepEqual(read(support(), 'situation'), [
    'L’adversaire marche sur nos troupes à 25 km au nord-est de Homs. Le contact est attendu vers 5 h 42.',
    'Elles tiennent une ligne à 2 km au sud-ouest de l’objectif, en 37S CV 440 564 : 3 chars.',
    'Sans appui, elles tiendraient environ 17 min : c’est une estimation.',
  ]);
  assert.deepEqual(read(support(), 'objective').slice(0, 3), [
    'Appuyer nos troupes contre les chars, en 37S CV 45 57.',
    'C’est réussi si l’attaque est brisée et si nos troupes tiennent encore.',
    'Fumigène vert sur nos troupes, à la demande : radio, menu F10, « Demander le fumigène ».',
  ]);
  assert.deepEqual(read(support(), 'objective', { lang: 'en' }).slice(0, 2), [
    'Support our troops against the tanks, at 37S CV 45 57.', 'It is a success if the attack is broken and our troops still hold.',
  ]);
});

test('without intelligence, what is told of the troops does not give the objective back', () => {
  // the enemy 2 km to one side of our troops, or to the other: nobody can tell which
  const both = [GOAL, near(-3000, -3000), near(-3400, -500)].map((foeAt) => support({ foeAt }));
  const told = both.map((state) => pictureOf(state, { terrain: PLACES, intel: 'none' }).picture);
  for (const { objective, story } of told) {
    assert.deepEqual([objective.place, story.troops.place], [told[0].objective.place, told[0].story.troops.place]);
    assert.match(story.troops.place.mgrs, /^\d+[A-Z] [A-Z]{2} \d{2} \d{2}$/);
  }
  const readAll = (state) => ['situation', 'objective'].map((id) => read(state, id, { intel: 'none' }).join('\n')),
    sides = both.map(readAll);
  sides.forEach((lines) => assert.deepEqual(lines, sides[0]));
  assert.match(sides[0][0], /Elles tiennent une ligne à 1 km [^.]* du centre du cercle, en 37S CV 4\d 5\d : 3 chars\./);
  // the circle holds it, and what is told of our troops is true
  const { objective: { place, radiusM }, story: { troops } } = told[0],
    exact = both.map((state) => pictureOf(state, { terrain: PLACES, intel: 'exact' }).picture);
  for (const { objective } of exact) {
    assert.ok(distance(objective.place, place) < radiusM);
  }
  assert.ok(distance(troops.place, near(-1500, -1500)) < 750);
  const known = read(both[0], 'situation', { intel: 'known' });
  assert.match(known[1], /de l’objectif, en 37S CV 440 564/, 'the other levels say it as they did');
});

test('an interdiction tells where the column passes and where it must not be, to the kilometre and to five minutes', () => {
  assert.equal(read(interdiction(), 'situation')[0],
    'Une colonne adverse roule vers le front. Elle passe à 25 km au nord-est de Homs vers 5 h 45.');
  assert.deepEqual(read(interdiction(), 'objective').slice(0, 2), [
    'Arrêter la colonne de ravitaillement, en 37S CV 45 57.',
    'C’est réussi si la colonne n’atteint pas 37S CV 38 48. Elle y serait vers 6 h 10.',
  ]);
  const exact = read(interdiction(), 'objective', { intel: 'exact' });
  assert.match(exact[1], /Elle y serait vers 6 h 12\./);
  assert.match(exact.at(-1), /1 arme antiaérienne/, 'the escort is part of it');
});

test('those who hold the objective are not told what the draw noted for those who attack it', () => {
  const task = (state) => {
    const { situation, blueTask } = dcsTexts(state, { terrain: PLACES });
    assert.doesNotMatch(situation, /colonne|troupes|objectif|réussi/i);
    assert.match(blueTask, /C’est réussi/);
    return dcsTexts(state, { terrain: PLACES, lang: 'fr' }).redTask;
  };
  for (const make of [interdiction, support, airDefence]) {
    const red = make({ red: true });
    assert.match(task(red), /Un objectif ami est à protéger/, make.name);
    assert.doesNotMatch(task(red), /C’est réussi|roule vers le front|marche sur nos troupes|passe en premier|fumigène/i, make.name);
  }
});

test('without intelligence, neither the hour of a column nor its end is told', () => {
  const lines = ['situation', 'objective'].flatMap((id) => read(interdiction(), id, { intel: 'none' })).join('\n');
  assert.match(lines, /Une colonne adverse roule vers le front à environ/);
  assert.match(lines, /C’est réussi si la colonne n’atteint pas le front\./);
  assert.doesNotMatch(lines, /5 h 4|6 h 1/);
});

test('air defence: who goes first, who follows and how low', () => {
  const lines = read(airDefence(), 'execution');
  ['RHINO passe en premier, pour faire taire les radars.', 'HIND 1 suit 15 min plus tard.', 'Au ras du sol entre IP et WP4, à 30 m.']
    .forEach((line) => assert.ok(lines.includes(line), `${line}: ${lines}`));
  assert.equal(read(airDefence(), 'objective')[1], 'C’est réussi si le site ne tire plus.');
});

test('the hours leave time for the engines as long as they are those of the draw', () => {
  const last = (state) => read(state, 'timings').at(-1);
  assert.equal(last(airDefence()), 'Ces heures laissent au moins 10 min pour la mise en route.');
  assert.equal(last(airDefence({ laterS: 600 })), 'Ces heures ne comptent pas la mise en route.', 'somebody changed the second one');
});

test('once a force was moved, the briefing says what it sees, and the friends are friends like others', () => {
  const moved = [['the enemy', support({ start: near(12000, 1000) })], ['ours', support({ friends: near(-9000, 0) })]];
  moved.forEach(([what, state]) => {
    const lines = [...read(state, 'situation'), ...read(state, 'objective')].join('\n');
    assert.doesNotMatch(lines, /marche sur nos troupes|Appuyer|C’est réussi/, what);
    assert.match(lines, /Force amie à .* : 3 chars\./, what);
  });
  assert.doesNotMatch(read(interdiction({ start: near(14000, 9000) }), 'situation').join('\n'), /vers 5 h/, 'its hour is no longer that');
  assert.doesNotMatch(read(support({ genre: 'anything' }), 'objective').join('\n'), /C’est réussi/, 'nor what no version ever wrote');
});

test('the troops to help are on the map layer as well', () => {
  const { file } = exportLayers(support(), { seed: 's' });
  assert.equal(JSON.stringify(file).match(/"lat"/g).length >= 3, true);
  assert.ok(file.layers[0].items.some(({ sidc }) => sidc?.[1] === 'F'), 'a friend');
});

test('an hour of a column is round on the clock, to five minutes, but with « exact »; any other hour is to the minute', () => {
  const hourOf = (genre, intel, seconds) => toldHour({ genre }, seconds, { startS: 19680, intel }) + 19680;
  // 05:28 and 59 min 40 s: 06:27:40
  assert.deepEqual(['known', 'none', 'exact'].map((intel) => hourOf('interdiction', intel, 3580)), [23400, 23400, 23280]);
  assert.equal(hourOf('support', 'known', 3580), 23280);
});
