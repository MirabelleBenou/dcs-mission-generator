/** What a draw does to a mission, as one batch: the form tells it, and so does the assistant. No DOM, so that it runs in Node too. */
import { draw } from '../../engine/draw.js';
import { localName } from '../names.js';
import { engineOrder, withPlaces } from './asked.js';

/**
 * @param {Object} form  as `freshOrder` and `orderFor` give it
 * @param {import('../../core/state.js').State} state
 * @param {{ terrain: Object, tables: Object, tries?: Object, isNamed: boolean }} how  `isNamed`: the mission has a title, and keeps it
 * @returns {{ asked: Object, drawn: Object, operations: { op: string, input: Object }[] }}  no operation when nothing could be drawn
 */
export function batchOf(form, state, { terrain, tables, tries = {}, isNamed }) {
  const asked = engineOrder(form, state), drawn = draw(asked, { terrain, state, tables, tries });
  if (!drawn.operations.length) return { asked, drawn, operations: [] };
  const named = isNamed || !drawn.name ? [] : [{ op: 'set_briefing', input: { title: localName(drawn.name) } }];
  return { asked, drawn, operations: [...withPlaces(drawn.operations, asked, state), ...named] };
}
