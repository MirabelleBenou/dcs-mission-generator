/** Whose side an airfield is on, and what it gives to those who come during the game; the same for a pad and its stock. */
import { get, isTable, setIn } from '../lua.js';
import { withRoot } from '../state.js';
import { stockView, withStockSettings } from '../stocks.js';
import { airbaseSides, groups, startsFrom } from '../views.js';
import { withAirbaseSide } from '../stands.js';
import { Refusal } from '../refusal.js';
import { ID, SIDE, YES_NO, defineOp, fields } from './define.js';

/** DCS does not want a flight on the airfield of another side: the user is told, for the flight may be the next thing to change. */
function strangersOn(state, airbaseId, side) {
  const refs = groups(state)
    .filter((group) => startsFrom(group) === airbaseId && group.side !== side)
    .map(({ id }) => ({ kind: 'group', id }));
  return refs.length ? [{ code: 'AIRBASE_NOT_FRIENDLY', params: { airbaseId, side }, refs }] : [];
}

export const setAirbase = defineOp({
  name: 'set_airbase',
  summary: 'Puts an airfield on a side or on none, and says whether players can come there during the game, and with what.',
  input: fields({ 'airbaseId?': ID, 'padId?': ID, 'side?': SIDE, 'dynamicSpawn?': YES_NO, 'hotStart?': YES_NO, 'unlimited?': YES_NO }),
  refuses: [
    { code: 'NOT_FOUND', when: 'the mission has no airfield, or no pad with a stock, with this id' },
    { code: 'AIRBASE_OR_PAD', when: '`airbaseId` and `padId` together, or neither' },
    { code: 'NOT_FOR_CATEGORY', when: 'the side of a pad: it is that of its group' },
    { code: 'STOCK_UNKNOWN', when: '`unlimited: false` where no list says how many of each there are: only the DCS editor can make one' },
  ],
  returns: { side: 'the side of the airfield now, or null for a pad', stock: '`{ dynamicSpawn, hotStart, unlimited }` now, or null' },
  run({ state, tables }, { airbaseId, padId, side, ...settings }) {
    if ((airbaseId === undefined) === (padId === undefined)) throw new Refusal('AIRBASE_OR_PAD');
    if (padId !== undefined && side !== undefined) throw new Refusal('NOT_FOR_CATEGORY', { field: 'side', category: 'static' });
    const path = padId === undefined ? ['airports', airbaseId] : ['warehouses', padId],
      ref = padId === undefined ? { kind: 'airbase', id: airbaseId } : { kind: 'unit', id: padId },
      stock = get(state.docs.warehouses?.root, ...path);
    if (!isTable(stock)) throw new Refusal('NOT_FOUND', ref);
    const sided = side === undefined ? state : withAirbaseSide(state, airbaseId, side),
      now = get(sided.docs.warehouses.root, ...path),
      next = withStockSettings(tables, now, settings);
    const said = { side: padId === undefined ? airbaseSides(sided)[airbaseId] : null, stock: stockView(next) };
    if (next === now && sided === state) return said;
    return {
      ...said,
      state: next === now ? sided : withRoot(sided, 'warehouses', setIn(sided.docs.warehouses.root, path, next)),
      changed: [ref],
      warnings: side === undefined ? [] : strangersOn(state, airbaseId, side),
    };
  },
});
