import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTerrain } from '../../../src/terrain/terrain.js';
import { TEST_TERRAIN, bytesOf } from './helpers.js';

const whole = bytesOf(TEST_TERRAIN);
const fails = (bytes, code) => assert.rejects(openTerrain(bytes), { name: 'TerrainFileError', code });

function changed(at, value) {
  const bytes = whole.slice();
  bytes[at] = value ?? bytes[at] ^ 1;
  return bytes;
}

test('something else than a terrain file is named so', async () => {
  await fails(new Uint8Array(0), 'notATerrain');
  await fails(new TextEncoder().encode('<!doctype html><title>404</title>'), 'notATerrain');
});

test('a file cut short is named so, wherever it is cut', async () => {
  for (const length of [2, 10, 100, whole.length >> 1, whole.length - 1]) await fails(whole.slice(0, length), 'truncated');
});

test('a file of another version is named so', () => fails(changed(4, whole[4] + 1), 'otherVersion'));

test('one changed bit is seen, in the header and in every section', async () => {
  const headerLength = new DataView(whole.buffer).getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(whole.subarray(16, 16 + headerLength)));
  await fails(changed(16 + (headerLength >> 1)), 'damaged');
  let at = 16 + headerLength;
  for (const section of header.sections) {
    await fails(changed(at + (section.bytes >> 1)), 'damaged');
    at += section.bytes;
  }
  await fails(Uint8Array.of(...whole, 0), 'damaged');
});

test('bytes that do not start their buffer are read the same', async () => {
  const shifted = new Uint8Array(whole.length + 3);
  shifted.set(whole, 3);
  assert.equal((await openTerrain(shifted.subarray(3))).theatre, 'Syria');
});
