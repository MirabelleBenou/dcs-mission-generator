/** The wind that DCS blows, against the numbers that the VEAF measured in it (dcs-wind-model, 2.9.31, Syria). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settingFor, settingsOver, turnBetween, windAt } from '../../../src/core/wind.js';

const SEA_GAIN = 45 ** 0.2;
const winds = (...pairs) => pairs.map(([fromDeg, speedKmh], i) => ({ altM: [0, 2000, 8000][i], fromDeg, speedKmh }));
const near = (value, expected, within, what) => assert.ok(Math.abs(value - expected) <= within, `${what}: ${value}, not ${expected}`);

test('how much stronger than its setting the wind is, by the altitude of the ground and the height above it', () => {
  const measured = {
    0: [1.0, 1.26, 1.64, 2.02],
    250: [1.34, 1.55, 1.82, 2.07],
    500: [1.61, 1.76, 1.94, 2.09],
    750: [1.78, 1.89, 2.01, 2.11],
    1000: [1.87, 1.95, 2.04, 2.11],
    1500: [1.95, 2.0, 2.06, 2.12],
  };
  // the same free wind at every level: only the ground plays
  const even = winds([90, 1], [90, SEA_GAIN], [90, SEA_GAIN]);
  for (const [groundM, row] of Object.entries(measured)) {
    [10, 30, 100, 300].forEach((heightM, i) =>
      near(windAt(even, Number(groundM), heightM).speedKmh, row[i], 0.0051, `${groundM} m, ${heightM} m above`),
    );
  }
});

test('between two opposed layers the wind dies, then turns round', () => {
  const opposed = winds([0, 10], [180, 10], [180, 10]);
  for (const [altM, speed, fromDeg] of [
    [500, 21.2, 0],
    [1000, 9.9, 0],
    [1250, 1.5, 180],
    [1500, 8.1, 180],
    [2000, 10.0, 180],
  ]) {
    const wind = windAt(opposed, 0, altM);
    near(wind.speedKmh, speed, 0.05, `${altM} m`);
    near(turnBetween(wind, { fromDeg }), 0, 0.001, `${altM} m`);
  }
  assert.ok(windAt(opposed, 0, 5000).speedKmh > 0 && windAt(opposed, 0, 9000).speedKmh === 10);
});

test('the setting of a base gives the wind that was asked for, at any altitude where the ground commands', () => {
  for (const groundM of [-3, 0, 250, 600, 930, 1050]) {
    for (const [fromDeg, speedKmh] of [
      [270, 18.52],
      [5, 40],
      [181, 0],
    ]) {
      const [, middle, top] = winds([0, 0], [300, 45], [310, 70]),
        setting = settingFor({ fromDeg, speedKmh }, middle, groundM);
      const real = windAt([setting, middle, top], groundM);
      near(real.speedKmh, speedKmh, 1e-6, `${groundM} m`);
      if (speedKmh) near(turnBetween(real, { fromDeg }), 0, 1e-6, `${groundM} m`);
    }
  }
});

test('on a high base DCS follows the wind of 2000 m: the setting of the ground alone does not make it, the two together do', () => {
  const wanted = { fromDeg: 270, speedKmh: 20 };
  for (const groundM of [1100, 1500, 2500]) {
    assert.equal(settingFor(wanted, { fromDeg: 270, speedKmh: 40 }, groundM), null);
    const real = windAt([...settingsOver(wanted, groundM), { fromDeg: 90, speedKmh: 90 }], groundM);
    near(real.speedKmh, 20, 0.02, `${groundM} m`);
    near(turnBetween(real, wanted), 0, 0.02, `${groundM} m`);
  }
});

test('no wind is no wind, at the foot of the ground neither; the angle between two winds is the small one', () => {
  const calm = winds([0, 0], [0, 0], [0, 0]);
  assert.equal(windAt(calm, 300).speedKmh, 0);
  assert.equal(windAt(winds([270, 20], [270, 20], [270, 20]), 300, 0).speedKmh, 0);
  assert.deepEqual([turnBetween({ fromDeg: 350 }, { fromDeg: 20 }), turnBetween({ fromDeg: 0 }, { fromDeg: 180 })], [30, 180]);
});
