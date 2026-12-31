import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { writeBriefing } from '../../../src/export/briefing.js';
import { LEVELS } from '../../../src/export/picture.js';
import { LANGUAGES } from '../../../src/export/words.js';
import { FAULTS, FRENCH_FAULTS, assertSound } from './checks.js';
import { GOAL, HOME, Mission, PLACES, addSecrets, fogOf, randomMission, strike, tables } from './missions.js';

const MISSIONS = 300;
test('the faults that we look for are found', () => {
  const wrong = ['à le Caire', 'De les Milles', 'à 3 km de Alep', 'd’Batroun', 'au l’est', 'de  Homs', 'Portée: 3 km', '1 chars'];
  for (const text of wrong) assert.ok([...FAULTS, ...FRENCH_FAULTS].some((fault) => fault.test(text)), text);
});

const plain = ({ sections }) =>
  sections.map(({ title, lines }) => [title, ...lines.map((line) => line.text.replaceAll('\u00a0', ' '))].join('\n')).join('\n\n');
const linesOf = (briefing, id) => briefing.sections.find((s) => s.id === id).lines.map((line) => line.text.replaceAll('\u00a0', ' '));

test('no briefing has a hole, a wrong contraction or a double space, in any language, at any level', () => {
  for (let n = 0; n < MISSIONS; n++) {
    const { state } = randomMission(n);
    for (const lang of LANGUAGES)
      for (const intel of LEVELS) assertSound(writeBriefing(state, { lang, intel, terrain: PLACES }), `mission ${n}`);
  }
});

test('the columns of the threats say what the sentence says, and nothing more', () => {
  const seen = { none: 0, known: 0, exact: 0 };
  for (let n = 0; n < MISSIONS; n++) {
    const { state } = randomMission(n);
    for (const lang of LANGUAGES)
      for (const intel of LEVELS)
        for (const { written, threats = [] } of writeBriefing(state, { lang, intel, terrain: PLACES }).sections.flatMap((s) => s.lines))
          for (const { label, range, place, bearing } of threats) {
            seen[intel] += 1;
            const reach = /\d\S*\s\S+$/.exec(range)?.[0] ?? '';           // « voit à 60 km »: the distance is what is told
            const said = written.toLowerCase();
            for (const text of [label, reach, place, bearing]) assert.ok(said.includes(text.toLowerCase()), `${text}: ${written}`);
          }
  }
  assert.ok(seen.none === 0 && seen.known > 100 && seen.exact > 100, JSON.stringify(seen));
});

test('the two languages have the same sentences', () => {
  const [fr, en] = LANGUAGES.map((lang) => JSON.parse(fs.readFileSync(`src/export/briefing_${lang}.json`, 'utf8')));
  const paths = (value, path = '') =>
    typeof value === 'object' ? Object.entries(value).flatMap(([key, inside]) => paths(inside, `${path}/${key}`)) : [path];
  assert.deepEqual(paths(fr).sort(), paths(en).sort());
  for (const role of [...tables.templates.templates, ...tables.templates.sites].map((t) => t.role))
    assert.ok(fr.things[role] || /^sam/.test(role), `no word for the templates of the role ${role}`);
});

test('a strike reads like this in French', () => {
  assert.equal(
    plain(writeBriefing(addSecrets(strike()).state)),
    `Contexte
Syrie, 14 mai 1986. La mission commence à 5 h 30, heure locale.

Situation
L’adversaire tient un dépôt de carburant à 52 km au sud-est de Taftanaz.
Force amie à 11 km à l’ouest de l’objectif, en 37S CV 344 549 : 2 chars et 1 véhicule blindé.

Ennemi
Site SA-8 à 3 km au nord-est de l’objectif, en 37S CV 47 59. Portée : 10 km.
Canons ZU-23 à moins de 1 km de l’objectif, en 37S CV 45 57. Portée : 2,5 km.
Radar de veille P-19 à 12 km au sud-est de l’objectif, en 37S CV 53 48. Il voit jusqu’à 160 km.
Patrouilles, embuscades et renforts ne sont pas renseignés.

Objectif
Détruire le dépôt de carburant, en 37S CV 45 57.
Les positions adverses sont données au kilomètre près.
Sur place : 2 installations.

Exécution
HIND 1 et HIND 2 : départ de Taftanaz, cap 101°, par WP1 et IP.
Depuis IP, à 11 km au nord-ouest de l’objectif : attaque au cap 143°.
Retour à Taftanaz par WP4. Route : 122 km.
DCS place des lignes électriques que cette page ne connaît pas : à basse hauteur, regardez les pylônes.

Vols
HIND 1 : 2 Mi-24P, au parking de Taftanaz, places 17 et 18, moteurs coupés.
HIND 2 : 2 Mi-24P, au parking de Taftanaz, places 19 et 20, moteurs coupés.

Météo
Ciel clair.
Vent nul à 10 m, au niveau de la mer.
Température : 20 °C. QNH : 1013 hPa, soit 760 mmHg.

Horaires
Début de la mission : 5 h 30, heure locale.
HIND 1 et HIND 2 : IP à 5 h 44, objectif à 5 h 47 et arrivée à 6 h 10.
Ces heures ne comptent pas la mise en route.

Fréquences
HIND 1 : 251,000 MHz AM.
HIND 2 : 251,000 MHz AM.`,
  );
});

