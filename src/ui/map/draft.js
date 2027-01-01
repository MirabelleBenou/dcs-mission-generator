/**
 * What the assistant proposes, as the map marks it: a ring around what is new or changes, the rest paler, a cross where something goes away
 * or where it stood before it moved. The mission itself has none of these marks.
 */
import { distance } from '../../core/geo.js';
import { diffOf } from '../../core/ops/registry.js';
import { groupById } from '../../core/views.js';
import { t } from '../i18n.js';
import { leaflet, overlay, toLatLng } from '../rp.js';
import { groupTitle } from '../titles.js';
import { INK, PAPER } from './look.js';
import { markLayer } from './marks.js';
import { where } from './where.js';

const MOVED_M = 100;
const LINES = [{ color: PAPER, weight: 5, opacity: .85 }, { color: INK, weight: 2, dashArray: '3 6' }];

let last = null;

/**
 * What a proposal does to the mission that it starts from.
 * @param {{ base: object, state: object }} draft
 * @returns {{ keys: Set<string>, left: { x: number, y: number }[], moved: { from: object, to: object }[] }}  `keys`: of the things that are
 *   new or that change; `left`: where something was taken away
 */
export function changesOnMap({ base, state }) {
  if (last?.base === base && last.state === state) return last.found;
  const { added, changed, removed } = diffOf(base, state);
  const targets = state.meta.targets.filter((target) => !base.meta.targets.includes(target));
  const moved = changed.map((id) => ({ from: groupById(base, id), to: groupById(state, id) }))
    .filter(({ from, to }) => distance(from, to) > MOVED_M);
  const found = { keys: new Set([...[...added, ...changed].map((id) => `group ${id}`), ...targets.map(({ id }) => `target ${id}`)]),
    left: removed.map((id) => groupById(base, id)), moved };
  last = { base, state, found };
  return found;
}

// as large as a finger: it is touched to know what goes away
const cross = { html: '<span class="mg-offer-no">×</span>', size: 44, look: 'mg-gone', focusable: true };

/** « Dépôt, retiré ». */
export const goneTitle = (group) => t('map.gone', { name: groupTitle(group) });

/** The crosses, and a line from where a group stood to where it goes. */
export function draftLayer() {
  const marks = markLayer('draft', 630, 'mg-mark'), lines = overlay('draft-lines', 602), { pane } = lines.options;
  lines.getPane().style.pointerEvents = 'none';
  let drawn = null;
  return {
    draw({ proposed = null }) {
      if (proposed !== drawn) {
        lines.clearLayers();
        for (const { from, to } of proposed?.moved ?? []) LINES.forEach((line) => leaflet()
          .polyline([from, to].map(toLatLng), { pane, interactive: false, ...line }).addTo(lines));
        drawn = proposed;
      }
      const gone = [...(proposed?.left ?? []).map((group) => ({ group, grip: `gone ${group.id}`, title: goneTitle(group) })),
        ...(proposed?.moved ?? []).map(({ from }) => ({ group: from, grip: `gone ${from.id}`, title: groupTitle(from) }))];
      marks.draw(new Map(gone.map(({ group, grip, title }) => [grip, { at: where(group).at, grip, title, ...cross }])));
    },
  };
}
