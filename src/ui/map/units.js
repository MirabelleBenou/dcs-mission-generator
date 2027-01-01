/** From close, each unit of a group, with its heading. */
import { distance } from '../../core/geo.js';
import { typeName } from '../names.js';
import { unitLook } from './look.js';
import { markLayer } from './marks.js';
import { inside, northDeg, pixelsPerMetre, scale, sight, where } from './where.js';

const SPREAD_PX = 14; // under it, the units of a group cover each other
const MOST = 800;
const HOLD_PX = 32;  // the chosen group can be taken hold of there: no unit of another group comes in front

const spreads = new WeakMap();

function spreadM({ units }) {
  if (!spreads.has(units)) spreads.set(units, Math.max(0, ...units.map(unit => distance(unit, units[0]))));
  return spreads.get(units);
}

/** The units of a group where they are drawn: those of a deck where DCS is expected to put them, not in the middle of their ship. */
const drawnUnits = ({ units }, spots) => (units.some(({ id }) => spots.has(id))
  ? units.map(unit => ({ ...unit, ...spots.get(unit.id) })) : units);

/**
 * The groups in sight that are close enough to show their units.
 * @param {import('./things.js').Thing[]} things  @param {Map<number, Object>} spots  from `deckSpots`
 * @returns {Set<string>}
 */
export function closeEnough(things, spots) {
  const frame = sight(200);
  const isSpread = view => {
    const units = drawnUnits(view, spots);
    const apartM = units === view.units ? spreadM(view) : Math.max(...units.map(unit => distance(unit, view.units[0])));
    return (units.length > 1 || units !== view.units) && apartM * pixelsPerMetre(view) >= SPREAD_PX;
  };
  return new Set(things.filter(({ kind, view }) => kind === 'group' && inside(frame, where(view)) && isSpread(view))
    .map(thing => thing.key));
}

export function unitLayer() {
  const layer = markLayer('units', 610, 'mg-mark mg-unit-mark');
  return {
    draw({ things, close, spots, selection, selected, company, tables, touch }) {
      const wanted = new Map(), frame = sight(20), hold = selected && where(selected.view), reach = HOLD_PX / scale();
      const inTheWay = ({ x, y }) => hold && Math.hypot(x - hold.x, y - hold.y) < reach;
      for (const { key, view } of things) {
        if (!close.has(key)) continue;
        const lean = northDeg(view);
        for (const unit of drawnUnits(view, spots)) {
          if (wanted.size >= MOST || !inside(frame, where(unit)) || (!company.has(key) && inTheWay(where(unit)))) continue;
          const chosen = selection?.kind === 'unit' && selection.id === unit.id;
          wanted.set(`unit ${unit.id}`, { at: where(unit).at, html: unitLook(view.side).html, size: touch ? 36 : 26,
            look: chosen ? 'mg-on' : '', turnDeg: Math.round(unit.headingDeg + lean), grip: `unit ${unit.id}`,
            title: typeName(tables, view.category, unit.type), focusable: chosen,
            front: chosen ? 200000 : key === selected?.key ? 100000 : 0 });
        }
      }
      layer.draw(wanted);
    },
  };
}