test('and like this in English', () => {
  const briefing = writeBriefing(strike({ title: 'RED WIND' }).state, { lang: 'en' });
  assert.equal(briefing.title, 'RED WIND');
  assert.deepEqual(linesOf(briefing, 'context'), ['Syria, 14 May 1986. The mission starts at 05:30, local time.']);
  assert.deepEqual(linesOf(briefing, 'situation'), [
    'The enemy holds a fuel depot 52 km south-east of Taftanaz.',
    'Friendly force 11 km west of the objective, at 37S CV 344 549: 2 tanks and 1 armoured vehicle.',
  ]);
  assert.deepEqual(linesOf(briefing, 'execution'), [
    'HIND 1 and HIND 2: take-off from Taftanaz, heading 101°, via WP1 and IP.',
    'From IP, 11 km north-west of the objective: attack on heading 143°.',
    'Back to Taftanaz via WP4. Route: 122 km.',
    'DCS has power lines that this page does not know: down low, watch for the pylons.',
  ]);
});

test('without an objective, nothing is made up', () => {
  const m = new Mission({ title: '' });
  const briefing = writeBriefing(m.state);
  assert.equal(briefing.title, 'Mission sans titre');
  assert.deepEqual(linesOf(briefing, 'situation'), ['La mission ne désigne aucun objectif.']);
  assert.deepEqual(linesOf(briefing, 'enemy')[0], 'Aucune défense antiaérienne fixe n’est signalée.');
  assert.deepEqual(linesOf(briefing, 'objective'), ['Aucun objectif n’est désigné.']);
  assert.deepEqual(linesOf(briefing, 'execution'), ['Les vols restent à créer dans Mission Plan.']);
  m.vehicles('red', GOAL, ['Osa 9A33 ln']);
  assert.equal(linesOf(writeBriefing(m.state), 'enemy')[0], 'Site SA-8, en 37S CV 45 57. Portée : 10 km.');
});

test('places take the right « de » and « à »', () => {
  const held = (x, y, options) => {
    const m = new Mission();
    m.objective({ group: m.building('red', { x, y }, 'Workshop A') });
    return linesOf(writeBriefing(m.state, { terrain: PLACES, ...options }), 'situation')[0];
  };
  assert.equal(held(126000, 142000), 'L’adversaire fait tourner une usine à 20 km à l’est d’Alep.');
  assert.equal(held(126000, 142000, { lang: 'en' }), 'The enemy is running a factory 20 km east of Aleppo.');
  assert.equal(held(80000, 160000), 'L’adversaire fait tourner une usine au Caire.');
  assert.equal(held(95000, 160000), 'L’adversaire fait tourner une usine à 15 km au nord du Caire.');
  assert.equal(held(25000, 140000), 'L’adversaire fait tourner une usine à 15 km au sud des Milles.');
  assert.match(held(78000, 128000), /de Homs\.$/, 'barracks are not a place that people know');
});

test('the context says the region by its nearest airfield, never the town beside the objective', () => {
  const airfields = [
    { id: 1, name: 'Aleppo', runways: [{}], x: GOAL.x + 30000, y: GOAL.y },
    { id: 2, name: 'HS02', runways: [], x: GOAL.x + 500, y: GOAL.y },
  ];
  const terrain = { towns: [{ name: 'Fairuzah', x: GOAL.x + 800, y: GOAL.y }], airfields },
    context = (state, lang) => linesOf(writeBriefing(state, { terrain, lang }), 'context')[0];
  assert.match(context(strike().state, 'fr'), /^Syrie, région d’Aleppo, 14 mai 1986\. /);
  assert.match(context(strike().state, 'en'), /^Syria, Aleppo area, 14 May 1986\. /);
  assert.match(context(new Mission().state, 'fr'), /^Syrie, 14 mai 1986\. /, 'without an objective, no region is meant');
});

