/** Radar aircraft and tankers: put in one go, read whoever made them, changed; who can take fuel from which. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { check } from '../../../src/core/checks.js';
import { distance } from '../../../src/core/geo.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { isMetThere, refuelIndex } from '../../../src/core/refuel-point.js';
import { clientsOf, fitOf, outOfReach, takesWith } from '../../../src/core/refuelling.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { indicatedKt, supportOf, supportTypes, supports, trueKmh } from '../../../src/core/support.js';
import { escortTypes } from '../../../src/core/ops/support.js';
import { supportInput } from '../../../src/core/support-place.js';
import { groupById, rawGroup, tasksAt } from '../../../src/core/views.js';
import { handMadeTerrain, smallMission, tables, textsOf } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();
const TANKER = { side: 'blue', kind: 'tanker', from: at(50000, 100000), to: at(50000, 160000) };

async function aMission(changes) {
  const box = { state: await smallMission(changes) };
  box.ctx = () => ({ state: box.state, tables, terrain });
  box.does = (name, input) => {
    const result = runOperation(box.ctx(), name, input);
    box.state = result.state;
    return result;
  };
  box.puts = (wanted) => box.does('add_support', supportInput(box.ctx(), wanted));
  box.support = (id) => supportOf(box.ctx(), groupById(box.state, id));
  box.found = (code) => check(box.state, { terrain, tables }).find((one) => one.code === code);
  return box;
}
const near = (a, b, limit = 1) => assert.ok(Math.abs(a - b) <= limit, `${a} is not ${b}`);
const nearPlace = (a, b) => assert.ok(distance(a, b) < 2, `${JSON.stringify(a)} is not at ${JSON.stringify(b)}`);

test('the speed that a crew reads is the one of the standard day, both ways', () => {
  near(indicatedKt(300 * 1.852, 0), 300, 0.01); // at sea both are the same
  near(indicatedKt(440 * 1.852, 7620), 305, 3); // 440 kt true at 25,000 ft
  for (const [knots, altM] of [[180, 3000], [285, 6700], [220, 9100]]) near(indicatedKt(trueKmh(knots, altM), altM), knots, 0.01);
});

test('every type of the table is a type of DCS with that task, and starts from what it holds', () => {
  const { posts, takes, holds } = tables.airSupport, { types } = tables.aircraft;
  for (const [type, { role, altM, knots, hold: [low, high], topM, maxKmh }] of Object.entries(posts)) {
    assert.deepEqual(types[type].tasks, [role === 'awacs' ? 'AWACS' : 'Refueling'], type);
    assert.ok(low < knots && knots < high && altM < topM, type);
    assert.ok(trueKmh(knots, altM) < maxKmh, `${type} would fly at ${trueKmh(knots, altM)} km/h`);
  }
  for (const type of [...Object.keys(takes), ...Object.keys(holds)]) assert.ok(types[type], type);
  for (const [type, [low, high, topM]] of Object.entries(holds)) {
    assert.ok(['boom', 'basket'].includes(takes[type]), type);
    assert.ok(low < high && topM > 5000, type);
  }
});

test('one place is enough: a tanker of the year goes round along the front, with a channel and a frequency of its own', async () => {
  const box = await aMission(), { from } = TANKER;
  const { groupId, support } = box.puts({ side: 'blue', kind: 'tanker', from });
  const group = groupById(box.state, groupId);
  assert.deepEqual([support.kind, support.type, support.circuit.pattern, support.circuit.index], ['tanker', 'KC-135', 'raceTrack', 1]);
  nearPlace(support.circuit.from, from);
  near(support.circuit.lengthM, 60000);
  assert.deepEqual(group.route.map(({ altM }) => altM), [6700, 6700, 6700]);
  near(indicatedKt(support.circuit.speedKmh, 6700), 285);
  assert.deepEqual([group.route[0].type, group.route[0].etaS, group.players], ['turningPoint', 0, 0]);
  near(distance(group.route[0], from), 5000);
  assert.deepEqual([support.tacan.channel, support.tacan.band], [51, 'Y']);
  assert.match(support.tacan.callsign, /^[A-Z]{3}$/);
  assert.deepEqual([support.mhz, support.modulation, support.dataLink, support.immortal, support.invisible],
    [270, 'AM', true, false, false]);
  assert.deepEqual(tasksAt(box.state, groupId, 0).map(({ dcs }) => dcs), ['Tanker', 'ActivateBeacon', 'EPLRS', 'Option 35']);
  const second = box.puts({ ...TANKER, type: 'KC130' }).support;
  assert.deepEqual([second.tacan.channel, second.mhz, second.dataLink], [52, 271, null]);
});

test('its channel is none of those of the ships', async () => {
  const box = await aMission();
  const { unitIds: [id] } = box.does('add_ships', { side: 'blue', country: 'USA', pos: at(-340000, 0), units: [{ type: 'Stennis' }] });
  box.does('set_ship', { unitId: id, tacan: { channel: 51, band: 'X' }, frequencyMhz: 270 });
  const { support } = box.puts(TANKER);
  assert.deepEqual([support.tacan.channel, support.mhz], [52, 271]);
});

test('the year and the country say which aircraft', async () => {
  const box = await aMission(), typesOf = (wanted) => supportTypes(box.ctx(), wanted);
  const inYear = (wanted) => typesOf(wanted).filter((one) => one.isUsual && one.inYear).map(({ type }) => type);
  assert.deepEqual(inYear({ side: 'blue', kind: 'tanker' }), ['KC-135', 'KC130', 'S-3B Tanker']);
  assert.deepEqual(inYear({ side: 'blue', kind: 'awacs' }), ['E-3A', 'E-2C']);
  assert.deepEqual(inYear({ side: 'red', kind: 'awacs' }), ['A-50']);
  assert.deepEqual(inYear({ side: 'red', kind: 'tanker' }), ['IL-78M']);
  assert.equal(typesOf({ side: 'red', kind: 'tanker' })[0].country, 'USSR');
  box.does('set_date_time', { date: '2012-06-01', startS: 28800 });
  assert.deepEqual(inYear({ side: 'blue', kind: 'tanker' }), ['KC-135', 'KC135MPRS', 'KC130']);
  assert.equal(supportInput(box.ctx(), { side: 'blue', kind: 'tanker', from: at(0, 0), type: 'IL-78M', country: 'USA' }), null);
});

test('it goes out to a file and comes back the same', async () => {
  const box = await aMission(), { groupId } = box.puts(TANKER), { groupId: radar } = box.puts({ ...TANKER, kind: 'awacs' });
  const again = await openMiz(await saveMiz(box.state));
  for (const id of [groupId, radar]) {
    assert.deepEqual(supportOf({ state: again, tables }, groupById(again, id)), box.support(id));
    assert.deepEqual(rawGroup(again, id), rawGroup(box.state, id));
  }
});

test('the beacon has the fields and the numbers that the DCS editor gives it', async () => {
  const box = await aMission(), { groupId } = box.puts(TANKER);
  const beacon = () => Object.values(rawGroup(box.state, groupId).route.points[0].task.params.tasks)
    .find(({ params }) => params.action?.id === 'ActivateBeacon');
  const { auto, params: { action: { params } } } = beacon(), [{ id }] = groupById(box.state, groupId).units;
  assert.equal(auto, false); // DCS would put its own channel back with another task
  assert.deepEqual(params, { type: 4, system: 5, AA: false, callsign: params.callsign, channel: 51, modeChannel: 'Y', bearing: true,
    frequency: 1138e6, unitId: id });
  box.does('set_support', { groupId, tacan: { channel: 70, band: 'X' } });
  const { params: { action: { params: next } } } = beacon();
  assert.deepEqual([next.system, next.frequency, next.callsign], [4, 1157e6, params.callsign]);
  box.does('set_support', { groupId, tacan: null });
  assert.equal(beacon(), undefined);
});

test('a new axis or a new length keeps the middle, and the start of the flight goes along', async () => {
  const box = await aMission(), { groupId } = box.puts(TANKER);
  box.does('set_support', { groupId, headingDeg: 0, lengthM: 40000 });
  const { circuit } = box.support(groupId), { route, units } = groupById(box.state, groupId);
  near(circuit.headingDeg, 0, 0.01);
  near(circuit.lengthM, 40000);
  nearPlace(circuit.from, at(30000, 130000));
  nearPlace(circuit.to, at(70000, 130000));
  nearPlace(route[0], at(25000, 130000));
  nearPlace(units[0], route[0]);
  box.does('set_support', { groupId, from: at(20000, 120000) });
  nearPlace(box.support(groupId).circuit.from, at(20000, 120000));
  nearPlace(box.support(groupId).circuit.to, at(70000, 130000));
});

test('its height and its speed are those of the orbit, of its points and of the aircraft', async () => {
  const box = await aMission(), { groupId } = box.puts(TANKER);
  box.does('set_support', { groupId, altM: 5000, speedKmh: 600 });
  const { circuit } = box.support(groupId), { route } = groupById(box.state, groupId),
    [unit] = Object.values(rawGroup(box.state, groupId).units);
  assert.deepEqual([circuit.altM, Math.round(circuit.speedKmh)], [5000, 600]);
  assert.deepEqual(route.map(({ altM, speedKmh }) => [altM, Math.round(speedKmh)]), Array(3).fill([5000, 600]));
  assert.deepEqual([unit.alt, Math.round(unit.speed * 3.6)], [5000, 600]);
  assert.ok(box.found('ROUTE_WITHOUT_HOURS').ok);
});

test('another type keeps the channel and the circuit, and takes a speed that it holds', async () => {
  const box = await aMission(), { groupId } = box.puts(TANKER);
  box.does('set_support', { groupId, tacan: { channel: 33, band: 'Y', callsign: 'ABC' } });
  box.does('set_support', { groupId, type: 'KC130' });
  const { type, tacan, circuit } = box.support(groupId);
  assert.deepEqual([type, tacan], ['KC130', { channel: 33, band: 'Y', callsign: 'ABC' }]);
  assert.equal(circuit.altM, 5500);
  near(indicatedKt(circuit.speedKmh, circuit.altM), 215);
  near(circuit.lengthM, 60000);
});

test('the data link is switched where it is told, and told where it was not', async () => {
  const box = await aMission(), { groupId } = box.puts({ ...TANKER, kind: 'awacs' });
  const entries = () => tasksAt(box.state, groupId, 0).filter(({ dcs }) => dcs === 'EPLRS').length;
  assert.deepEqual([box.support(groupId).dataLink, box.support(groupId).hasTacan, entries()], [true, false, 1]);
  box.does('set_support', { groupId, dataLink: false });
  assert.deepEqual([box.support(groupId).dataLink, entries()], [false, 1]);
  box.does('set_support', { groupId, dataLink: true });
  assert.deepEqual([box.support(groupId).dataLink, entries()], [true, 1]);
});

test('those that real missions have on Link 16 have a number there, and no network', async () => {
  const box = await aMission(), { groupId } = box.puts({ ...TANKER, kind: 'awacs' }), unit = () => rawGroup(box.state, groupId).units[0];
  const { AddPropAircraft: { STN_L16, ...voice }, datalinks, callsign } = unit();
  assert.match(STN_L16, /^[0-7]{5}$/);
  assert.equal(box.support(groupId).linkNumber, STN_L16);
  assert.equal(datalinks, undefined);
  assert.deepEqual(voice, { VoiceCallsignLabel: `${callsign.name[0]}${callsign.name.at(-3)}`.toUpperCase(), VoiceCallsignNumber: '11' });
  assert.equal(box.puts({ ...TANKER, type: 'KC130' }).support.linkNumber, null);
});

test('a flight of the file is read as it is: nothing is written before somebody changes it', async () => {
  const box = await aMission(), before = textsOf(box.state);
  assert.deepEqual(supports(box.state).map(({ id }) => id), [12]);
  const said = box.support(12);
  assert.deepEqual([said.kind, said.circuit.pattern, said.circuit.to, said.tacan, said.type], ['tanker', 'circle', null, null, 'KC-135']);
  assert.deepEqual(textsOf(box.state), before);
  box.does('set_support', { groupId: 12, lengthM: 50000, headingDeg: 90 });
  const { circuit } = box.support(12);
  assert.equal(circuit.pattern, 'raceTrack');
  near(circuit.lengthM, 50000);
  assert.equal(circuit.altM, 6000);
});

test('a tanker that only passes is given a circuit where its route ends', async () => {
  const box = await aMission();
  box.does('set_route', { groupId: 12, points: [{ pos: at(90000, 0), altM: 7000 }] });
  assert.equal(box.support(12).circuit, null);
  box.does('set_support', { groupId: 12, headingDeg: 90 });
  const { circuit } = box.support(12);
  assert.deepEqual([circuit.pattern, circuit.index, circuit.altM], ['raceTrack', 1, 7000]);
  near(circuit.lengthM, 60000);
});

test('one that the tool of the flights puts, with a crew of the AI, is told as the one that is put in one go', async () => {
  const box = await aMission();
  for (const [type, kind] of [['KC-135', 'tanker'], ['IL-78M', 'tanker'], ['E-3A', 'awacs'], ['E-2C', 'awacs']]) {
    const { groupId } = box.does('add_flight', { side: 'blue', country: 'CJTF Blue', type, count: 1, player: false, start: 'air',
      pos: at(50000, 100000), route: [{ pos: at(50000, 130000) }] });
    const { groupId: whole } = box.does('add_support', supportInput(box.ctx(), { ...TANKER, kind, type, country: 'CJTF Blue' }));
    const was = box.support(groupId), as = box.support(whole);
    assert.deepEqual([was.kind, was.type, was.circuit], [kind, type, null]);
    assert.deepEqual([was.hasTacan, was.dataLink, Boolean(was.tacan)], [as.hasTacan, as.dataLink, Boolean(as.tacan)], type);
    box.does('set_support', { groupId, lengthM: 60000, headingDeg: 90 });
    const { circuit } = box.support(groupId);
    assert.deepEqual(Object.keys(box.support(groupId)), Object.keys(as));
    assert.deepEqual([circuit.pattern, Object.keys(circuit)], ['raceTrack', Object.keys(as.circuit)]);
    near(circuit.lengthM, 60000);
    const { hold: [low, high], topM } = tables.airSupport.posts[type], knots = indicatedKt(circuit.speedKmh, circuit.altM);
    assert.ok(circuit.altM <= topM && knots >= low - 1 && knots <= high + 1, `${type}: ${knots} kt at ${circuit.altM} m`);
  }
});

test('a route that comes back to one of its points is a circuit too, as real missions have it', async () => {
  const box = await aMission();
  box.does('set_route', { groupId: 12, points: [at(90000, 0), at(90000, 60000)].map((pos) => ({ pos, altM: 7000, speedKmh: 700 })) });
  box.does('add_task', { groupId: 12, index: 2, task: 'switchWaypoint', params: { toIndex: 1 } });
  const { circuit } = box.support(12);
  assert.deepEqual([circuit.pattern, circuit.index, circuit.altM], ['loop', 1, 7000]);
  box.does('set_support', { groupId: 12, lengthM: 40000, altM: 6000 });
  const { circuit: next } = box.support(12);
  assert.deepEqual([next.pattern, next.altM], ['loop', 6000]);
  near(next.lengthM, 40000);
});

test('fighters of the year go with it, behind it, and are known as its escort', async () => {
  const box = await aMission(), { groupId } = box.puts(TANKER), { groupId: escort } = box.does('add_escort', { groupId, name: 'Shield' });
  const group = groupById(box.state, escort), [task] = tasksAt(box.state, escort, 0).filter((one) => one.task === 'escort');
  assert.deepEqual([group.name, group.units.length, group.players, group.task], ['Shield', 2, 0, 'Escort']);
  assert.ok(tables.serviceYears.aircraft[group.units[0].type][1] <= 1986, group.units[0].type);
  assert.deepEqual([task.params.targetId, task.params.targets], [groupId, ['planes']]);
  near(distance(group.route[0], groupById(box.state, groupId).route[0]), 3354);
  assert.deepEqual(box.support(groupId).escortIds, [escort]);
});

test('a fighter of a later year goes along when it is named; without a name, one of the year', async () => {
  const box = await aMission(), { groupId } = box.puts(TANKER), group = groupById(box.state, groupId);
  const usual = escortTypes(box.ctx(), group).map((one) => one.type);
  const later = escortTypes(box.ctx(), group, { anyYear: true }).map((one) => one.type).filter((one) => !usual.includes(one));
  assert.ok(later.includes('F-16C_50'), later.join());
  const { groupId: escort } = box.does('add_escort', { groupId, type: 'F-16C_50' });
  assert.equal(groupById(box.state, escort).units[0].type, 'F-16C_50');
  assert.equal(groupById(box.state, escort).task, 'Escort');
});

test('a boom serves a receptacle and a basket a probe; what nobody knows is said as such', () => {
  const fit = (tanker, type) => fitOf(tables, tanker, type);
  assert.deepEqual([fit('KC-135', 'F-16C_50').can, fit('KC-135', 'FA-18C_hornet')], [true, { can: false, why: 'other' }]);
  assert.deepEqual([fit('KC130', 'FA-18C_hornet').can, fit('KC130', 'A-10C_2').why], [true, 'other']);
  assert.deepEqual(fit('KC135MPRS', 'F-15C'), { can: null, why: 'tanker' });
  assert.deepEqual(fit('KC-135', 'F-100D'), { can: null, why: 'type' });
  assert.deepEqual([fit('KC-135', 'MiG-21Bis'), takesWith(tables, 'Mi-24P')], [{ can: false, why: 'never' }, 'none']);
});

test('an A-10 does not stay behind a tanker at 300 knots', () => {
  const circuit = { altM: 6000, speedKmh: trueKmh(300, 6000) };
  assert.deepEqual(outOfReach(tables, 'A-10C_2', circuit), { why: 'fast', knots: 300, limits: { low: 170, high: 230, topM: 6700 } });
  assert.equal(outOfReach(tables, 'F-16C_50', circuit), null);
  assert.equal(outOfReach(tables, 'F-16C_50', { ...circuit, speedKmh: trueKmh(200, 6000) }).why, 'slow');
  assert.equal(outOfReach(tables, 'A-10C_2', { altM: 8000, speedKmh: trueKmh(200, 8000) }).why, 'high');
  assert.equal(outOfReach(tables, 'B-52H', circuit), null);
});

const VIPERS = { side: 'blue', country: 'USA', type: 'F-16C_50', count: 2, player: true, start: 'air', pos: at(0, 90000),
  route: [{ pos: at(0, 120000), altM: 6000, speedKmh: 700 }] };

test('the flights of its side are told by what it is to them', async () => {
  const box = await aMission(), { groupId } = box.puts(TANKER);
  const add = (type) => box.does('add_flight', { ...VIPERS, type }).groupId, ids = ['F-16C_50', 'FA-18C_hornet', 'A-10C_2'].map(add);
  const clients = clientsOf(box.ctx(), groupById(box.state, groupId)), of = (id) => clients.find(({ group }) => group.id === id);
  const [viper, hornet, hog] = ids.map(of);
  assert.deepEqual([viper.fit.can, viper.reach, hornet.fit.can, hornet.takes, hog.fit.can, hog.reach.why],
    [true, null, false, 'basket', true, 'fast']);
  assert.ok(clients.every(({ group }) => group.side === 'blue' && group.id !== 12 && group.id !== groupId));
});

test('a flight told to take fuel wants a tanker that suits it, and that it can stay behind', async () => {
  const box = await aMission();
  box.does('delete_objects', { refs: [{ kind: 'group', id: 12 }] });
  const { groupId: id } = box.does('add_flight', VIPERS);
  assert.ok(box.found('NO_TANKER').ok);
  box.does('add_task', { groupId: id, index: 1, task: 'refuel' });
  assert.deepEqual(box.found('NO_TANKER').params.found,
    [{ name: groupById(box.state, id).name, type: 'F-16C_50', why: 'none', takes: 'boom' }]);
  box.puts({ ...TANKER, type: 'KC130' });
  assert.equal(box.found('NO_TANKER').params.found[0].why, 'other');
  const { groupId } = box.puts(TANKER);
  assert.ok(box.found('NO_TANKER').ok && box.found('TANKER_OUT_OF_REACH').ok);
  box.does('set_support', { groupId, speedKmh: trueKmh(200, 6700) });
  const [slow] = box.found('TANKER_OUT_OF_REACH').params.found;
  assert.deepEqual([slow.why, slow.knots, slow.low], ['slow', 200, 240]);
  box.does('set_flight_type', { groupId: id, type: 'F-5E-3' });
  assert.equal(box.found('NO_TANKER').params.found[0].why, 'never');
});

/** On the ground, with its engines to start: what it says of its hours leaves them out. */
const { pos: _, ...COLD_VIPERS } = { ...VIPERS, start: 'parkingCold', airbaseId: terrain.airfields[0].id };
/** Where a tanker is so long after it started: along its circuit and back beside it, with the turns that DCS was seen to make. */
function sinceEnd(box, tankerId, seconds) {
  const { circuit: { from, to, speedKmh } } = box.support(tankerId), [start] = groupById(box.state, tankerId).route;
  const perS = speedKmh / 3.6, roundS = 2 * (distance(from, to) / perS + 123);
  const s = seconds - start.etaS - distance(start, from) / perS;
  return { s, atFrom: ((s % roundS) + roundS) % roundS, atTo: (((s - roundS / 2) % roundS) + roundS) % roundS, roundS };
}

