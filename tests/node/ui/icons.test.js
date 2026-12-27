import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { iconNames } from '../../../src/ui/dom.js';

const root = new URL('../../../src/', import.meta.url);

test('every icon named in the code is in the table', () => {
  const known = new Set(iconNames());
  for (const file of readdirSync(root, { recursive: true }).filter(name => name.endsWith('.js'))) {
    const source = readFileSync(new URL(file, root), 'utf8');
    for (const line of source.split('\n')) {
      const named = [...line.matchAll(/\bicon: ([^,}]*)|\bicon\(('\w+')\)/g)].flatMap(([, value, call]) => (value ?? call).match(/'\w+'/g) ?? []);
      for (const name of named) assert.ok(known.has(name.slice(1, -1)), `${file}: no icon ${name}`);
    }
  }
});
