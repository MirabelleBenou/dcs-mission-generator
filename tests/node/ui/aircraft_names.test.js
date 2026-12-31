// No aircraft is shown under an identifier, and its type in DCS still finds it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadTables } from '../../../src/core/tables.js';
import { optionText } from '../../../src/ui/lists.js';
import { typeName } from '../../../src/ui/names.js';

const tables = loadTables();
const read = type => typeName(tables, tables.aircraft.types[type].helicopter ? 'helicopter' : 'plane', type);

test('an aircraft that no player flies has a readable name', () => {
  const names = { KC135MPRS: 'KC-135 MPRS', KC130: 'KC-130', 'IL-78M': 'Il-78M', A6E: 'A-6E', 'Mirage-F1CT': 'Mirage F1CT',
    CHAP_TigerUHT: 'Tiger UHT' };
  for (const [type, name] of Object.entries(names)) assert.equal(read(type), name);
  for (const type of Object.keys(tables.aircraft.types)) assert.doesNotMatch(read(type), /_|^CHAP|bl\.|Mirage-F1/, type);
});

test('the type of DCS stays in what is searched', () => {
  assert.match(optionText({ value: 'KC135MPRS', label: read('KC135MPRS'), group: '' }), /KC135MPRS/);
});
