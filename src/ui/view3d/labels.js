/** The names of the groups above the table: each on its own, or not at all when there is no room. */
import { isLife } from '../../core/life.js';
import { el } from '../dom.js';
import { SIDE_COLOURS } from '../map/look.js';
import { groupTitle } from '../titles.js';
import { distanceText } from '../units.js';
import { footOf } from './units.js';
import { clamp } from './vectors.js';

const ABOVE_PX = [56, 84, 112];                // how far over its group a name may be
const PIN_PX = 28;
const TALL_PX = 27, GAP_PX = 4, EDGE_PX = 6;
const BUILDING_NAMED_M = 700;                  // from further, the names of the buildings would cover those of the units

/**
 * @typedef {{ id: number, title: string, colour: string, rank: number, unit: import('./units.js').ViewUnit,
 *   units: import('./units.js').ViewUnit[] }} Named  a group with a name; `unit`: the one in its middle; the lowest rank is served first
 *
 * @typedef {{ left: number, top: number, wide: number, tall: number }} Room  in pixels of the view
 */

/** @param {(id: number) => void} choose */
export function createLabels(choose) {
  const element = el('div', { class: 'mg-3d-labels' }), labels = new Map();

  const make = ({ id, title, colour }) => {
    const far = el('span', { hidden: true });
    const button = el('button', { type: 'button', class: 'mg-3d-label', onclick: () => choose(id) }, title, far);
    button.style.setProperty('--side', colour);
    element.append(button);
    return { button, far, title, colour, width: 0 };
  };

  return {
    element,

    /** @param {Named[]} named */
    write(named) {
      for (const [id, label] of labels) {
        const now = named.find(group => group.id === id);
        if (now?.title === label.title && now.colour === label.colour) continue;
        label.button.remove();
        labels.delete(id);
      }
      for (const group of named) if (!labels.has(group.id)) labels.set(group.id, make(group));
    },

    /** The letters have changed: each name is measured again. */
    measure() {
      for (const label of labels.values()) label.width = 0;
    },

    /**
     * Puts each name over its group, the nearest first.
     * @param {Named[]} named @param {import('./camera.js').Camera} camera
     * @param {{ chosen: import('./units.js').ViewUnit|null, isHeld: (id: number) => boolean, isHidden: (unit: Object) => boolean,
     *   covered: Room[], heights?: number[] }} about  no name for a group that is in hand, and none over the pin of the chosen unit;
     *   `covered`: where the view says something else; `heights`: more of them for a view that names units which stand together
     */
    place(named, camera, about) {
      const { chosen, isHeld, isHidden, covered, heights = ABOVE_PX } = about;
      const { width, height, outdoors, stretch } = camera.frame, taken = chosen ? [...covered, pinOf(chosen, camera)] : [...covered];
      const spots = named.map(group => {
        const { x, z, shape } = group.unit;
        return { group, at: camera.toScreen([x, footOf(group.unit, stretch) + shape.heightM * 1.5, z]) };
      });
      spots.sort((a, b) => a.group.rank - b.group.rank || a.at[2] - b.at[2]);
      for (const { group, at: [x, y, ahead] } of spots) {
        const label = labels.get(group.id), { button, far } = label;
        const inside = ahead > 0 && (!group.rank || ahead < BUILDING_NAMED_M) && x > GAP_PX && x < width - GAP_PX && y > 30
          && y < height - 10;
        const text = outdoors > 0.5 ? distanceText(camera.distanceTo(group.unit)) : '';
        if (inside && (far.textContent !== text || !label.width)) {
          far.textContent = text;
          far.hidden = !text;
          button.hidden = false;
          label.width = button.offsetWidth;
        }
        const room = inside && !isHeld(group.id) && roomFor(label.width, [x, y], width, taken, heights);
        button.hidden = !room;
        if (!room) continue;
        taken.push(room);
        button.style.transform = `translate(${Math.round(room.left)}px, ${Math.round(room.top)}px)`;
        button.classList.toggle('mg-3d-hidden', outdoors > 0.5 && isHidden(group.unit));
      }
    },
  };
}

function pinOf(unit, camera) {
  const { x, z, shape } = unit, [left, top] = camera.toScreen([x, footOf(unit, camera.frame.stretch) + shape.heightM, z]);
  return { left: left - PIN_PX / 2, top: top - 1.5 * PIN_PX, wide: PIN_PX, tall: PIN_PX };
}

function roomFor(wide, [x, y], width, taken, heights) {
  const left = clamp(x - wide / 2, EDGE_PX, Math.max(EDGE_PX, width - wide - EDGE_PX));
  const free = top => top > GAP_PX && !taken.some(other => left < other.left + other.wide + GAP_PX && left + wide + GAP_PX > other.left
    && top < other.top + other.tall && top + TALL_PX > other.top);
  const top = heights.map(above => y - above).find(free);
  return top === undefined ? null : { left, top, wide, tall: TALL_PX };
}

/** The groups that are named: a site of several groups goes by its main one, and buildings give way to units. */
export function namedGroups(units) {
  const byGroup = new Map();
  for (const unit of units) byGroup.set(unit.group, [...(byGroup.get(unit.group) ?? []), unit]);
  return [...byGroup].filter(([group]) => !group.meta?.set && !isLife(group)).map(([group, mates]) => {
    const mean = axis => mates.reduce((sum, unit) => sum + unit[axis], 0) / mates.length, [x, z] = [mean('x'), mean('z')];
    const far = unit => Math.hypot(unit.x - x, unit.z - z);
    return { id: group.id, title: groupTitle(group), colour: SIDE_COLOURS[group.side], rank: group.category === 'static' ? 1 : 0,
      units: mates, unit: mates.reduce((best, unit) => (far(unit) < far(best) ? unit : best)) };
  });
}
