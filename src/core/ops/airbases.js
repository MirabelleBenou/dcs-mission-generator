/** Whose side an airfield is on. */
import { airbaseSides, groups, startsFrom } from '../views.js';
import { withAirbaseSide } from '../stands.js';
import { Refusal } from '../refusal.js';
import { ID, SIDE, defineOp, fields } from './define.js';

export const setAirbase = defineOp({
  name: 'set_airbase',
  summary: 'Puts an airfield on a side, or on none.',
  input: fields({ airbaseId: ID, side: SIDE }),
  refuses: [{ code: 'NOT_FOUND', when: 'the mission has no airfield with this id' }],
  returns: { side: 'the side of the airfield now' },
  run({ state }, { airbaseId, side }) {
    const now = airbaseSides(state)[airbaseId],
      ref = { kind: 'airbase', id: airbaseId };
    if (now === undefined) throw new Refusal('NOT_FOUND', ref);
    if (now === side) return { side };
    // DCS does not want a flight on the airfield of another side: the user is told, for the flight may be the next thing to change
    const strangers = groups(state).filter((group) => startsFrom(group) === airbaseId && group.side !== side),
      refs = strangers.map(({ id }) => ({ kind: 'group', id }));
    return {
      state: withAirbaseSide(state, airbaseId, side),
      side,
      changed: [ref],
      warnings: refs.length ? [{ code: 'AIRBASE_NOT_FRIENDLY', params: { airbaseId, side }, refs }] : [],
    };
  },
});
