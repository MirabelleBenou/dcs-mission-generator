/** The names of the files that the page gives. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datedName, fileName } from '../../../src/ui/files.js';

const at = (...hour) => new Date(2026, 11, 28, ...hour);
const named = (title, opened = '', date = at(7, 45)) => datedName({ title, opened }, date);

test('a mission made here is given by its name, then the day and the hour', () => {
  assert.equal(named('Tonnerre lointain'), 'Tonnerre_lointain_2026-12-28_0745');
  assert.equal(named('Pont / nuit : 2'), 'Pont_nuit_2_2026-12-28_0745');
  assert.equal(named(''), 'mission_2026-12-28_0745');
  assert.notEqual(named('Tonnerre lointain'), named('Tonnerre lointain', '', at(7, 46)));
  assert.equal(named('A', '', new Date(2027, 0, 3, 0, 5)), 'A_2027-01-03_0005');
});

test('a file that was opened keeps its name, and never gets a second hour behind the first', () => {
  assert.equal(named('Autre titre', 'Ma mission v3'), 'Ma mission v3_2026-12-28_0745');
  const once = named('Tonnerre lointain');
  assert.equal(named('Autre titre', once, at(9, 5)), 'Tonnerre_lointain_2026-12-28_0905');
  for (const copy of [`${once} (1)`, `${once}(2)`]) assert.equal(named('', copy, at(9, 5)), 'Tonnerre_lointain_2026-12-28_0905');
  assert.equal(named('', 'CAP_2026-12-28'), 'CAP_2026-12-28_2026-12-28_0745', 'a day that is not ours stays');
});

test('a long name is cut, not its day and its hour', () => {
  assert.match(named('é'.repeat(300)), /^é{80}_2026-12-28_0745$/);
  assert.match(named('', 'x'.repeat(300)), /_2026-12-28_0745$/);
  assert.equal(fileName(' .. ', 'vol'), 'vol');
});
