/** What the user drew on the map of the page: it belongs to the mission as its groups do, and DCS never sees it. */
import { DRAWINGS } from '../meta.js';
import { withMeta } from '../state.js';
import { defineOp, fields } from './define.js';

export const setDrawings = defineOp({
  name: 'set_drawings',
  summary: 'Notes all that is drawn on the map of the page, as layers of Mission Plan: nothing for DCS.',
  input: fields({ layers: DRAWINGS }),
  run({ state }, { layers }) {
    return { state: withMeta(state, { drawings: layers }), changed: [{ kind: 'mission', id: 'drawings' }] };
  },
});
