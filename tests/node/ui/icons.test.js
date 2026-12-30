import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { iconNames } from '../../../src/ui/dom.js';

const root = new URL('../../../src/', import.meta.url);

test('every icon named in the code is in the table', () => {
  const known = new Set(iconNames());
  for (const file of readdirSync(root, { recursive: true }).filter(name => name.endsWith('.js'))) {
    const source = readFileSync(new URL(file, root), 'utf8');
    for (const [, value, call] of source.matchAll(/\bicon: ([^,}\n]*)|\bicon\(('\w+')\)/g)) {
      for (const name of (value ?? call).match(/'\w+'/g) ?? []) assert.ok(known.has(name.slice(1, -1)), `${file}: no icon ${name}`);
    }
  }
});

/** The pictures that a table of a file gives, by name. */
function picturesOf(file, table) {
  const source = readFileSync(new URL(file, root), 'utf8');
  const [, content] = new RegExp(`const ${table} = \\{([^}]*)\\}`).exec(source);
  return Object.fromEntries([...content.matchAll(/(\w+): '(\w+)'/g)].map(([, name, picture]) => [name, picture]));
}

test('one icon, one meaning: a kind of mission has a picture that no tool, no tab and no button has', () => {
  const genres = picturesOf('ui/panels/order_form.js', 'PICTURES'), roles = picturesOf('ui/panels/timeline.js', 'ROLE_ICONS');
  assert.equal(new Set(Object.values(genres)).size, 5);
  assert.deepEqual([roles.strike, roles.support, roles.sead], [genres.strike, genres.support, genres.airDefence], 'the same thing to do');
  const taken = new Set([...Object.values(genres), ...Object.values(picturesOf('ui/panels/order_flights.js', 'PICTURES'))]);
  taken.delete('flight');                                    // a flight alone is a flight
  for (const file of readdirSync(root, { recursive: true }).filter(name => name.endsWith('.js'))) {
    const source = readFileSync(new URL(file, root), 'utf8');
    for (const [, name] of source.matchAll(/\bicon: '(\w+)'/g)) {
      assert.ok(!taken.has(name) || (name === 'training' && /training\.js$/.test(file)), `${file}: ${name} is that of a kind of mission`);
    }
  }
});

test('no icon of the table is left without a use', () => {
  const sources = readdirSync(root, { recursive: true }).filter(name => name.endsWith('.js') && !name.endsWith('ui/dom.js'))
    .map(name => readFileSync(new URL(name, root), 'utf8')).join('\n');
  assert.deepEqual(iconNames().filter(name => !sources.includes(`'${name}'`)), []);
});
