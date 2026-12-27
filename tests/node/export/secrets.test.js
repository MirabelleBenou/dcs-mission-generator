import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groups } from '../../../src/core/views.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { exportLayers } from '../../../src/export/layers.js';
import { exportPackages } from '../../../src/export/packages.js';
import { mgrsOf, toLatLon } from '../../../src/export/projection.js';
import { exportWork } from '../../../src/export/work.js';
import { GOAL, HOME, Mission, PLACES, ROUTE, addSecrets, randomMission, strike } from './missions.js';

const RED_AND_BLUE = { blue: 'red', red: 'blue' };

/** The four outputs, without the warnings, which are for whoever makes the mission. */
function outputsOf(state, options) {
  const all = { seed: 'a seed', terrain: PLACES, ...options };
  return [exportWork, exportPackages, exportLayers, writeBriefing].map((write) => {
    const { warnings, ...output } = write(state, all);
    return output;
  });
}

/** Every number and every text of a value, those of the JSON texts inside it too. */
function contentsOf(value, found = { numbers: [], texts: [] }) {
  if (typeof value === 'number') found.numbers.push(value);
  else if (typeof value === 'string') {
    if (value.startsWith('{')) contentsOf(JSON.parse(value), found);
    else found.texts.push(value);
  } else if (value && typeof value === 'object') {
    for (const [key, inside] of Object.entries(value)) {
      found.texts.push(key);
      contentsOf(inside, found);
    }
  }
  return found;
}

/** Fails if a file says where one of these groups is, how it is called or which number it has. */
function assertKeeps(state, output, hidden) {
  const { numbers, texts } = contentsOf(output),
    text = texts.join('\n').toLowerCase().replaceAll('\u00a0', ' ');
  for (const group of hidden) {
    for (const [name, id] of [[group.name, group.id], ...group.units.map((u) => [u.name, u.id])]) {
      assert.ok(!text.includes(name.toLowerCase()), `the name ${name}`);
      assert.ok(!numbers.includes(id) && !text.includes(String(id)), `the id ${id}`);
    }
    for (const unit of [group, ...group.units]) {
      const { lat, lon } = toLatLon(state.theatre, unit),
        said = (value, within) => numbers.some((n) => Math.abs(n - value) < within);
      assert.ok(!said(unit.x, 0.5) || !said(unit.y, 0.5), `the metres of ${unit.name}`);
      assert.ok(!said(lat, 5e-6) || !said(lon, 5e-6), `the latitude of ${unit.name}`);
      for (const digits of [3, 4, 5])
        assert.ok(!text.includes(mgrsOf(state.theatre, unit, digits).toLowerCase()), `the MGRS of ${unit.name}`);
    }
  }
}

test('below « exact », no file has a place, a name or an id of the enemy', () => {
  const missions = [addSecrets(strike()), ...Array.from({ length: 150 }, (_, n) => randomMission(n))];
  for (const { state } of missions) {
    const all = groups(state),
      theirs = all.filter((g) => g.name.startsWith('Secret') || g.name.startsWith('Bandit')),
      side = theirs.length ? theirs[0].side : 'red',
      enemy = all.filter((g) => g.side === side);
    for (const intel of ['known', 'none'])
      for (const output of outputsOf(state, { intel, side: RED_AND_BLUE[side] })) assertKeeps(state, output, enemy);
  }
});

test('« known »: what is kept secret changes nothing in the files', () => {
  assert.deepEqual(outputsOf(addSecrets(strike()).state, { intel: 'known' }), outputsOf(strike().state, { intel: 'known' }));
});

test('« none »: nor does the defence of the objective', () => {
  const bare = new Mission();
  bare.objective({ group: bare.building('red', GOAL, 'Tank') });
  const defended = new Mission();
  defended.objective({ group: defended.building('red', GOAL, 'Tank') });
  addSecrets(defended).vehicles('red', { x: GOAL.x + 700, y: GOAL.y }, ['Osa 9A33 ln']);
  assert.deepEqual(outputsOf(defended.state, { intel: 'none' }), outputsOf(bare.state, { intel: 'none' }));
});

