/** The map of the briefing screen: what a side is told, and nothing that it is not; words that can be read. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withMeta } from '../../../src/core/state.js';
import { groups } from '../../../src/core/views.js';
import { MAP_KEY, dcsMaps } from '../../../src/export/in_dcs.js';
import { SIZE_PX, mapPicture } from '../../../src/export/map_picture.js';
import { toLatLon } from '../../../src/export/projection.js';
import { EVERYTHING, orderWith, play } from '../engine/mission_kit.js';
import { syria } from '../engine/syria.js';
import { GOAL, HOME, Mission, PLACES, ROUTE, addSecrets, defended, strike } from './missions.js';

const UNDO = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&amp;': '&' };
/** The words of a map, with the box that they fill at least: a letter is never narrower than this. */
const wordsOn = (svg) =>
  [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*?font-size="(\d+)"[^>]*>([^<]*)<\/text>/g)].map(([, x, y, size, text]) => {
    const wide = text.length * size * 0.45,
      isMiddle = !(Number(y) < 50 || Number(y) > 856);
    return { text: text.replace(/&\w+;/g, (sign) => UNDO[sign]), isMiddle, box: [x - wide / 2, y - size * 0.8, +x + wide / 2, +y] };
  });
const textsOn = (svg) => wordsOn(svg).map(({ text }) => text);
const GENRES = ['strike', 'support', 'interdiction', 'airDefence'];
const drawn = (genre, n) => {
  const flights = [
    { type: 'Mi-24P', count: 4 },
    { type: 'F-4E-45MC', count: 2 },
  ];
  return play(orderWith({ genre, seed: `MAP ${n}`, difficulty: 'hard', extras: EVERYTHING, players: { flights } }), syria).after;
};

test('it has the objective, the threats with their range, the ways, the bases and the towns that the side knows', () => {
  const m = strike({ title: 'NORD' }),
    svg = mapPicture(m.state, { terrain: { ...PLACES, airfields: [] } }),
    texts = textsOn(svg);
  for (const text of ['NORD', '14 mai 1986', 'OBJECTIF', 'SA-8 · 10 km', 'ZU-23 · 2,5 km', 'HIND 1, HIND 2', 'WP1', 'IP', 'WP4', 'Homs'])
    assert.ok(texts.includes(text), `${text}: ${texts}`);
  assert.ok(texts.includes('Positions adverses au kilomètre près.'));
  assert.ok(!texts.includes('SAA 7th Division'), 'a barracks is not a town');
  const english = textsOn(mapPicture(m.state, { lang: 'en' }));
  assert.ok(english.includes('OBJECTIVE') && english.includes('SA-8 · 10 km') && english.includes('14 May 1986'));
});

test('without an objective or a flight there is no map', () => {
  assert.equal(mapPicture(new Mission().state, {}), null);
  assert.ok(mapPicture(defended().state, {}), 'an objective is enough');
});

test('« known » is the same map with and without the secrets, and « none » says no threat, nor where the objective is', () => {
  const map = (m, intel) => mapPicture(m.state, { intel, terrain: PLACES });
  assert.equal(map(addSecrets(strike()), 'known'), map(strike(), 'known'));
  assert.equal(map(addSecrets(strike()), 'none'), map(strike(), 'none'));
  assert.notEqual(map(addSecrets(strike()), 'exact'), map(strike(), 'exact'));
  const none = map(strike(), 'none');
  assert.ok(textsOn(none).includes('L’objectif est dans le cercle.') && !textsOn(none).some((text) => / · /.test(text)));
  // the circle would be the same around any objective of this square of the map
  const [, x, y] = /<circle cx="([\d.]+)" cy="([\d.]+)" r="[\d.]+" fill="none"[^>]*stroke-dasharray/.exec(none);
  const start = /<path d="M([\d.]+) ([\d.]+)L/.exec(none).slice(1).map(Number),
    perM = Math.hypot(x - start[0], y - start[1]) / Math.hypot(GOAL.x - HOME.x, GOAL.y - HOME.y);
  const real = [start[0] + (GOAL.y - HOME.y) * perM, start[1] - (GOAL.x - HOME.x) * perM];
  assert.ok(Math.hypot(real[0] - x, real[1] - y) > 3, 'its middle is not the objective');
});

test('in the missions of the generator, no word covers another, none leaves the map, and none names the enemy', () => {
  for (const [n, genre] of GENRES.entries()) {
    const state = drawn(genre, n),
      enemy = groups(state).filter(({ side }) => side === 'red');
    for (const intel of ['known', 'none', 'exact']) {
      const svg = mapPicture(state, { intel, terrain: syria }),
        words = wordsOn(svg).filter(({ isMiddle }) => isMiddle);
      assert.doesNotMatch(svg, /undefined|NaN|null|Infinity/);
      for (const { name } of enemy) assert.ok(intel === 'exact' || !svg.includes(name), name);
      for (const { text, box } of words) {
        assert.ok(box[0] > 0 && box[1] > 50 && box[2] < SIZE_PX && box[3] < SIZE_PX - 44, `${genre}: ${text} leaves the map`);
        const covers = words.find(({ box: b }) => b !== box && b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]);
        assert.equal(covers?.text, undefined, `${genre}, ${intel}: ${text}`);
      }
    }
  }
});

const layer = (id, name) => {
  const item = { id, type: 'circle', name, showName: true, ...toLatLon('Syria', GOAL), radiusNm: 3, color: '#7030a0' };
  return { id, name, visible: true, source: { kind: 'drawn', file: '' }, items: [item] };
};

test('of the drawings, it has those that the side sees on its F10 map', () => {
  const drawings = ['ours', 'theirs', 'all', 'mine'].map((id) => layer(id, `Zone ${id}`)),
    state = withMeta(strike().state, { drawings, drawingsFor: { ours: 'blue', theirs: 'red', all: 'all', mine: 'nobody' } });
  const seen = (side) => textsOn(mapPicture(state, { side })).filter((text) => text.startsWith('Zone'));
  assert.deepEqual([seen('blue').sort(), seen('red').sort()], [['Zone all', 'Zone ours'], ['Zone all', 'Zone theirs']]);
});

test('what somebody typed cannot break the picture, and a long title is cut', () => {
  const title = '<script>"NORD" & Sud</script>',
    svg = mapPicture(strike({ title }).state, {});
  assert.ok(textsOn(svg).includes(title) && !svg.includes('<script'));
  const texts = textsOn(mapPicture(strike({ title: 'La très longue histoire '.repeat(6) }).state, {})),
    cut = texts.find((text) => text.startsWith('La très'));
  assert.ok(cut.length < 50 && cut.endsWith('…'), cut);
});

test('each side that plays has its own map, and only when it is wanted', () => {
  const m = strike();
  assert.deepEqual(dcsMaps(m.state, {}), { blue: null, red: null });
  const wanted = (state) => withMeta(state, { briefing: { [MAP_KEY]: { text: 'yes', from: '' } } }),
    alone = dcsMaps(wanted(m.state), {});
  assert.ok(alone.blue && alone.red === null);
  m.flight('red', 'HIND 3', 'Mi-24P', 2, ROUTE);
  const { blue, red } = dcsMaps(wanted(m.state), { lang: 'en' });
  assert.ok(textsOn(blue).includes('HIND 1, HIND 2') && !textsOn(blue).includes('HIND 3'));
  assert.ok(textsOn(red).includes('HIND 3') && !textsOn(red).some((text) => text.includes('HIND 1')));
});
