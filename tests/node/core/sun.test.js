import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNight, sunTimes } from '../../../src/core/sun.js';

const DAMASCUS = { lat: 33.51, lon: 36.28, utcOffsetH: 3 },
  MURMANSK = { lat: 68.97, lon: 33.08, utcOffsetH: 3 };
const at = (hours, minutes) => (hours * 60 + minutes) * 60;
const near = (seconds, expected) => assert.ok(Math.abs(seconds - expected) <= 150, `${seconds} and ${expected}`);

test('the sun rises and sets by the clock of the map', () => {
  const summer = sunTimes({ date: '2024-06-21', ...DAMASCUS }),
    winter = sunTimes({ date: '2024-12-21', ...DAMASCUS });
  near(summer.riseS, at(5, 26));
  near(summer.setS, at(19, 49));
  near(winter.riseS, at(7, 36));
  near(winter.setS, at(17, 31));
});

test('at the equinox the day lasts twelve hours and a little, everywhere', () => {
  for (const lat of [-52, -10, 0, 36, 60]) {
    const { riseS, setS } = sunTimes({ date: '1986-03-21', lat, lon: 0, utcOffsetH: 0 });
    assert.ok(setS - riseS > at(12, 0) && setS - riseS < at(12, 20), String(lat));
  }
});

test('beyond the polar circle there are days without a night, and nights without a day', () => {
  assert.deepEqual(sunTimes({ date: '1986-06-21', ...MURMANSK }), { always: 'day' });
  assert.deepEqual(sunTimes({ date: '1986-12-21', ...MURMANSK }), { always: 'night' });
  assert.deepEqual(sunTimes({ date: '1986-12-21', lat: -80, lon: 0, utcOffsetH: 0 }), { always: 'day' });
});

test('it is night before the sun rises and after it sets, even when it sets after midnight', () => {
  const times = sunTimes({ date: '1986-05-12', ...DAMASCUS });
  assert.deepEqual(
    [at(4, 0), at(12, 0), at(22, 0)].map((hour) => isNight(times, hour)),
    [true, false, true],
  );
  const late = { riseS: at(9, 0), setS: at(1, 0) };
  assert.deepEqual(
    [at(0, 30), at(5, 0), at(20, 0)].map((hour) => isNight(late, hour)),
    [false, true, false],
  );
  assert.deepEqual([isNight({ always: 'day' }, 0), isNight({ always: 'night' }, at(12, 0))], [false, true]);
});
