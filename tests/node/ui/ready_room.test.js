import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventOf } from '../../../src/core/meta.js';
import { createReadyRoom, inReadyRoom, oneLine, seatsOf, sessionOf, takeAddress } from '../../../src/ui/ready_room.js';

const at = (href) => new URL(href);
const EVENT = '7c1f0c52-6a0e-4b7e-9f0e-2f1f5f0a9d11';

test('a Ready Room is told by the path under which it serves the page', () => {
  assert.ok(inReadyRoom(at('https://wing.test/outils/mission-generator/')));
  assert.ok(inReadyRoom(at('http://10.0.0.1/outils/mission-generator')));
  for (const elsewhere of ['file:///outils/mission-generator/', 'https://pages.test/dcs-mission-generator/',
    'https://wing.test/outils/mission-generator-2/', 'https://wing.test/outils/mission-plan/'])
    assert.ok(!inReadyRoom(at(elsewhere)), elsewhere);
});

test('the two parameters are read, then taken out of the address alone', () => {
  const addresses = [], history = { state: null, replaceState: (_, __, address) => addresses.push(address) };
  assert.deepEqual(takeAddress(at(`https://w.test/p/?a=1&event=${EVENT}&occ=2027-01-06#map`), history),
    { event: EVENT, occ: '2027-01-06' });
  assert.deepEqual(addresses, ['/p/?a=1#map']);
  assert.equal(takeAddress(at('https://w.test/p/?a=1'), history), null);
  assert.equal(takeAddress(at('https://w.test/p/?event=x'), history), null);
});

test('outside a Ready Room nothing is asked', async () => {
  const room = createReadyRoom({ location: at(`https://pages.test/x/?event=${EVENT}&occ=2027-01-06`),
    history: { replaceState() {} }, fetch: () => assert.fail('a request') });
  assert.equal(await room.isOn(), false);
});

test('those present give seats by type, four to a flight; « maybe » are only counted', () => {
  const who = (etat, ...types) => ({ etat, types });
  const seats = seatsOf([...Array(6).fill(who('present', 'A')), who('present'), who('present', 'Z', 'B'), who('present', 'Z'),
    who('maybe', 'A')], (type) => type === 'A' || type === 'B');
  assert.deepEqual(seats.flights.map(({ type, count }) => [type, count]), [['A', 4], ['A', 2], ['B', 1], [null, 2]]);
  assert.deepEqual([seats.present, seats.maybe, seats.unknown, seats.left], [9, 1, ['Z'], 0]);
  assert.equal(seatsOf(Array(30).fill(who('present', 'A')), () => true).left, 6);
});

test('a length is kept within what the order takes, and a title is one line', () => {
  assert.deepEqual([{ duree_min: 20 }, { duree_min: 150 }, { duree_min: 900 }, { duree_min: null }].map(sessionOf), [45, 150, 360, null]);
  assert.equal(oneLine(' Two\n\tlines\u0007 \ud800 🚁 '), 'Two lines 🚁');
});

test('what a file says of its event is none when it does not hold', () => {
  const event = { event_id: EVENT, occ_date: '2027-01-06', titre: 'T', debut: '2027-01-06T20:00:00+00:00' };
  assert.equal(eventOf({ event }), event);
  for (const wrong of [{}, { event: null }, { event: { ...event, debut: 'soon' } }, { event: { ...event, more: 1 } }, { event: 'x' }])
    assert.equal(eventOf(wrong), null);
});
