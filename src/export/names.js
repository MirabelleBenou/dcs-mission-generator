/** What the players call the groups of the enemy, for the texts that they read in the game: what may be written there, and what may not. */
import { groups } from '../core/views.js';
import { pictureOf } from './picture.js';
import { systemsOf } from './systems.js';

/**
 * @param {import('../core/state.js').State} state
 * @param {{ intel?: import('./picture.js').Intel, side?: 'blue' | 'red' }} options
 * @param {(group: object) => string} titleOf  how the screen calls a group: whoever makes the mission may write it as he sees it there
 * @returns {{ toldAs: (group: object) => string | null, untold: import('../core/triggers/check.js').Untold }}  `toldAs`: the weapon as the
 *   briefing names it, or null for a group that the players do not know
 */
export function namesFor(state, { intel, side: wanted }, titleOf) {
  const { picture, known } = pictureOf(state, { intel, side: wanted }),
    { side } = picture;
  const enemy = groups(state).filter((g) => g.side !== side && g.side !== 'neutrals' && g.units.length && !g.dead);
  const systems = ({ units }) => systemsOf(units.map(({ type }) => type)).map(({ label }) => label),
    title = (g) => (titleOf(g) === g.name ? [] : [titleOf(g)]); // the name of a group is a secret, even of one that the briefing tells
  const words = (g) => [...systems(g), ...title(g)],
    names = (g) => [g.name, ...g.units.map(({ name }) => name)].map((name) => name.trim()).filter(Boolean);
  const said = new Set(enemy.filter(({ id }) => known.has(id)).flatMap(words));
  const hidden = [...enemy.filter(({ id }) => !known.has(id)).flatMap(words), ...enemy.flatMap(names)].filter((name) => !said.has(name));
  return {
    toldAs: (group) => (known.has(group.id) && words(group)[0]) || null,
    untold: { side, names: intel === 'exact' ? [] : [...new Set(hidden)] },
  };
}
