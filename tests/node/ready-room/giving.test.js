/** What goes out to a Ready Room, and the seats that come out of who is coming. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientOf } from '../../../src/ready-room/client.js';
import { handIn, readMine, replacedBy } from '../../../src/ready-room/hand_in.js';
import { seatsFor, sessionFor } from '../../../src/ready-room/seats.js';
import { readWing } from '../../../src/ready-room/wing.js';
import { SESSION, pilot } from './contract.js';

const PLACE = `/api/events/${SESSION.event_id}/occurrences/${SESSION.occ_date}`;
/** A Ready Room that answers what it is told to: a status, a value, or a cut line. */
function roomThat(answer) {
  const asked = [];
  const client = clientOf(async (address, options) => {
    asked.push({ address, ...options });
    const { status = 200, value = {}, text } = answer(address, options) ?? {};
    if (status === 0) throw new TypeError('Failed to fetch');
    return new Response(text ?? JSON.stringify(value), { status });
  });
  return { client, asked };
}

test('each question goes to its place, with the cookie of the Ready Room and nothing kept', async () => {
  const { client, asked } = roomThat(() => ({ value: { id: 'n1' } })), piece = { kind: 'paquet', name: 'Vol 1 & 2', content: '{}' };
  await client.context(SESSION);
  await client.deposits(SESSION);
  await client.sessions('2027-01-05', '2027-03-06');
  await client.wing();
  assert.deepEqual(await client.add(SESSION, piece), { ok: true, value: { id: 'n1' } });
  await client.replace('d/1', piece);
  assert.deepEqual(asked.map(({ method = 'GET', address }) => `${method} ${address}`), [`GET ${PLACE}/contexte`, `GET ${PLACE}/depots`,
    'GET /api/events?from=2027-01-05&to=2027-03-06', 'GET /outils/wing-config.json',
    `POST ${PLACE}/depots?kind=paquet&nom=Vol+1+%26+2`, 'PUT /api/depots/d%2F1?nom=Vol+1+%26+2']);
  assert.ok(asked.every(({ credentials, cache }) => credentials === 'same-origin' && cache === 'no-store'));
  assert.equal(asked[4].headers['Content-Type'], 'application/json');
  await client.add(SESSION, { kind: 'mission', name: 'x', content: new Uint8Array(2) });
  assert.equal(asked.at(-1).headers['Content-Type'], 'application/octet-stream');
});

test('every refusal has a name, and none of them throws', async () => {
  const why = async answer => (await roomThat(() => answer).client.context(SESSION)).why;
  const statuses = [401, 403, 404, 409, 413, 422, 500, 0];
  assert.deepEqual(await Promise.all(statuses.map(status => why({ status }))),
    ['signedOut', 'forbidden', 'gone', 'full', 'tooBig', 'refused', 'other', 'offline']);
  assert.equal(await why({ text: '<!doctype html>' }), 'other', 'a page in the place of an answer');
});

const MINE = [{ id: 'w', kind: 'travail', nom: 'Fulda', le: '2027-01-02', mien: true },
  { id: 'p', kind: 'paquet', nom: 'Vol 1', mien: true },
  { id: 'q', kind: 'paquet', nom: 'Vol 2', mien: false }, { id: 'c', kind: 'calque', nom: 'Ailleurs', mien: true }, null];

test('a work takes the place of the other one, a package that of the same name; what others gave is never touched', () => {
  const mine = readMine({ depots: MINE, lecteur: true }), over = (kind, name, myWork) => replacedBy({ kind, name }, mine, myWork)?.id;
  assert.equal(over('travail', 'Autre nom'), 'w');
  assert.equal(over('paquet', 'Vol 1'), 'p');
  assert.equal(over('paquet', 'Vol 2'), undefined, 'that of another pilot');
  assert.equal(over('calque', 'Objectif et menaces'), undefined, 'a layer that comes from elsewhere');
  assert.equal(over('mission', 'Fulda'), undefined);
  assert.equal(replacedBy({ kind: 'travail', name: 'x' }, [], { id: 'd1' }).id, 'd1', 'the context knows of it as well');
  assert.deepEqual(readMine({ detail: 'non' }), []);
});

const piece = (id, kind, name, replaces = null) => ({ id, kind, name, replaces, content: '{}' });
async function given(pieces, answer) {
  const { client, asked } = roomThat(answer), told = [];
  await handIn(client, SESSION, pieces, ({ id }, { ok, why }) => told.push(ok ? id : `${id}: ${why}`));
  return { told, asked: asked.map(({ method, address }) => `${method} ${address.split('?')[0].replace(PLACE, '')}`) };
}

