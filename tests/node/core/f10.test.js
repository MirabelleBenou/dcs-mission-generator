/** The drawings of the F10 map: written as the DCS editor writes them, ours put in the place of ours, those of the file left alone. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { get, list, toJS } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { createStore } from '../../../src/core/store.js';
import { changedLines, smallStore, tables, textsOf } from './helpers.js';
import { inRealLua } from '../triggers/helpers.js';

const at = (x, y) => ({ x, y });
const LINE = { kind: 'line', to: 'blue', name: 'Axis', colour: '#ff0000', points: [at(1000, 2000), at(1500.126, 2500)] };
const AREA = { kind: 'area', to: 'all', name: 'Area', colour: '#00FF00', points: [at(0, 0), at(90, 0), at(90, 50)] };
const CIRCLE = { kind: 'circle', to: 'red', name: 'Ring', colour: '#0000ff', pos: at(5, 6), radiusM: 1852, style: 'dash', thicknessPx: 4 };
const TEXT = { kind: 'text', to: 'blue', name: 'Word', colour: '#ffffff', opacity: 0.5, pos: at(7, 8), text: 'Hold\nhere' };
const ALL = [LINE, { ...AREA, fill: { colour: '#00ff00', opacity: 0.5 } }, CIRCLE, TEXT];

const layersOf = ({ docs }) =>
  Object.fromEntries(list(get(docs.mission.root, 'drawings', 'layers')).map((layer) => [get(layer, 'name'), layer]));
const objects = (state, layer) => list(get(layersOf(state)[layer], 'objects')).map(toJS);
const draw = (store, drawings) => {
  const done = store.run('write_drawings', { drawings });
  assert.ok(done.ok, JSON.stringify(done.error));
  return done;
};

test('each kind goes to the layer of those who see it, with the values of the editor', async () => {
  const { store } = await smallStore();
  draw(store, ALL);
  const [blue, red, all] = ['Blue', 'Red', 'Common'].map((layer) => objects(store.state, layer));
  const place = { visible: true, mapX: 1000, mapY: 2000, layerName: 'Blue', name: 'Axis' },
    line = { primitiveType: 'Line', lineMode: 'segments', closed: false, points: [at(0, 0), at(500.13, 500)] };
  assert.deepEqual(blue, [
    { ...place, ...line, colorString: '0xff0000ff', thickness: 8, style: 'solid' },
    {
      ...{ ...place, name: 'Word', mapX: 7, mapY: 8, primitiveType: 'TextBox', colorString: '0xffffff80', fillColorString: '0xffffff00' },
      ...{ text: 'Hold\nhere', fontSize: 24, font: 'DejaVuLGCSansCondensed.ttf', angle: 0, borderThickness: 4 },
    },
  ]);
  assert.deepEqual([red[0].radius, red[0].style, red[0].fillColorString, red[0].polygonMode], [1852, 'dotdash', '0x0000ff00', 'circle']);
  const [{ points, fillColorString }] = all;
  assert.deepEqual([points.length, points.at(-1), fillColorString], [4, at(0, 0), '0x00ff0080'], 'a polygon is closed');
});

const noLua = inRealLua([]) === null && 'there is no Lua 5.1 here (pip install lupa)';
test('a real Lua reads the same', { skip: noLua }, async () => {
  const { store } = await smallStore();
  draw(store, ALL);
  const blue = Object.keys(layersOf(store.state)).indexOf('Blue') + 1;
  const [text] = inRealLua([{ read: textsOf(store.state).mission, path: ['mission', 'drawings', 'layers', blue, 'objects', 2, 'text'] }]);
  assert.equal(text, 'Hold\nhere');
});

test('ours take the place of ours, through a save as well, and go away', async () => {
  const { store } = await smallStore(),
    before = store.state;
  draw(store, ALL);
  const again = createStore(await openMiz(await saveMiz(store.state)), { tables }),
    state = again.state;
  assert.ok(draw(again, ALL) && again.state === state, 'the same drawings change nothing');
  draw(again, [LINE]);
  assert.deepEqual([objects(again.state, 'Blue').length, objects(again.state, 'Red').length], [1, 0]);
  draw(again, []);
  assert.ok(Object.keys(layersOf(again.state)).every((layer) => !objects(again.state, layer).length));
  store.undo();
  assert.equal(store.state, before);
});

test('what the file has stays, and so does one of ours that somebody changed since; two never have one name', async () => {
  const { store } = await smallStore();
  draw(store, [LINE, TEXT]);
  // somebody else's hand: the notes are gone, so what is there is of the file
  const theirs = createStore({ ...store.state, meta: { ...store.state.meta, f10: undefined } }, { tables }),
    blue = () => list(get(layersOf(theirs.state).Blue, 'objects')),
    held = blue();
  assert.deepEqual(draw(theirs, [LINE]).names, ['Axis-1']);
  assert.ok(held.every((item, i) => item === blue()[i]), 'the very tables of the file');
  draw(theirs, []);
  assert.equal(objects(theirs.state, 'Blue').length, 2);
});

test('a shape without its place is refused, and so is who sees a layer that is not there', async () => {
  const { store } = await smallStore();
  for (const [drawing, field] of [
    [{ ...LINE, points: undefined }, 'drawings[0].points'],
    [{ ...CIRCLE, radiusM: undefined }, 'drawings[0].radiusM'],
    [{ ...TEXT, text: undefined }, 'drawings[0].text'],
  ]) {
    const asked = Object.fromEntries(Object.entries(drawing).filter(([, value]) => value !== undefined));
    const { error } = store.run('write_drawings', { drawings: [asked] });
    assert.deepEqual([error.code, error.params.field], ['MISSING_FIELD', field]);
  }
  assert.equal(store.run('show_drawings', { layerId: 'none', to: 'blue' }).error.code, 'NOT_FOUND');
  const twins = ['all', 'blue'].map((to) => ({ id: 'twin', items: [], to }));
  store.run('set_drawings', { layers: twins });
  assert.ok(store.run('show_drawings', { layerId: 'twin', to: 'nobody' }).ok);
  assert.deepEqual(store.state.meta.drawings.map(({ to }) => to), ['nobody', 'nobody'], 'two of the same id go together');
  store.run('set_drawings', { layers: [{ id: 'one', items: [] }] });
  assert.ok(store.run('show_drawings', { layerId: 'one', to: 'all' }).ok);
  const { drawings } = store.state.meta;
  assert.deepEqual(drawings, [{ id: 'one', items: [], to: 'all' }]);
  assert.ok(store.run('show_drawings', { layerId: 'one', to: 'all' }).ok);
  assert.equal(store.state.meta.drawings, drawings, 'the same changes nothing');
  store.undo();
  assert.equal(store.state.meta.drawings[0].to, undefined);
});

test('what was noted of ours and that somebody spoiled is forgotten, not a reason to refuse', async () => {
  const spoiled = [{ a: null }, {}, { name: 'x' }, { layerName: 'Blue', points: [null] }, { layerName: 'Blue', mapX: 1e999 }];
  for (const wrong of spoiled) {
    const { store } = await smallStore(),
      theirs = createStore({ ...store.state, meta: { ...store.state.meta, f10: [wrong] } }, { tables });
    draw(theirs, [LINE]);
    assert.equal(objects(theirs.state, 'Blue').length, 1);
  }
});

const folder = process.env.MG_PRIVATE_MISSIONS,
  skip = !folder && 'MG_PRIVATE_MISSIONS is not set';

test('every key and every kind of value is one that the editor writes in real missions', { skip }, async () => {
  const kindOf = ({ primitiveType, polygonMode = '', lineMode = '' }) => `${primitiveType} ${polygonMode}${lineMode}`,
    keysOf = (item) => Object.entries(item).map(([key, value]) => `${key}: ${typeof value}`),
    theirs = new Map(),
    styles = new Set();
  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.miz'))) {
    const state = await openMiz(new Uint8Array(fs.readFileSync(path.join(folder, name))));
    for (const layer of Object.keys(layersOf(state)))
      for (const item of objects(state, layer)) {
        theirs.set(kindOf(item), new Set([...(theirs.get(kindOf(item)) ?? []), ...keysOf(item)]));
        styles.add(item.style);
      }
  }
  const { store } = await smallStore();
  draw(store, [...ALL, { ...LINE, style: 'dot' }]);
  for (const layer of ['Blue', 'Red', 'Common'])
    for (const item of objects(store.state, layer)) {
      const known = theirs.get(kindOf(item));
      assert.ok(known, kindOf(item));
      assert.deepEqual(keysOf(item).filter((key) => !known.has(key)), [], kindOf(item));
      assert.ok(item.style === undefined || styles.has(item.style), item.style);
    }
});

test('in a real mission, no line of the file changes, and once ours are gone it is the file to the byte', { skip }, async () => {
  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.miz'))) {
    const store = createStore(await openMiz(new Uint8Array(fs.readFileSync(path.join(folder, name)))), { tables }),
      before = textsOf(store.state).mission;
    draw(store, ALL);
    // where a layer was empty, its line opens now
    const gone = changedLines(before, textsOf(store.state).mission).gone.filter((line) => line !== '["objects"] = {},');
    assert.equal(gone.length, 0, 'a line of the file is gone');
    draw(store, []);
    assert.ok(textsOf(store.state).mission === before, 'the file is not the same');
  }
});
