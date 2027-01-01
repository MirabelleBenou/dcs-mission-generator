/** The notes of whoever runs the mission: they say what the players must not read, and are in no file. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { loadTables } from '../../../src/core/tables.js';
import { groups } from '../../../src/core/views.js';
import { createApp } from '../../../src/ui/app.js';
import { missionToGive } from '../../../src/ui/finish.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { sheetOf, sheetText } from '../../../src/ui/panels/briefing/sheet.js';
import { outputsOf } from '../export/checks.js';
import { draw } from '../../../src/engine/draw.js';
import { flatland } from '../engine/flatland.js';
import { apply, blank, orderWith } from '../engine/mission_kit.js';
import { GOAL, PLACES, strike } from '../export/missions.js';

const tables = loadTables();
before(() => useLanguage('fr', JSON.parse(fs.readFileSync('src/i18n/fr.json', 'utf8'))));

function page() {
  const m = strike({ title: 'NORD' }), near = (north, east) => ({ x: GOAL.x + north, y: GOAL.y + east });
  m.vehicles('red', near(5000, 5000), ['Strela-10M3'], { name: 'Zorro' });
  m.vehicles('red', near(-6000, 5000), ['T-55', 'T-55'], { name: 'Lost', late: true });
  const app = createApp();
  app.openMission(createStore(m.state, { terrain: PLACES, tables }));
  const idOf = name => groups(app.store.state).find(group => group.name === name).id;
  const does = (op, input) => assert.ok(app.store.run(op, input).ok, op);
  return { app, idOf, does };
}
const linesOf = (app, i) => sheetOf(app)[i].lines.map(line => line.replaceAll('\u00a0', ' '));
const [ALONE, COMMANDS, UNSURE] = [0, 1, 2];

test('it says what plays by itself, the radio commands with their side, and what nobody has seen', () => {
  const { app, idOf, does } = page();
  does('add_trigger', { recipe: 'ambush', values: { groupId: idOf('Zorro'), distanceM: 3000 } });
  does('add_trigger', { recipe: 'radioCommand', values: { menuText: 'Demander le fumigène', at: { kind: 'group', id: idOf('Friends') } } });
  does('add_trigger', { recipe: 'endMission', values: { target: { kind: 'group', id: idOf('Zebra') }, text: 'Fini.' } });
  does('add_file', { name: 'mist.lua', text: 'x = 1' });
  const alone = linesOf(app, ALONE);
  assert.match(alone[0], /garde le silence et se réveille quand un joueur arrive à moins de 3 km\./);
  assert.ok(alone.includes('Au départ, le script mist.lua se charge.') && alone.length === 3, 'and not the radio command');
  assert.match(linesOf(app, COMMANDS).join(), /^Ajouter au menu radio « Demander le fumigène », .* \(camp bleu\)$/);
  const unsure = linesOf(app, UNSURE);
  assert.ok(unsure.includes('« La fin de la mission » : jamais vu jouer dans DCS.'));
  assert.ok(unsure.some(line => /attend un déclencheur, et aucun ne l’appelle/.test(line)), unsure.join('\n'));
  assert.equal(new Set(unsure).size, unsure.length);
});

test('a mission that does nothing by itself says so', () => {
  const { app } = page();
  assert.deepEqual([linesOf(app, ALONE), linesOf(app, COMMANDS)], [['Rien.'], ['Rien.']]);
});

test('nothing of it is in what is given', () => {
  const { app, idOf, does } = page();
  does('add_trigger', { recipe: 'ambush', values: { groupId: idOf('Zorro'), distanceM: 3000 } });
  const lines = sheetOf(app).flatMap(({ lines: all }) => all).filter(line => line.length > 20);
  assert.ok(lines.length > 2 && sheetText(app).startsWith('Fiche du responsable'));
  const { state } = missionToGive(app);
  const given = JSON.stringify([...outputsOf(state, { intel: 'exact' }), Object.values(state.docs), state.meta]);
  for (const line of lines) assert.ok(!given.includes(line), line);
  // and no file is written with it
  for (const name of [...fs.readdirSync('src/export').map(file => `src/export/${file}`), 'src/ui/finish.js', 'src/ui/files.js'])
    assert.ok(!/sheet/i.test(fs.readFileSync(name, 'utf8')), name);
});

test('of a close support, it says who will not hold, and that two forces wait for nobody', () => {
  const unsure = (changes) => {
    const order = orderWith({ genre: 'support', ...changes }), app = createApp();
    const state = apply(blank(), draw(order, { terrain: flatland, state: blank(), tables }).operations, flatland);
    app.openMission(createStore(state, { terrain: flatland, tables }));
    return linesOf(app, UNSURE).join('\n').replaceAll('\u202f', ' ');
  };
  const [weaker, stronger] = [['large', 'small'], ['small', 'large']].map(([enemy, friends]) => unsure({ forces: { enemy, friends } }));
  assert.match(weaker, /nos troupes tiennent peu[^]*fois nos troupes : elles peuvent être perdues/);
  assert.doesNotMatch(stronger, /nos troupes tiennent peu/);
  assert.match(stronger, /Nos troupes pèsent [\d,]+ fois l’adversaire/);
  assert.match(unsure({ fight: { starts: 'atOnce' } }), /dès le début, sans attendre les vols/);
  assert.doesNotMatch(weaker, /dès le début/);
});
