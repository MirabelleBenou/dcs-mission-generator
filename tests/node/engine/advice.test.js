/** The year advises: what its author chooses is flown, and DCS alone says no. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flightRole, mayHave } from '../../../src/core/roles.js';
import { assignment } from '../../../src/core/loadouts.js';
import { loadTables } from '../../../src/core/tables.js';
import { rescueTypes } from '../../../src/core/rescue.js';
import { recast } from '../../../src/ui/panels/cast.js';

const tables = loadTables();
const early = { type: 'F-4E-45MC', role: 'sead' };

test('a role whose weapons come later is kept, and flown with the first of them', () => {
  assert.equal(flightRole(early, 1965, tables), 'sead');
  const asked = { category: 'plane', ...early, year: 1965 };
  assert.equal(assignment(tables, asked).role, 'cap');
  const given = assignment(tables, { ...asked, anyYear: true });
  assert.equal(given.role, 'sead');
  assert.ok(given.loadout.from > 1965);
});

test('an AI aircraft that the author chose stays when the year changes; what DCS refuses does not', () => {
  const card = { type: 'F-16C_50', count: 2, role: 'cap', crew: 'ai', airfieldId: null };
  const at = year => ({ setting: { side: 'blue', year, genre: 'strike', seed: 1 }, flights: [card] });
  assert.equal(recast(at(2005), at(1970), tables)[0].type, 'F-16C_50');
  assert.equal(mayHave('A-10A', 'sead', 2005, tables), false);
});

test('a rescue helicopter of its camp comes first; one of a later year is for whoever names it', () => {
  assert.equal(rescueTypes(tables, 'Russia', 2008)[0], 'Ka-27');
  assert.equal(rescueTypes(tables, 'USSR', 1975)[0], 'Mi-8MT');
  assert.equal(rescueTypes(tables, 'USA', 2008)[0], 'UH-60A');
  assert.ok(!rescueTypes(tables, 'USSR', 1975).includes('Ka-27'));
  assert.ok(rescueTypes(tables, 'USSR', Infinity).includes('Ka-27'));
});