test('a package that is there already is replaced, a work is given again, a new one is added', async () => {
  const { told, asked } = await given([piece('a', 'travail', 'x', { id: 'w' }), piece('b', 'paquet', 'Vol 1', { id: 'p' }),
    piece('c', 'calque', 'y')], () => ({ value: { id: 'n' } }));
  assert.deepEqual(asked, ['POST /depots', 'PUT /api/depots/p', 'POST /depots']);
  assert.deepEqual(told, ['a', 'b', 'c']);
});

test('a package that was taken away in the meantime is given as a new one', async () => {
  const { told, asked } = await given([piece('b', 'paquet', 'Vol 1', { id: 'p' })],
    (_, { method }) => ({ status: method === 'PUT' ? 404 : 201 }));
  assert.deepEqual([told, asked], [['b'], ['PUT /api/depots/p', 'POST /depots']]);
});

test('what is refused for one file does not stop the others; what is refused for all stops there', async () => {
  const three = [piece('a', 'paquet', '1'), piece('b', 'paquet', '2'), piece('c', 'calque', '3')];
  for (const [status, why] of [[409, 'full'], [413, 'tooBig'], [422, 'refused'], [500, 'other']]) {
    const { told } = await given(three, address => ({ status: address.includes('nom=1') ? status : 201 }));
    assert.deepEqual(told, [`a: ${why}`, 'b', 'c']);
  }
  for (const [status, why] of [[401, 'signedOut'], [403, 'forbidden'], [404, 'gone'], [0, 'offline']]) {
    assert.deepEqual((await given(three, () => ({ status }))).told, [`a: ${why}`]);
  }
});

// ---- the seats

const FLOWN = ['Mi-24P', 'Mi-8MT', 'F-14A-135-GR', 'F-14B'];
const known = { isFlown: type => FLOWN.includes(type), mostFlights: 6 };
const some = (n, types, more) => Array.from({ length: n }, (_, i) => pilot(`P${i}`, types, more));
const counts = (pilots, more) => seatsFor(pilots, { ...known, ...more }).flights.map(({ type, count }) => `${count} ${type}`);

test('who is coming makes the seats, by type; « maybe » is counted apart', () => {
  const seats = seatsFor([...some(2, ['Mi-8MT']), ...some(3, ['Mi-24P']), ...some(2, ['Mi-24P'], { isComing: false })], known);
  assert.deepEqual(seats, { flights: [{ type: 'Mi-24P', count: 3 }, { type: 'Mi-8MT', count: 2 }], seated: 5, unseated: [], maybe: 2,
    left: 0 });
});

test('flights of four, and nobody flies alone when somebody can come along', () => {
  const shared = n => counts(some(n, ['Mi-24P'])).map(text => parseInt(text, 10));
  assert.deepEqual([1, 4, 5, 6, 8, 9].map(shared), [[1], [4], [3, 2], [4, 2], [4, 4], [4, 3, 2]]);
});

test('six flights at most, and what does not fit is said', () => {
  const { flights, seated, left } = seatsFor(some(27, ['Mi-24P']), known);
  assert.deepEqual([flights.length, seated, left], [6, 24, 3]);
});

test('an aircraft that is several types for DCS goes with the others, and a pilot without one flies that of the squadron', () => {
  const tomcats = ['F-14A-135-GR', 'F-14B'];
  assert.deepEqual(counts([pilot('A', tomcats), pilot('B', ['F-14B']), pilot('C', ['F-14B', 'F-14A-135-GR'])]), ['3 F-14B']);
  const wing = readWing({ squadrons: [{ name: 'Alpha', callsign: 'Exemple', aircraft: ['Mi-24P'] }] });
  const squadron = { designation: 'ALPHA-1', callsign: 'exemple' };
  assert.deepEqual(counts([pilot('A', [], { squadron })], { wing }), ['1 Mi-24P']);
  assert.deepEqual(seatsFor([pilot('A', [], { squadron }), pilot('B', ['LotATC'])], known).unseated, ['A', 'B']);
});

test('the longest session that fits in the evening', () => {
  assert.deepEqual([null, 45, 60, 100, 120, 300].map(minutes => sessionFor(minutes, [60, 90, 120])), [null, 60, 60, 90, 120, 120]);
});
