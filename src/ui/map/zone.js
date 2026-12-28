/** The zone of the sentence that is open: how wide it is, and the handle that slides it, in edit mode. */
import { offset } from '../../core/geo.js';
import { zones } from '../../core/views.js';
import { t } from '../i18n.js';
import { distanceText } from '../units.js';
import { markLayer } from './marks.js';
import { where } from './where.js';

export function zoneLayer() {
  const layer = markLayer('zone', 640, 'mg-mark mg-zone');
  return {
    draw({ state, selection, editing, tool }) {
      const zone = selection?.kind === 'zone' && zones(state).find(({ id }) => id === selection.id);
      if (!zone) return layer.draw(new Map());
      const moves = editing && tool.name === 'choose' && !zone.linkedTo, name = distanceText(zone.radiusM);
      const edge = offset(zone, 0, zone.corners ? 0 : zone.radiusM);         // in the middle it would hide what the sentence is about
      return layer.draw(new Map([[`zone ${zone.id}`, { at: where(edge).at, html: `<span class="mg-zone-name">${name}</span>`, size: 44,
        look: moves ? 'mg-zone-grip' : '', grip: moves ? `zone ${zone.id}` : undefined, focusable: moves,
        title: t(moves ? 'map.zone.move' : 'map.zone', { distance: name }) }]]));
    },
  };
}

/** What a hand does to it: see gestures.js. */
export function zoneMove(state, id) {
  const ref = { kind: 'zone', id }, at = zones(state).find(zone => zone.id === id);
  return { ref, at, op: 'move_objects', label: 'op.moveZone', inputAt: ({ x, y }) => ({ refs: [ref], to: { x, y } }) };
}
