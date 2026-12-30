import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { sha256 } from '../../../src/ui/sha256.js';

test('the fingerprint is that of everybody else, whatever the length', async () => {
  for (const length of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 100003]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 31 + length) & 255);
    assert.equal(await sha256(bytes), createHash('sha256').update(bytes).digest('hex'), `${length} bytes`);
  }
});
