/** The drawings of an ensemble: each kind is kept in metres, and drawn again on another map, turned, at the same places beside the others. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeAt } from '../../../src/core/ensembles.js';
import { distance } from '../../../src/core/geo.js';
import { drawnWithin, fromMiddle, layersAt } from '../../../src/export/drawn_kept.js';
import { placesOf } from '../../../src/export/drawn_places.js';
import { drawingsOf } from '../../../src/export/f10.js';
import { toLatLon } from '../../../src/export/projection.js';

const middle = { x: -30000, y: 70000 }, ink = { color: '#c02020', lineWidth: 2 };
const degrees = (dx, dy, theatre = 'Syria', from = middle) => toLatLon(theatre, { x: from.x + dx, y: from.y + dy });
const pair = (dx, dy) => Object.values((({ lat, lon }) => ({ lat, lon }))(degrees(dx, dy)));
const items = [
  { id: 'a', type: 'circle', name: 'Cercle', ...degrees(100, 200), radiusNm: 0.2, showName: true, ...ink },
  { id: 'b', type: 'zone', kind: 'poly', closed: true, name: 'Aire', points: [pair(0, 0), pair(900, 0), pair(900, 500)], ...ink },
  { id: 'c', type: 'zone', kind: 'corridor', name: 'Couloir', widthNm: 0.1, points: [pair(-900, 0), pair(-200, 300)], ...ink },
  { id: 'd', type: 'box', name: 'Boîte', ...degrees(-300, -300), brg: 40, lengthNm: 0.3, widthNm: 0.1, ...ink },
  { id: 'e', type: 'text', text: 'Entrée', name: '', ...degrees(50, 60), fg: '#000000', bg: '#ffffff', size: 12 },
  { id: 'f', type: 'point', name: 'Puits', ...degrees(300, 10), ...ink },
];
const layer = { id: 'l1', name: 'Consignes', to: 'red', visible: true, source: { kind: 'drawn' }, items };
const away = { ...items[0], id: 'z', ...degrees(9000, 0) };
const stateOf = (layers) => ({ theatre: 'Syria', meta: { drawings: layers } });
let count = 0;
const newId = () => `new-${++count}`;

test('only what is whole in the circle is taken, and nothing of a layer that is hidden', () => {
  const taken = (layers, radiusM = 2000) => drawnWithin(stateOf(layers), { ...middle, radiusM });
  assert.deepEqual(taken([{ ...layer, items: [...items, away] }]), [{ name: 'Consignes', to: 'red', items }]);
  assert.deepEqual(taken([{ ...layer, visible: false }]), []);
  assert.ok(taken([layer], 800)[0].items.every(({ id }) => id !== 'b' && id !== 'c'), 'the area goes out of this one');
  assert.deepEqual(taken([{ ...layer, items: [{ type: 'circle', lat: 'x' }, { type: 'strange' }] }]), []);
});

for (const theatre of ['Syria', 'Caucasus', 'GermanyCW', 'PersianGulf', 'Nevada']) {
  test(`on ${theatre}, each drawing has its places where they were beside the others, to two metres`, () => {
    const [kept] = JSON.parse(JSON.stringify(fromMiddle('Syria', middle, [layer])));
    assert.ok(!JSON.stringify(kept).includes('"lat"'));
    for (const headingDeg of [0, 77, 250]) {
      const at = { x: 12000, y: -8000, headingDeg }, [again] = layersAt(theatre, newId)([kept], at);
      assert.equal(again.items.length, items.length);
      assert.notEqual(again.items[0].id, 'a');
      items.forEach((item, i) => {
        const [before, after] = [[item, 'Syria'], [again.items[i], theatre]].map(([one, map]) => drawingsOf(map, one).flatMap(placesOf));
        assert.equal(after.length, before.length, item.name);
        const turned = before.map(({ x, y }) => placeAt(at, { ahead: x - middle.x, right: y - middle.y }));
        // a circle turns on itself: its places are looked at as a ring
        const isRound = item.type === 'circle';
        turned.forEach((place, k) => assert.ok(isRound ? Math.abs(distance(place, turned.at(-1)) - distance(after[k], after.at(-1))) < 2
          : distance(place, after[k]) < 2, `${theatre} ${headingDeg} ${item.type}: ${distance(place, after[k])}`));
      });
    }
  });
}

test('what comes damaged from a file is left out', () => {
  const [kept] = fromMiddle('Syria', middle, [layer]);
  const bad = [{ type: 'circle', at: { ahead: 'x', right: 0 }, radiusNm: 1 }, { type: 'zone', spots: [{ ahead: 1 }] }, { type: 'script' }, {}];
  const [again] = layersAt('Syria', newId)([{ ...kept, items: [...bad, kept.items[0]] }], { ...middle, headingDeg: 0 });
  assert.equal(again.items.length, 1);
  assert.deepEqual(layersAt('Syria', newId)([{ ...kept, items: bad }], { ...middle, headingDeg: 0 }), []);
});
