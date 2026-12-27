import assert from 'node:assert/strict';
import { test } from 'node:test';
import { get, keys, toJS } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { briefing, clock, groups, weather } from '../../../src/core/views.js';
import { missionFiles, smallStore } from './helpers.js';

const weatherTable = (state) => toJS(get(state.docs.mission.root, 'weather'));

test('a new mission takes the place of the one that was there, and undo gives it back', async () => {
  const { store, does } = await smallStore();
  const before = store.state;
  does('new_mission', { theatre: 'Syria', date: '1972-10-06', startS: 50400 });
  assert.deepEqual([groups(store.state).length, clock(store.state)], [0, { date: '1972-10-06', startS: 50400 }]);
  store.undo();
  assert.equal(store.state, before);
});

test('the day and the hour are those of the theatre', async () => {
  const { does } = await smallStore();
  assert.deepEqual(
    [does('set_date_time', { date: '1984-02-29' }).date, does('set_date_time', { startS: 3600 }).startS],
    ['1984-02-29', 3600],
  );
});

test('a preset keeps the base of its clouds in its own range, and hides the old rain', async () => {
  const { store, does } = await smallStore();
  does('set_weather', { mode: 'preset', preset: 'RainyPreset1' });
  assert.deepEqual(weatherTable(store.state).clouds, { thickness: 200, density: 0, preset: 'RainyPreset1', base: 2500, iprecptns: 0 });
  does('set_weather', { mode: 'preset', preset: 'Preset8' });
  assert.equal(weather(store.state).cloudBaseM, 3780);
  does('set_weather', { mode: 'simple', sky: 'clear' });
  assert.equal(weather(store.state).preset, null);
  for (const sky of ['scattered', 'overcast', 'rain']) assert.ok(does('set_weather', { mode: 'simple', sky }).weather.preset, sky);
});

test('a wind says where it comes from, and the file where it goes', async () => {
  const { store, does } = await smallStore();
  does('set_weather', { winds: [{ altM: 0, fromDeg: 300, speedKmh: 36 }] });
  assert.deepEqual(weatherTable(store.state).wind.atGround, { speed: 10, dir: 120 });
  assert.deepEqual(weather(store.state).winds[0], { altM: 0, fromDeg: 300, speedKmh: 36 });
  assert.deepEqual(weatherTable(store.state).wind.at2000, { speed: 6, dir: 100 });
});

test('fog is written in the recent form, for DCS forgets the old one, and never with dust', async () => {
  const { store, does, refuses } = await smallStore();
  does('set_weather', { fog: { visibilityM: 1500, thicknessM: 150 }, temperatureC: 4, qnhHpa: 1000 });
  const table = weatherTable(store.state);
  assert.deepEqual([table.enable_fog, table.fog2], [false, { mode: 4, manual: [{ time: 0, visibility: 1500, thickness: 150 }] }]);
  assert.deepEqual([table.season.temperature, table.qnh], [4, 750.06]);
  assert.deepEqual(weather(store.state).fog, { visibilityM: 1500, thicknessM: 150 });
  refuses('set_weather', { dust: { visibilityM: 900 } }, 'FOG_AND_DUST');
  does('set_weather', { fog: null, dust: { visibilityM: 900 } });
  assert.deepEqual(
    [weather(store.state).fog, weather(store.state).dust, weatherTable(store.state).fog2],
    [null, { visibilityM: 900 }, undefined],
  );
});

test('the briefing is written in the dictionary, where DCS reads it', async () => {
  const { store, does } = await smallStore();
  const { mission } = store.state.docs;
  does('set_briefing', { situation: 'One\n« two » "three" \\' });
  assert.equal(store.state.docs.mission, mission);
  assert.equal(briefing(store.state).situation, 'One\n« two » "three" \\');
  assert.equal(briefing(store.state).title, 'Small');
});

test('a briefing as long as it has to be, on as many lines, comes back from the file as it was written', async () => {
  const { store, does, refuses } = await smallStore();
  const lines = Array.from({ length: 2000 }, (_, i) => `${i + 1}.\tTarget « ${i} » : 100 % "clear", C:\\path, ✈ 𝔸, l’été [[${i}]] --x`);
  const long = `${lines.join('\n')}\n\n  `;
  does('set_briefing', { situation: long, blueTask: 'One\r\nTwo\rThree', redTask: '' });
  const again = await openMiz(await saveMiz(store.state));
  const { situation, blueTask, redTask, title } = briefing(again);
  assert.ok(situation === long, 'the long text has changed');
  assert.deepEqual([blueTask, redTask, title], ['One\nTwo\nThree', '', 'Small']);
  store.undo();
  assert.notEqual(briefing(store.state).situation, long);
  for (const [field, text] of Object.entries({
    situation: 'a\u0000b',
    blueTask: 'a\u001bb',
    redTask: 'a\u007f',
    neutralTask: '\ud835',
    title: 'a\nb',
  })) {
    assert.equal(refuses('set_briefing', { [field]: text }, 'BAD_VALUE').field, field);
  }
  refuses('set_briefing_line', { key: 'situation', text: 'a\u0007b' }, 'BAD_VALUE');
});

test('a mission that has no key for a text gets one, and its highest number follows', async () => {
  const mission = missionFiles().mission.replace(/\t\["descriptionNeutralsTask"\] = .*\n/, '');
  const { store, does } = await smallStore({ changes: { mission } });
  does('set_briefing', { neutralTask: 'Watch.' });
  const { root } = store.state.docs.mission,
    key = get(root, 'descriptionNeutralsTask');
  assert.equal(key, 'DictKey_descriptionNeutralsTask_10');
  assert.equal(get(root, 'maxDictId'), 10);
  assert.ok(keys(store.state.docs.dictionary.root).includes(key));
  assert.equal(briefing(store.state).neutralTask, 'Watch.');
});
