/** What the generator offers in the tab of the triggers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../../../src/core/store.js';
import { offeredSection } from '../../../src/ui/panels/triggers/offered.js';
import { blank, orderWith, play, tables } from '../engine/mission_kit.js';
import { flatland } from '../engine/flatland.js';

test('a sentence that cannot be worked out is offered to nobody, and the tab stands', (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const { state } = createStore(play(orderWith(), flatland, blank()).after, { terrain: flatland, tables });
  const broken = { ...state, meta: { ...state.meta, targets: null } };                    // nothing here can be read of it
  assert.equal(offeredSection({ store: { state: broken }, terrain: flatland }), null);
  assert.equal(said.mock.callCount(), 1);
});