test('an airfield that is struck, or that the objective stands on, is not the region that both sides read', () => {
  const airfields = [
    { id: 1, name: 'Al Qusayr', runways: [{}], x: GOAL.x + 900, y: GOAL.y },
    { id: 2, name: 'Hama', runways: [{}], x: GOAL.x + 40000, y: GOAL.y },
  ];
  const context = (m, options) => linesOf(writeBriefing(m.state, { terrain: { towns: [], airfields }, ...options }), 'context')[0];
  const runway = new Mission();
  runway.target({ kind: 'runway', ...GOAL, airfieldId: 1 });
  for (const intel of LEVELS) for (const m of [runway, strike()]) assert.match(context(m, { intel }), /^Syrie, région de Hama, /);
});

test('one of a kind is one, two are several', () => {
  const m = new Mission();
  m.objective({ group: m.vehicles('red', GOAL, ['T-55', 'BMP-2', 'BMP-2']) });
  assert.ok(linesOf(writeBriefing(m.state), 'objective').includes('Sur place : 1 char et 2 véhicules blindés.'));
});

test('a line can be corrected, for one language and, where it matters, one level', () => {
  const m = strike(),
    lineOf = (options, id, i) => writeBriefing(m.state, options).sections.find((s) => s.id === id).lines[i];
  const order = lineOf({}, 'objective', 0),
    sky = lineOf({}, 'weather', 0);
  m.corrected({ [order.key]: { text: 'Brûler le dépôt.', from: order.written }, [sky.key]: { text: 'Grand beau.', from: sky.written } });
  assert.deepEqual(lineOf({}, 'objective', 0), { ...order, text: 'Brûler le dépôt.', corrected: true });
  assert.equal(lineOf({ intel: 'exact' }, 'objective', 0).corrected, false);
  assert.equal(lineOf({ lang: 'en' }, 'objective', 0).corrected, false);
  assert.equal(lineOf({ intel: 'exact' }, 'weather', 0).text, 'Grand beau.');
  assert.equal(lineOf({ lang: 'en' }, 'weather', 0).text, 'Clear sky.');

  m.objective({ group: m.building('red', { x: GOAL.x + 9000, y: GOAL.y }, 'Workshop A') });
  const old = lineOf({}, 'objective', 0);
  assert.ok(old.stale && old.text === 'Brûler le dépôt.' && old.written.startsWith('Détruire l’usine'));
});

test('flights that leave together are told together, and each at its own hours', () => {
  const way = (slow) => [HOME, { x: 90000, y: 100000, name: 'IP', etaS: 600 * slow }, { ...GOAL, name: 'OBJ', etaS: 900 * slow }],
    m = new Mission();
  m.target({ kind: 'bridge', ...GOAL });
  m.flight('blue', 'HIND 1', 'Mi-24P', 2, way(1), { base: 38, land: null });
  m.flight('blue', 'HIP 1', 'Mi-8MT', 2, way(2), { base: 38, land: null });
  const briefing = writeBriefing(m.state);
  assert.equal(linesOf(briefing, 'execution').filter((line) => line.startsWith('HIND 1 et HIP 1')).length, 1);
  assert.deepEqual(linesOf(briefing, 'timings').slice(1, 3), [
    'HIND 1 : IP à 5 h 40 et objectif à 5 h 45.',
    'HIP 1 : IP à 5 h 50 et objectif à 6 h.',
  ]);
});

test('a fog that comes, changes or is left to DCS is said, with its hour when it has one', () => {
  const said = (changes, options) =>
    linesOf(writeBriefing(strike().weather(changes).state, options), 'weather').filter((line) => /brouillard|fog/i.test(line));
  const night = fogOf([[0, 6000, 300], [1800, 100, 300], [3600, 100, 300], [5400, 3000, 150], [7200, 0, 0]]);
  assert.deepEqual(said(night), [
    'Brouillard : visibilité 6 km, sur 300 m d’épaisseur.',
    'Vers 6 h, le brouillard s’épaissit : visibilité 100 m, sur 300 m d’épaisseur.',
    'Vers 7 h, le brouillard se lève : visibilité 3 km, sur 150 m d’épaisseur.',
    'Vers 7 h 30, le brouillard est parti.',
  ]);
  const later = fogOf([[0, 0, 0], [1800, 100, 300]]);
  assert.deepEqual(said(later), ['Vers 6 h, du brouillard : visibilité 100 m, sur 300 m d’épaisseur.']);
  assert.deepEqual(said(later, { lang: 'en' }), ['At about 06:00, fog: visibility 100 m, 300 m thick.']);
  assert.deepEqual(said({ ...later, atmosphere_type: 1 }), said(later), 'the sky that DCS makes does not hide it');
  assert.deepEqual(said({ fog2: { mode: 2 } }), ['Brouillard possible : DCS en fait selon le temps, sans heure connue.']);
  assert.deepEqual(said({ fog2: { mode: 1 }, enable_fog: true, fog: { visibility: 800, thickness: 100 } }), []);
});
