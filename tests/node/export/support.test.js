/** What the briefing, the files and the maps of a side say of its radar aircraft and its tankers; the other side knows nothing of them. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { supportInput } from '../../../src/core/support-place.js';
import { loadTables } from '../../../src/core/tables.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { drawingsOf } from '../../../src/export/f10.js';
import { exportLayers } from '../../../src/export/layers.js';
import { mapPicture } from '../../../src/export/map_picture.js';
import { exportPackage } from '../../../src/export/packages.js';
import { LANGUAGES } from '../../../src/export/words.js';
import { exportWork } from '../../../src/export/work.js';
import { smallMission } from '../core/helpers.js';
import { assertSound } from './checks.js';

const tables = loadTables();
const FROM = { x: 50000, y: 0 };
/** The mission with a tanker and a radar aircraft of ours, and none that was there. */
async function supported() {
  let state = await smallMission();
  const does = (name, input) => {
    const result = runOperation({ state, terrain: null, tables }, name, input);
    ({ state } = result);
    return result;
  };
  does('delete_objects', { refs: [{ kind: 'group', id: 12 }] });
  const put = (kind, more) => does('add_support', supportInput({ state, tables, terrain: null }, { side: 'blue', kind, from: FROM,
    to: { x: 50000, y: 60000 }, ...more })).groupId;
  const tanker = put('tanker', { callsign: 'Texaco1' }), radar = put('awacs', { callsign: 'Overlord1' });
  does('add_escort', { groupId: radar, name: 'Shield' });
  return { state, tanker, radar };
}
const plain = (text) => text.replace(/[\u00a0\u202f]/g, ' ');
const linesOf = ({ sections }, id) => (sections.find((section) => section.id === id)?.lines ?? []).map(({ text }) => plain(text));

test('« Qui fait quoi » says who serves whom, where, how high and how fast; the frequencies, how to find them', async () => {
  const { state } = await supported(), told = writeBriefing(state, { lang: 'fr', side: 'blue' });
  const [tanker, radar] = linesOf(told, 'team').slice(-2);
  assert.match(tanker, /^Texaco 1 \(KC-135\) ravitaille en vol, à la perche\. Circuit de 60 km, cap 090 puis 270, de \S.+ à .+, à 6 700 m/);
  assert.match(tanker, /et 285 nœuds indiqués\.$/);
  assert.match(radar, /^Overlord 1 \(E-3A\) surveille le ciel au radar\. .+ Escorte : Shield\.$/);
  const frequencies = linesOf(told, 'frequencies');
  assert.ok(frequencies.includes('Texaco 1, ravitailleur : 270,000 MHz AM, TACAN 51Y TEX.'), frequencies.join('\n'));
  assert.ok(frequencies.includes('Overlord 1, radar volant : 271,000 MHz AM.'));
  assert.doesNotMatch(linesOf(told, 'execution').join('\n'), /ravitaille|surveille/, 'it is told once');
});

test('the texts are sound in every language, and the other side reads nothing of them', async () => {
  const { state } = await supported();
  for (const lang of LANGUAGES) {
    assertSound(writeBriefing(state, { lang, side: 'blue' }), lang);
    const read = writeBriefing(state, { lang, side: 'red' });
    assertSound(read, lang);
    assert.doesNotMatch(JSON.stringify(read), /Texaco|Overlord|KC-135|E-3A|51Y/);
    // whoever is told everything is told of an aircraft, and not of how its own side finds it
    assert.doesNotMatch(JSON.stringify(writeBriefing(state, { lang, side: 'red', intel: 'exact' })), /51Y|270[.,]000/);
  }
  for (const made of [exportPackage, exportLayers, exportWork]) {
    assert.doesNotMatch(JSON.stringify(made(state, { side: 'red', intel: 'known' }).file), /Texaco|Overlord|51Y/);
  }
});

test('the package and the work file have them, with their circuit as an orbit of the layer', async () => {
  const { state } = await supported(), { file } = exportPackage(state, { side: 'blue' });
  const [tanker, radar] = file.support;
  assert.deepEqual(
    [tanker.callsign, tanker.role, tanker.gives, tanker.frequency, tanker.modulation, tanker.altitudeM, tanker.indicatedKnots],
    ['Texaco 1', 'tanker', ['boom'], 270, 'AM', 6700, 285]);
  assert.deepEqual([tanker.tacan, radar.tacan], [{ channel: 51, band: 'Y', callsign: 'TEX' }, null]);
  assert.ok(Number.isFinite(tanker.circuit.from.lat) && Number.isFinite(tanker.circuit.to.lon));
  const { layers: [layer] } = exportLayers(state, { side: 'blue' }).file, orbits = layer.items.filter(({ type }) => type === 'orbit');
  assert.deepEqual(orbits.map(({ name }) => name), ['Texaco 1 270.000 51Y', 'Overlord 1 271.000']);
  const [{ points }] = drawingsOf(state.theatre, orbits[0]), y = points.map((point) => point.y);
  assert.ok(Math.min(...y) < 0 && Math.max(...y) > 60000 && Math.max(...y) < 80000, 'the orbit goes round the two ends');
  const { keys } = exportWork(state, { side: 'blue' }).file, { radioPlan } = JSON.parse(keys.briefing_state_v2);
  assert.ok(radioPlan.items.some(({ label, frequency }) =>
    plain(label) === 'Texaco 1, ravitailleur, TACAN 51Y TEX' && frequency === '270.000'));
});

test('the map of the briefing draws the circuit for its side alone', async () => {
  const { state } = await supported();
  assert.match(mapPicture(state, { side: 'blue' }) ?? '', /Texaco 1/);
  assert.doesNotMatch(mapPicture(state, { side: 'red' }) ?? '', /Texaco/);
});
