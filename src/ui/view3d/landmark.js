/** Where the view goes when nothing is chosen. No DOM. */
import { groups } from '../../core/views.js';

/** The objective of the mission, else its largest group; null on an empty map. @returns {{ x: number, y: number } | null} */
export function landmarkOf(state) {
  const all = groups(state).filter(group => group.units.length), { group, target } = state.meta.objective ?? {};
  const at = all.find(({ id }) => id === group) ?? state.meta.targets.find(({ id }) => id === target)
    ?? all.toSorted((a, b) => b.units.length - a.units.length)[0];
  return at ? { x: at.x, y: at.y } : null;
}
