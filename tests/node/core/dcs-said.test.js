/** What DCS showed when it played our missions (31 December 2026): each point here failed before its correction. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { distance, headingTo, offset } from '../../../src/core/geo.js';
import { get, toJS } from '../../../src/core/lua.js';
import { openMiz, saveMiz } from '../../../src/core/miz.js';
import { rescueOf } from '../../../src/core/rescue.js';
import { headingFields } from '../../../src/core/route.js';
import { temperatureBounds } from '../../../src/core/temperature.js';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groupById } from '../../../src/core/views.js';
import { indexOf } from '../../../src/core/walk.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { handMadeTerrain, smallMission, tables } from './helpers.js';

const at = (x, y) => ({ x, y });
const terrain = handMadeTerrain();

async function box() {
  const made = { state: await smallMission() };
  made.does = (name, input) => {
    const result = runOperation({ state: made.state, terrain, tables }, name, input);
    made.state = result.state;
    return result;
  };
  return made;
}
const table = (state, id) => indexOf(state.docs.mission.root).groups.get(id).table;
const unitsOf = (state, id) => toJS(get(table(state, id), 'units'));
const list = (value) => Object.values(value);

test('the heading and the psi of an aircraft stay between -π and π; a ship keeps its own', () => {
  const west = headingFields('helicopter', 270);
  assert.ok(Math.abs(west.heading + Math.PI / 2) < 1e-9 && Math.abs(west.psi - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(headingFields('plane', 45).heading - Math.PI / 4) < 1e-9);
  assert.ok(headingFields('ship', 270).heading > Math.PI);
});

const flight = (type, more) => ({
  side: 'blue', country: 'USA', type, count: 4, player: true, start: 'air', pos: at(-330000, 20000),
  route: [{ pos: at(-320000, 30000) }], ...more,
});

test('F/A-18C and F-16C have their Link 16 as the editor writes it, and the numbers are never twice', async () => {
  const sea = await box();
  const { groupId: hornets } = sea.does('add_flight', flight('FA-18C_hornet'));
  const { groupId: vipers } = sea.does('add_flight', flight('F-16C_50', { count: 2 }));
  const check = (id, settings, member) => {
    const units = unitsOf(sea.state, id), ids = units.map((unit) => unit.unitId);
    for (const [i, unit] of list(units).entries()) {
      assert.equal(unit.AddPropAircraft.STN_L16, (0o200 + unit.unitId).toString(8).padStart(5, '0'));
      const { name } = unit.callsign;
      assert.equal(unit.AddPropAircraft.VoiceCallsignLabel, `${name[0]}${name.replace(/\d/g, '').at(-1)}`.toUpperCase());
      assert.equal(unit.AddPropAircraft.VoiceCallsignNumber, name.replace(/\D/g, ''));
      const link = unit.datalinks.Link16;
      assert.deepEqual(link.settings, settings(i));
      assert.deepEqual(list(link.network.teamMembers), ids.map(member));
      assert.deepEqual(list(link.network.donors), []);
    }
  };
  check(hornets, () => ({ FF1_Channel: 2, FF2_Channel: 3, transmitPower: 0, VOCB_Channel: 5, VOCA_Channel: 4, AIC_Channel: 1 }),
    (missionUnitId) => ({ missionUnitId }));
  check(vipers, (i) => ({ flightLead: i === 0, transmitPower: 3, specialChannel: 1, fighterChannel: 1, missionChannel: 1 }),
    (missionUnitId) => ({ TDOA: true, missionUnitId }));
  const { created: [{ id: copy }] } = sea.does('duplicate_objects', { refs: [{ kind: 'group', id: hornets }], to: at(-310000, 20000) });
  const numbers = [hornets, vipers, copy].flatMap((id) => list(unitsOf(sea.state, id)).map((unit) => unit.AddPropAircraft.STN_L16));
  assert.equal(new Set(numbers).size, numbers.length);
  const copied = unitsOf(sea.state, copy);
  const team = list(copied)[0].datalinks.Link16.network.teamMembers;
  assert.deepEqual(list(team).map((m) => m.missionUnitId), list(copied).map((u) => u.unitId));
  // a wingman who leaves leaves the team
  const gone = list(unitsOf(sea.state, hornets))[3].unitId;
  sea.does('delete_objects', { refs: [{ kind: 'unit', id: gone }] });
  for (const unit of list(unitsOf(sea.state, hornets)))
    assert.ok(!list(unit.datalinks.Link16.network.teamMembers).some((m) => m.missionUnitId === gone));
  // a way there and back changes nothing else
  const miz = await openMiz(await saveMiz(sea.state));
  assert.deepEqual(toJS(miz.docs.mission.root), toJS(sea.state.docs.mission.root));
  // what nobody touched stays as it was
  const before = table(sea.state, vipers);
  sea.does('add_flight', flight('UH-1H', { count: 1 }));
  assert.equal(table(sea.state, vipers), before);
});

test('the bombs on a runway are asked as the one script that dropped them asked', async () => {
  const sea = await box();
  const { groupId } = sea.does('add_flight', flight('F-15E', { player: false }));
  sea.does('set_task', { groupId, task: 'Runway Attack' });
  sea.does('add_task', { groupId, index: 0, task: 'bombRunway', params: { airbaseId: terrain.airfields[1].id } });
  const written = JSON.stringify(toJS(get(table(sea.state, groupId), 'route', 'points', 1, 'task')));
  assert.match(written, /"expend":"All"/);
  assert.match(written, /"attackQtyLimit":true/);
  assert.doesNotMatch(written, /weaponType/);
});

// ---------------------------------------------------------------- the plane guard

const SEA = at(-340000, 0);
const SPEED = 45 / 3.6;
const CORNER = at(-340000, 20000);
const TURNED = [{ pos: CORNER }, { pos: at(-320000, 20000) }];

/** Where somebody is at `t`, on straight legs between points that have their hour. */
function placeAt(points, t) {
  const i = Math.max(1, points.findIndex((p) => p.etaS >= t)), [a, b] = [points[i - 1], points[i]];
  const share = Math.min(1, Math.max(0, (t - a.etaS) / (b.etaS - a.etaS || 1)));
  return at(a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share);
}

