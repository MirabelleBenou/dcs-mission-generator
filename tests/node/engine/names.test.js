import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missionName } from '../../../src/engine/names.js';
import { createRandom } from '../../../src/engine/random.js';

const MOMENTS = { fr: /DU MATIN|DE PLEIN JOUR|DU SOIR|DE NUIT/, en: /MORNING|DAYLIGHT|EVENING|NIGHT/ };
const namesAt = (hour) => Array.from({ length: 200 }, (_, i) => missionName(createRandom('title', i), hour * 3600));

test('a title that names a moment of the day names that of the mission', () => {
  const cases = [[1, 'DE NUIT', 'NIGHT'], [6, 'DU MATIN', 'MORNING'], [14, 'DE PLEIN JOUR', 'DAYLIGHT'], [19, 'DU SOIR', 'EVENING'],
    [22, 'DE NUIT', 'NIGHT']];
  for (const [hour, fr, en] of cases) {
    const names = namesAt(hour), said = names.filter((name) => MOMENTS.fr.test(name.fr));
    assert.ok(said.length > 10 && said.length < 100, `${said.length} titles of 200 name one`);
    assert.ok(said.every((name) => name.fr.endsWith(fr) && name.en.startsWith(en)), `${hour}: ${said[0].fr}`);
    assert.deepEqual(names.filter((name) => MOMENTS.en.test(name.en)), said, 'the same in both languages');
  }
});

test('the hour changes nothing of the other titles', () => {
  const [night, morning] = [namesAt(1), namesAt(6)];
  assert.ok(night.every((name, i) => MOMENTS.fr.test(name.fr) || name.fr === morning[i].fr));
});
