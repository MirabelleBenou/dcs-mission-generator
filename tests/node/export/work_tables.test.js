/** What the Briefing Generator finds filled in beside the sentences: the airfields, the frequencies, the targets, the cover, the maps. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { theatreMap } from '../../../src/export/map_picture.js';
import { exportWork } from '../../../src/export/work.js';
import { joint } from './joint.js';
import { HOME, Mission, GOAL, PLACES, addSecrets, strike, tables } from './missions.js';

const plain = (text) => text.replace(/[\u00a0\u202f]/g, ' ');
const briefingIn = (state, options) =>
  JSON.parse(plain(exportWork(state, { terrain: PLACES, ...options }).file.keys.briefing_state_v2));
const withAi = () => joint({ ai: ['MIRAGE 1'] });

test('an airfield has its code, its runways and its tower; a pad and a base without a tower have none', () => {
  const { farp } = briefingIn(withAi().m.state).mission;
  assert.deepEqual(farp, [
    { icao: '', name: 'Taftanaz', isFarp: false, rwy: '28/10', atc: true },
    { icao: 'OSPR', name: 'Palmyra', isFarp: false, rwy: '26/08', atc: true },
  ]);
});

test('every airfield of the table is one of its map', () => {
  for (const [theatre, known] of Object.entries(tables.airfields.theatres)) {
    const { airports } = tables.theatres.theatres[theatre];
    for (const [id, { icao, runways, towerMhz }] of Object.entries(known)) {
      assert.ok(airports[id], `${theatre} ${id}`);
      assert.ok(icao === undefined || /^[A-Z]{4}$/.test(icao));
      assert.ok((runways ?? []).every((name) => /^\d\d[LRC]?\/\d\d[LRC]?$/.test(name)), `${theatre} ${id} ${runways}`);
      const [vhf, uhf] = towerMhz ?? [null, null];
      assert.ok((vhf === null || (vhf >= 108 && vhf < 174)) && (uhf === null || (uhf >= 225 && uhf < 400)));
    }
  }
});

test('the frequencies are those of the players, of the AI that goes with them, and of the towers in their band', () => {
  const { items } = briefingIn(withAi().m.state).radioPlan;
  assert.deepEqual(items.map(({ label, frequency, modulation }) => `${label} ${frequency} ${modulation}`), [
    'HIND 1 251.000 AM',
    'FALCON 1 305.000 AM',
    'PHANTOM 1 305.000 AM',
    'MIRAGE 1 (IA) 127.500 AM',
    'Tour de Taftanaz 251.700 AM',
    'Tour de Palmyra 251.150 AM',
  ]);
  const english = briefingIn(withAi().m.state, { lang: 'en' }).radioPlan.items.map(({ label }) => label);
  assert.deepEqual(english.slice(3), ['MIRAGE 1 (AI)', 'Taftanaz tower', 'Palmyra tower']);
});

test('of the channels of an aircraft, those that mean something: a frequency of the plan, a name, another one than that of DCS', () => {
  const m = strike(),
    store = createStore(m.state, { terrain: PLACES, tables });
  const unitIds = groups(m.state).filter(({ players }) => players).flatMap(({ units }) => units.map(({ id }) => id));
  assert.ok(store.run('set_radio', { unitIds, radio: 1, channels: [{ channel: 3, mhz: 133.25 }] }).ok);
  const { items, aircraftPlans } = briefingIn(store.state).radioPlan,
    [{ aircraft, radios }] = aircraftPlans;
  assert.deepEqual([aircraftPlans.length, aircraft, radios.length], [1, 'Mi-24P', 1]);
  assert.deepEqual(radios[0].channels, [
    { channel: 0, mode: 'item', itemId: items[0].id },
    { channel: 2, mode: 'custom', itemId: '', label: '', frequency: '133.250', modulation: 'AM' },
  ]);
});

test('what a flight goes for beside the objective is a target too, and its own objective', () => {
  const { mission, phases } = briefingIn(withAi().m.state);
  assert.deepEqual(mission.targets, [
    { num: 'T1', nature: 'Dépôt de carburant', position: '37S CV 45 57', remark: 'Au kilomètre près' },
    { num: 'T2', nature: 'Site SA-8', position: '37S CV 47 59', remark: 'FALCON 1 · Au kilomètre près' },
  ]);
  assert.equal(phases.find(({ subgroup }) => subgroup === 'FALCON 1').objective, 'Neutraliser le site SA-8, en 37S CV 47 59.');
  assert.ok(phases.every(({ notes }) => /Indicatifs : Enfield\d+ \(\d+\)/.test(notes)));
  assert.ok(phases.every(({ squadron, guestSquadron: guest, aircraft }) => !squadron && !guest.name && guest.aircraft === aircraft));
});

test('« none »: the tables name no place and no defence that the briefing does not', () => {
  for (const { state } of [addSecrets(strike()), addSecrets(joint({ ai: ['MIRAGE 1', 'FALCON 1'] }).m)]) {
    const options = { intel: 'none', terrain: PLACES },
      told = JSON.stringify(briefingIn(state, options)),
      shown = plain(writeBriefing(state, options).sections.flatMap(({ lines }) => lines.map(({ text }) => text)).join('\n'));
    const squares = told.match(/\d\d[A-Z] [A-Z]{2} \d+ \d+/g);
    assert.ok(squares.length && squares.every((square) => shown.includes(square)));
    assert.doesNotMatch(told, /SA-\d|ZU-23|P-19/);
    const { targets, threats } = JSON.parse(told).mission;
    assert.equal(targets.length, 1);
    assert.deepEqual([threats.tanks, threats.apc, threats.aaa, threats.sam], ['', '', '', '']);
  }
});

test('the cover has the title, the situation and the maps that it is given; without them, the keys are not there', () => {
  const { state } = strike(),
    { cover, sitac } = briefingIn(state, { maps: { cover: 'data:a', sitac: 'data:b' } });
  assert.deepEqual([cover.title, cover.mapImage, sitac.mapImage], ['VENT ROUGE', 'data:a', 'data:b']);
  assert.deepEqual(cover.narrative.split('\n'), sitac.points.slice(0, cover.narrative.split('\n').length));
  const bare = briefingIn(state);
  assert.ok(!('mapImage' in bare.cover) && !('mapImage' in bare.sitac));
});

test('the map of the cover shows the theatre and the objective as it is told, and nothing of its defence', () => {
  const options = { terrain: PLACES },
    svg = theatreMap(addSecrets(strike()).state, options);
  assert.match(plain(svg), />Syrie</);
  assert.ok(svg.includes('OBJECTIF') && svg.includes('Taftanaz') && !/SA-\d|ZU-23|P-19|HIND/.test(svg));
  assert.equal(svg, theatreMap(strike().state, options));
  assert.equal(theatreMap(new Mission().state, options), null);
  const m = new Mission();
  m.flight('blue', 'ALONE', 'Mi-24P', 1, [HOME, GOAL], { base: 38 });
  assert.doesNotMatch(theatreMap(m.state, options), /OBJECTIF/);
});