/** How far a place is from the hull of the Stennis, 333 m long and 77 m wide, there on this heading. */
function fromHull(there, ship, headingDeg) {
  const off = distance(ship, there), bearing = (headingTo(ship, there) - headingDeg) * Math.PI / 180;
  return Math.hypot(Math.max(0, Math.abs(off * Math.cos(bearing)) - 333 / 2), Math.max(0, Math.abs(off * Math.sin(bearing)) - 77 / 2));
}

test('the helicopter has two points at a corner, 160 m behind the stern and off the side at each, 60 m above the sea', async () => {
  const sea = await box();
  const { groupId, unitIds: [carrier] } = sea.does('add_ships', {
    side: 'blue', country: 'USA', pos: SEA, units: [{ type: 'Stennis' }], speedKmh: 45, route: TURNED,
  });
  const { groupId: guard } = sea.does('set_rescue', { unitId: carrier, on: true });
  assert.equal(rescueOf(sea.state, carrier), guard);
  const ship = groupById(sea.state, groupId).route, flown = groupById(sea.state, guard).route;
  assert.equal(flown.length, ship.length + 2); // one more at the corner, and the circle at the end
  for (const point of flown) assert.equal(point.altRef, 'MSL');
  for (const point of flown) assert.equal(point.altM, 60);
  const corner = ship[1], [came, goes] = [flown[1], flown[2]];
  const cameDeg = headingTo(SEA, CORNER), goesDeg = headingTo(CORNER, TURNED[1].pos);
  assert.ok(distance(came, offset(corner, cameDeg, -326.5, 198.5)) < 1);
  // the ship turns to port: it crosses the wake, on its old line, and is on the inside of the turn, on the line of the new heading
  assert.ok(distance(goes, offset(corner, goesDeg, -198.5, -198.5)) < 1);
  assert.ok(Math.abs(headingTo(came, goes) - cameDeg) < 1);
  assert.ok(came.etaS === Math.round(corner.etaS) && goes.etaS > came.etaS && goes.etaS - came.etaS <= 10);
  // on the first leg it keeps its station, all the way to the corner
  for (let t = 0; t < came.etaS; t += 60) {
    const now = placeAt(ship, t), there = placeAt(flown, t);
    assert.ok(Math.abs(distance(now, there) - 382) < 15, `${t} s: ${distance(now, there)} m`);
    const bearing = (headingTo(now, there) - cameDeg + 360) % 360;
    assert.ok(Math.abs(bearing - 149) < 5, `${t} s: ${bearing}°`);
  }
  // after the corner the ship was measured 195 m beside its line, outside the turn, and still 92 m at 2100 s
  const far = [];
  for (let t = goes.etaS + 60; t < flown[3].etaS; t += 120) {
    for (const [beside, side] of [[195, 1], [92, 1], [195, -1], [0, 1]]) {
      const now = offset(placeAt(ship, t), goesDeg, 0, side * beside);
      far.push(fromHull(placeAt(flown, t), now, goesDeg));
    }
  }
  assert.ok(Math.min(...far) >= 150 && Math.max(...far) < 410, `${Math.min(...far)} to ${Math.max(...far)}`);
});

// ---------------------------------------------------------------- the air, the wires

test('the bounds are those that DCS gave, by map and by season; a map that nobody has read has none', () => {
  assert.deepEqual(temperatureBounds('Syria', '1970-12-31'), { minimum: 5, maximum: 30 });
  assert.deepEqual(temperatureBounds('Syria', '1970-07-01'), { minimum: 20, maximum: 50 });
  assert.deepEqual(temperatureBounds('Syria', '1970-04-01'), { minimum: 10, maximum: 40 });
  assert.deepEqual(temperatureBounds('Caucasus', '1985-01-15'), { minimum: -12.4, maximum: 10.4 });
  assert.deepEqual(temperatureBounds('Caucasus', '1970-04-01'), { minimum: -3.1, maximum: 23.2 });
  assert.deepEqual(['12-01', '03-31', '06-15', '11-30'].map((day) => temperatureBounds('GermanyCW', `1985-${day}`)),
    [{ minimum: -30, maximum: 20 }, { minimum: -15, maximum: 30 }, { minimum: 0, maximum: 40 }, { minimum: -15, maximum: 30 }]);
  assert.equal(temperatureBounds('PersianGulf', '1970-04-01'), null);
  for (let month = 1; month <= 12; month++) {
    const { minimum, maximum } = temperatureBounds('Syria', `1970-${String(month).padStart(2, '0')}-01`);
    assert.ok(minimum <= 20 && maximum >= 20, 'the 20 °C of a new mission stays within them');
  }
});

test('the briefing warns of the power lines when players fly under 150 m, in both languages', async () => {
  for (const [altM, said] of [[100, true], [600, false]]) {
    const sea = await box();
    sea.does('add_flight', flight('UH-1H', { count: 1, route: [{ pos: at(-320000, 30000), altM, altRef: 'AGL' }] }));
    for (const [lang, word] of [['fr', 'pylônes'], ['en', 'pylons']]) {
      const text = JSON.stringify(writeBriefing(sea.state, { terrain, side: 'blue', lang, everyLine: true }).sections);
      assert.equal(text.includes(word), said, `${lang} at ${altM} m`);
    }
  }
});
