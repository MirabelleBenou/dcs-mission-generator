import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { bytesOf, filesUnder } from './helpers.js';

const directory = process.env.MG_PRIVATE_MISSIONS;

/** The text of the `mission` entry of a .miz. */
function missionText(path) {
  const zip = readFileSync(path);
  let at = zip.readUInt32LE(zip.lastIndexOf('PK\x05\x06', undefined, 'latin1') + 16);
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const [nameLength, extra, comment] = [28, 30, 32].map((offset) => zip.readUInt16LE(at + offset));
    if (zip.toString('latin1', at + 46, at + 46 + nameLength) === 'mission') {
      const local = zip.readUInt32LE(at + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const packed = zip.subarray(start, start + zip.readUInt32LE(at + 20));
      return (zip.readUInt16LE(at + 10) ? inflateRawSync(packed) : packed).toString('utf8');
    }
    at += 46 + nameLength + extra + comment;
  }
  return '';
}

/** The ways that DCS found itself and stored: lists of points at most 800 m apart. */
function storedWays(text) {
  const ways = [];
  for (const [, spans] of text.matchAll(/\["spans"\] = \n(.*?)-- end of \["spans"\]/gs)) {
    let way = [];
    for (const [, first, a, second, b] of spans.matchAll(/\["([xy])"\] = (-?[\d.]+),\s*\["([xy])"\] = (-?[\d.]+)/g)) {
      const point = { [first]: Number(a), [second]: Number(b) };
      const last = way.at(-1);
      if (last && Math.hypot(last.x - point.x, last.y - point.y) > 800) {
        ways.push(way);
        way = [];
      }
      way.push(point);
    }
    ways.push(way);
  }
  return ways.filter((way) => way.length > 3);
}

test('the ways stored by DCS lie on our roads where all of them are known', { skip: !directory }, async (t) => {
  const index = JSON.parse(new TextDecoder().decode(bytesOf('data/terrain/index.json')));
  const terrain = await openTerrain(bytesOf(`data/terrain/${index.Syria.file}`));
  const seen = new Set();
  let metres = 0;
  let close = 0;
  for (const path of filesUnder(directory, '.miz')) {
    const text = missionText(path);
    if (!/\["theatre"\] = "Syria"/.test(text)) continue;
    for (const way of storedWays(text)) {
      for (let i = 1; i < way.length; i++) {
        const [p, q] = [way[i - 1], way[i]];
        const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        const key = `${middle.x.toFixed()} ${middle.y.toFixed()}`;
        const length = Math.hypot(p.x - q.x, p.y - q.y);
        if (length < 1 || seen.has(key) || terrain.roads.coverage(middle) !== 'fine') continue;
        seen.add(key);
        metres += length;
        if (terrain.roads.nearest(middle, 10)) close += length;
      }
    }
  }
  if (!metres) return t.skip('no stored way in a fine zone');
  t.diagnostic(`${(metres / 1000).toFixed(1)} km, ${((100 * close) / metres).toFixed(1)} % within 10 m of our roads`);
  assert.ok(close / metres > 0.97);
});