test('« none »: the objective is in the circle, never at its centre, and the four files give the same circle', () => {
  for (let i = 0; i < 200; i++) {
    const at = { x: GOAL.x + i * 137.3, y: GOAL.y - i * 91.7 },
      m = new Mission();
    m.objective({ group: m.building('red', at, 'Tank') });
    m.flight('blue', 'HIND 1', 'Mi-24P', 1, [HOME, { ...at, name: 'OBJ' }], { base: 38, land: null });
    const [{ file: work }, { files }, { file: layers }] = outputsOf(m.state, { intel: 'none' }),
      [{ x, y }] = Object.values(files[0].file.flights[0].route.points).slice(-1),
      off = Math.hypot(x - at.x, y - at.y),
      { lat, lon } = toLatLon('Syria', { x, y }),
      [circle] = layers.layers[0].items;
    assert.ok(off > 700 && off < 5000, `${off} m from the centre`);
    assert.equal(circle.radiusNm * 1852, 5000);
    for (const item of [circle, JSON.parse(work.keys.route_layers_v1).layers[0].items[0]])
      assert.ok(Math.abs(item.lat - lat) < 1e-6 && Math.abs(item.lon - lon) < 1e-6);
  }
});

test('« exact » tells every group where it is', () => {
  const { state } = addSecrets(strike()),
    [work, , layers, briefing] = outputsOf(state, { intel: 'exact' });
  const places = contentsOf(layers).numbers,
    told = contentsOf(briefing).texts.join('\n').replaceAll('\u00a0', ' ');
  for (const group of groups(state).filter((g) => g.side === 'red' && g.category !== 'static')) {
    const { lat } = toLatLon('Syria', group);
    assert.ok(places.some((n) => Math.abs(n - lat) < 1e-6), `${group.name} is not on the layer`);
    assert.ok(told.includes(mgrsOf('Syria', group)), `${group.name} is not told`);
  }
  assert.equal(JSON.parse(work.file.keys.route_set_v1).routes[0].points[3].name, 'OBJ');
});

test('a waypoint does not give away what stands under it', () => {
  const m = strike(),
    ambush = { x: 90000.5, y: 100000.5 },
    sam = { x: GOAL.x + 1840.5, y: GOAL.y + 2210.5 };
  const route = [HOME, { ...ambush, name: 'Night bite' }, { x: 92000, y: 105000, name: 'Ridge' }, { ...sam, name: 'SEAD' }, HOME];
  m.vehicles('red', ambush, ['SA-18 Igla manpad'], { name: 'Night bite', late: true });
  m.flight('blue', 'HIND 3', 'Mi-24P', 1, route, { base: 38 });
  const { files, warnings } = exportPackages(m.state, {}),
    points = Object.values(files[2].file.flights[0].route.points);
  assert.deepEqual(points.map((p) => p.name), ['Taftanaz', 'WP1', 'Ridge', 'SEAD', 'Taftanaz']);
  const aside = Math.hypot(points[1].x - ambush.x, points[1].y - ambush.y);
  assert.ok(aside > 250 && aside < 650);
  assert.deepEqual([points[2].x, points[2].y], [92000, 105000]);
  assert.equal(mgrsOf('Syria', points[3]), '37S CV 47500 59500');
  assert.deepEqual(warnings.filter((w) => w.code === 'ROUTE_CHANGED').map((w) => w.params), [
    { flight: 'HIND 1', points: [3] },
    { flight: 'HIND 2', points: [3] },
    { flight: 'HIND 3', points: [1, 3] },
  ]);
  const exact = exportPackages(m.state, { intel: 'exact' });
  assert.deepEqual(exact.warnings, []);
  assert.equal(exact.files[0].file.flights[0].route.points[4].x, ROUTE[3].x);
});

test('a text typed by hand stays as it is, and the maker is warned when it names an enemy group', () => {
  const m = addSecrets(strike({ title: 'Hunt for Lone Wolf' }));
  const { sections } = writeBriefing(m.state),
    { key, written } = sections.find((s) => s.id === 'enemy').lines[0];
  m.corrected({ [key]: { text: 'Beware of FOX WALK.', from: written } });
  const codes = ({ warnings }) => warnings.filter((w) => w.code === 'NAME_IN_TEXT').map((w) => w.params);
  assert.deepEqual(codes(writeBriefing(m.state)), [
    { key: 'title', name: 'Lone wolf' },
    { key, name: 'Fox walk' },
  ]);
  assert.deepEqual(codes(exportWork(m.state)), codes(writeBriefing(m.state)));
  assert.deepEqual(codes(writeBriefing(m.state, { intel: 'exact' })), []);
});

test('a site hidden on the F10 map is left out, and the maker is told', () => {
  const { warnings } = exportLayers(addSecrets(strike()).state);
  assert.deepEqual(warnings.find((w) => w.code === 'HIDDEN_NOT_TOLD')?.params, { count: 1 });
});
