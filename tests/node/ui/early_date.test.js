/** A date that no side has an aircraft for does not become the date of an order. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OLDEST_YEAR, USUAL_DATES, dateFor, isTooEarly, settingOf } from '../../../src/ui/panels/asked.js';
import { withAircraft } from '../../../src/ui/panels/cast.js';
import { tables } from '../engine/mission_kit.js';

test('an order takes the usual day when the day given is before its first year, and then there is an aircraft for everybody', () => {
  for (const date of ['0019-06-01', '1942-06-01', `${OLDEST_YEAR - 1}-12-31`]) {
    assert.ok(isTooEarly(date));
    assert.equal(dateFor(undefined, 'coldWar', date), USUAL_DATES.coldWar);
  }
  for (const side of ['blue', 'red']) for (const genre of ['strike', 'support', 'interdiction', 'airDefence']) {
    for (const date of ['1942-06-01', `${OLDEST_YEAR}-01-01`]) {
      const setting = settingOf(undefined, { genre, side, period: 'coldWar', seed: 'a', date });
      const [flight] = withAircraft([{ type: null, count: 2, airfieldId: null }], setting, tables);
      assert.ok(flight.type, `${side} ${genre} ${date}`);
    }
  }
});