test('the tanker passes the point of a flight as this one comes; the second one is told that it has to catch it', async () => {
  const box = await aMission(), { groupId: tankerId } = box.puts(TANKER), [start] = groupById(box.state, tankerId).route;
  const { touched } = groupById(box.state, tankerId).meta;
  assert.equal(start.etaS, 0);
  const viper = box.does('add_flight', VIPERS).groupId;
  const { changed } = box.does('set_refuelling', { groupId: viper, tankerId });
  assert.deepEqual(changed.map(({ id }) => id), [viper, tankerId]);
  const isMet = (id) => isMetThere(box.ctx(), groupById(box.state, id));
  const offOf = (id) => {
    const flight = groupById(box.state, id), point = flight.route[refuelIndex(box.state, flight)];
    const { s, atFrom, atTo, roundS } = sinceEnd(box, tankerId, point.etaS), off = distance(point, TANKER.from) < 3000 ? atFrom : atTo;
    return { s, off: Math.min(off, roundS - off) };
  };
  const { s, off } = offOf(viper);
  assert.ok(isMet(viper) && s >= -1 && off < 2, `${off} s apart`);
  assert.equal(groupById(box.state, tankerId).meta.touched, touched, 'that does not take the tanker in hand');
  const startS = groupById(box.state, tankerId).route[0].etaS;
  const other = box.does('add_flight', { ...VIPERS, pos: at(0, 40000) }).groupId;
  box.does('set_refuelling', { groupId: other, tankerId });
  assert.equal(groupById(box.state, tankerId).route[0].etaS, startS, 'the tanker of the first one keeps its hour');
  assert.ok(isMet(viper) && isMet(other) === offOf(other).off <= 90);
  box.does('set_refuelling', { groupId: other, tankerId: null });
  box.does('set_refuelling', { groupId: viper, tankerId: null });
  assert.equal(groupById(box.state, tankerId).route[0].etaS, 0, 'without anybody to meet, it starts with the mission again');
});

test('a tanker that somebody gave an hour keeps it; the engines of a flight count in the hour at which it is there', async () => {
  const box = await aMission(), { groupId: tankerId } = box.puts(TANKER);
  const viper = box.does('add_flight', COLD_VIPERS).groupId;
  box.does('set_refuelling', { groupId: viper, tankerId });
  const flight = groupById(box.state, viper), index = refuelIndex(box.state, flight);
  const { off, roundS } = (({ atFrom, atTo, roundS: round }) => ({ roundS: round,
    off: distance(flight.route[index], TANKER.from) < 3000 ? atFrom : atTo }))(sinceEnd(box, tankerId, flight.route[index].etaS + 15 * 60));
  assert.ok(Math.min(off, roundS - off) < 2, `${off} s apart`);
  const own = await aMission(), { groupId: late } = own.puts(TANKER);
  own.does('set_start', { groupId: late, start: 'air', startS: 777 });
  own.does('set_refuelling', { groupId: own.does('add_flight', VIPERS).groupId, tankerId: late });
  assert.equal(groupById(own.state, late).route[0].etaS, 777);
});
