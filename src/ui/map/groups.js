/** The groups and the targets, each by its symbol. Those that would cover each other fold under one of them. */
import { map } from '../rp.js';
import { groupLook, targetLook } from './look.js';
import { markLayer } from './marks.js';
import { fold } from './things.js';
import { isLocked } from '../sets.js';
import { inside, scale, sight, where } from './where.js';

const FOLD_PX = 38;                // the width of a symbol
const FOLD_CLOSE_PX = 12; // from close, what is on an apron comes apart
const CLOSE_ZOOM = 15, OPEN_ZOOM = 17;

const foldDistance = zoom => (zoom >= OPEN_ZOOM ? 0 : zoom >= CLOSE_ZOOM ? FOLD_CLOSE_PX : FOLD_PX);

/**
 * The things that stay in sight, each with those under it: `{ thing, x, y, under }`, in pixels of the current zoom. A site in several
 * groups is one symbol, that of its main group, until one is close enough to tell them apart.
 */
export function leadsOf(things, selected) {
  const by = scale(), frame = sight(60), zoom = map().getZoom();
  const apart = zoom >= CLOSE_ZOOM ? things : things.filter(thing => !thing.view.meta?.set || thing === selected);
  const placed = apart.map(thing => ({ thing, x: where(thing.view).x * by, y: where(thing.view).y * by }));
  return fold(placed, foldDistance(zoom), new Set(selected ? [selected.key] : []))
    .filter(({ thing }) => inside(frame, where(thing.view)));
}

export function groupLayer() {
  const layer = markLayer('groups', 605, 'mg-mark');
  return {
    draw({ leads, close, selected, contours, many, tables, touch, nameOf, editing, proposed }) {
      const lined = new Set(contours.map(({ grip }) => grip)), isTaken = thing => many.has(thing.key);
      layer.draw(new Map(leads.map(({ thing, under }) => {
        const { key, view, objective, rank } = thing, chosen = thing === selected;
        const { html, size } = thing.kind === 'target' ? targetLook(view, { objective }) : groupLook(view, tables, { objective });
        // once a line goes around it, a ring on its symbol would say that one unit is in hand
        const all = [thing, ...under], taken = all.filter(isTaken).length;
        const classes = { 'mg-on': (chosen && !contours.length) || (taken === all.length && !lined.has(key)),
          'mg-some': taken > 0 && taken < all.length, 'mg-faded': close.has(key), 'mg-folded': under.length > 0,
          'mg-locked': editing && isLocked(view), 'mg-proposed': proposed && all.some(one => proposed.keys.has(one.key)),
          'mg-same': proposed && !all.some(one => proposed.keys.has(one.key)) };
        const look = Object.keys(classes).filter(name => classes[name]).join(' ');
        return [key, { at: where(view).at, html, size: Math.max(size, touch ? 44 : 34), look, grip: key, title: nameOf(thing, under.length),
          focusable: chosen, front: chosen ? 200000 : Math.round(rank * 10) }];
      })));
    },
  };
}
