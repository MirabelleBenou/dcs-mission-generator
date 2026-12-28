/** What comes in from a Ready Room: the address, the context, the squadrons, the sessions to come. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inMissionPlan, isInReadyRoom, isSame, readAddress } from '../../../src/ready-room/address.js';
import { arrivalAt } from '../../../src/ready-room/arrival.js';
import { daysAround, readContext, readSessions } from '../../../src/ready-room/context.js';
import { callsignsFor, freeName, readWing, wingLiveries } from '../../../src/ready-room/wing.js';
import { EVENT, EXAMPLE, SESSION } from './contract.js';

const { event_id: ID, occ_date: DAY } = SESSION;
const at = (search, hash = '') => readAddress({ pathname: '/outils/mission-generator/', search, hash });

test('only a page that a Ready Room serves is in a Ready Room', () => {
  const place = (protocol, pathname) => isInReadyRoom({ protocol, pathname });
  assert.equal(place('https:', '/outils/mission-generator/'), true);
  assert.equal(place('http:', '/outils/mission-generator'), true);
  assert.equal(place('https:', '/outils/mission-generator/index.html'), true);
  assert.equal(place('file:', '/outils/mission-generator/'), false);
  assert.equal(place('https:', '/dcs-mission-generator/'), false);
  assert.equal(place('https:', '/outils/mission-generator-old/'), false);
});

test('the address gives its session and keeps the rest to the letter', () => {
  assert.equal(at('?lang=en'), null);
  assert.deepEqual(at(`?event=${ID}&occ=${DAY}`), { asked: SESSION, isWrong: false, rest: '/outils/mission-generator/' });
  assert.equal(at(`?a=%20b+c&event=${ID}&x&occ=${DAY}`, '#rp').rest, '/outils/mission-generator/?a=%20b+c&x#rp');
});

test('a session that cannot be is never asked for, and a shared work goes first', () => {
  for (const search of [`?event=${ID}`, `?occ=${DAY}`, `?event=../../me&occ=${DAY}`, `?event=${ID}&occ=6 janvier`]) {
    assert.deepEqual(at(search), { asked: null, isWrong: true, rest: '/outils/mission-generator/' }, search);
  }
  assert.deepEqual(at(`?partage=9&event=${ID}&occ=${DAY}`), { asked: null, isWrong: false, rest: '/outils/mission-generator/?partage=9' });
});

test('a session is the same by its two names; the address of a deposit cannot say more than its name', () => {
  assert.equal(isSame(SESSION, { ...EVENT, event_id: ID.toUpperCase() }), true);
  assert.equal(isSame(SESSION, { ...SESSION, occ_date: '2027-01-13' }), false);
  assert.equal(isSame(SESSION, null), false);
  assert.equal(inMissionPlan('a&b=c'), '/outils/mission-plan/?partage=a%26b%3Dc');
});

test('the example of the contract is read to its last field', () => {
  assert.deepEqual(readContext(EXAMPLE, SESSION), {
    event: EVENT, title: 'Fulda, deuxième soir', type: 'mission', durationMin: 120, theatre: 'GermanyCW', mapName: 'Germany (Cold War)',
    pilots: [
      { name: 'Pilote 1', isComing: true, isMe: true, squadron: { designation: 'ALPHA-1', callsign: 'Exemple' }, types: ['Mi-24P'] },
      { name: 'Pilote 2', isComing: false, isMe: false, squadron: null, types: [] },
    ],
    myWork: { id: 'd1', name: 'Fulda', at: '2027-01-02T18:12:00+00:00' }, mayHandIn: true, takesMissions: false,
  });
});

test('every field that may be empty can be, and one that is not known changes nothing', () => {
  const bare = { ...EXAMPLE, duree_min: null, theatre: null, map_name: null, mon_travail: null, inscrits: [], peut_deposer: false };
  const said = readContext({ ...bare, salon: { a: 1 }, inscrits: [{ ...EXAMPLE.inscrits[0], grade: 'x', escadrille: { callsign: null } }] },
    SESSION);
  assert.deepEqual([said.durationMin, said.theatre, said.mapName, said.myWork, said.mayHandIn], [null, null, null, null, false]);
  assert.deepEqual(said.pilots[0].squadron, { designation: '', callsign: '' });
  assert.deepEqual(readContext(bare, SESSION).pilots, []);
});

test('what is not a context, or has no name or no hour, is not taken for one', () => {
  for (const value of [null, [], 'x', {}, { ...EXAMPLE, format: 'dcs-mission-context-v2' }, { ...EXAMPLE, titre: ' ' },
    { ...EXAMPLE, debut: null }, { ...EXAMPLE, debut: '2027-01-06T27:00:00Z' }]) {
    assert.equal(readContext(value, SESSION), null);
  }
});

test('a field of the wrong kind is worth nothing said, and does not take the rest with it', () => {
  const said = readContext({ ...EXAMPLE, duree_min: '120', theatre: 5, inscrits: [null, { nom: 'A' }, { nom: 'B', etat: 'absent' },
    { nom: 'C', etat: 'present', types: 'Mi-24P', escadrille: 'x' }], mon_travail: { nom: 'sans id' }, peut_deposer: 'oui',
    peut_deposer_mission: 1 }, SESSION);
  assert.deepEqual([said.durationMin, said.theatre, said.myWork, said.mayHandIn, said.takesMissions], [null, null, null, false, false]);
  assert.deepEqual(said.pilots, [{ name: 'C', isComing: true, isMe: false, squadron: null, types: [] }]);
  assert.equal(said.title, 'Fulda, deuxième soir');
});

test('a hostile title goes along to the letter, and the mission has it on one line', () => {
  const titre = '<img src=x onerror=alert(1)>\n\u0007fin', said = readContext({ ...EXAMPLE, titre }, SESSION);
  assert.equal(said.event.titre, titre);
  assert.equal(said.title, '<img src=x onerror=alert(1)> fin');
  assert.equal(readContext({ ...EXAMPLE, titre: '🚁'.repeat(200) }, SESSION).event.titre, '🚁'.repeat(120), 'no face is cut in two');
});

test('the .miz is only taken by a Ready Room that says so in so many words', () => {
  assert.equal(readContext({ ...EXAMPLE, peut_deposer_mission: true }, SESSION).takesMissions, true);
});

test('another mission is chosen among those to come where the user is coming', () => {
  const now = Date.parse('2027-01-06T12:00:00Z');
  const one = (title, start_at_utc, more = {}) => ({ ...SESSION, title, start_at_utc, my_state: 'present', type: 'mission', ...more });
  const list = [one('Loin', '2027-02-01T20:00:00+00:00'), one('Ce soir', '2027-01-06T20:00:00+00:00'),
    one('Commencée', '2027-01-06T01:00:00+00:00'), one('Finie', '2027-01-05T20:00:00+00:00'),
    one('Peut-être', '2027-01-07T20:00:00+00:00', { my_state: 'maybe' }),
    one('Sans réponse', '2027-01-07T20:00:00+00:00', { my_state: null }),
    one('Sans jour', '2027-01-07T20:00:00+00:00', { occ_date: null }), null];
  assert.deepEqual(readSessions(list, now).map(({ titre }) => titre), ['Commencée', 'Ce soir', 'Loin']);
  assert.deepEqual(readSessions({ detail: 'non' }, now), []);
  const { from, to } = daysAround(now);
  assert.equal(from, '2027-01-05');
  assert.ok((Date.parse(to) - Date.parse(from)) / 864e5 <= 120, 'the Ready Room answers for 120 days at most');
});

const WING = { configSchemaVersion: 1, managedBy: 'Ready Room', wing: { id: 'x', logo: 'data:…' },
  squadrons: [{ id: 'a', name: 'Alpha', nickname: null, callsign: 'Exemple', aircraft: ['Mi-24P', 'Mi-8MT'], logo: 'data:…' },
    { id: 'b', name: 'Bravo', callsign: null, aircraft: ['Mi-24P'] },
    { id: 'c', name: 'Charlie', callsign: 'Autre', aircraft: ['F-16C_50'] }],
  liveries: [{ name: 'Rouge', aircraft: ['Mi-24P'] }, { name: 'Bleue', aircraft: ['Mi-24P', 'Mi-8MT'] }],
  defaultLiveries: { 'Mi-24P': 'bleue' } };

test('the squadrons give their callsigns and their liveries to the aircraft they fly, the usual livery first', () => {
  const wing = readWing(WING);
  assert.deepEqual(callsignsFor(wing, 'Mi-24P'), ['Exemple']);
  assert.deepEqual(wingLiveries(wing, 'Mi-24P'), ['bleue', 'Rouge']);
  assert.deepEqual(wingLiveries(wing, 'Mi-8MT'), ['Bleue']);
  assert.deepEqual([callsignsFor(wing, 'UH-1H'), wingLiveries(wing, 'constructor'), wingLiveries(null, 'Mi-24P')], [[], [], []]);
  assert.equal(JSON.stringify(wing).includes('data:'), false, 'the pictures are left there');
  assert.equal(freeName('Exemple', ['exemple 1', 'Exemple 3']), 'Exemple 2');
});

test('a strange answer in the place of the squadrons gives none', () => {
  for (const value of [null, 'x', { squadrons: 'x', liveries: [null, { name: 3 }], defaultLiveries: { 'Mi-24P': 4 } }]) {
    assert.deepEqual(readWing(value), { squadrons: [], liveries: [], usual: {} });
  }
});

test('nothing in progress: nothing is asked; a work in progress is never replaced without a question', () => {
  const other = { ...SESSION, occ_date: '2027-01-13' }, kept = [{ id: 'k1', event: null }, { id: 'k2', event: EVENT }];
  const myWork = { id: 'd1' };
  const choices = here => arrivalAt(SESSION, { open: null, kept: [], myWork: null, ...here }).choices;
  assert.deepEqual(choices({}), []);
  assert.deepEqual(choices({ kept: [{ id: 'old' }] }), [], 'one that an earlier version kept is for nothing');
  assert.deepEqual(choices({ open: { event: EVENT }, myWork, kept }), [], 'it is the mission of this session already');
  assert.deepEqual(choices({ open: { event: null } }), ['attach', 'new']);
  assert.deepEqual(choices({ open: { event: other } }), ['attach', 'new']);
  assert.deepEqual(choices({ myWork }), ['missionPlan', 'new'], 'what was handed in comes first');
  assert.deepEqual(choices({ open: { event: null }, kept, myWork }), ['missionPlan', 'resume', 'attach', 'new']);
  assert.equal(arrivalAt(SESSION, { open: null, kept, myWork: null }).resumed.id, 'k2');
});
