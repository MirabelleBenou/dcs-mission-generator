/** How hard the last draw is, beside what it placed, and one step easier or harder: the same draw, with less or more to face. */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { DIFFICULTIES, lastForm } from './asked.js';

/** @param {Object} state @param {import('./order.js').Generator} generator @returns {HTMLElement | null}  null without a draw */
export function levelRow(state, generator) {
  const { difficulty } = lastForm(state) ?? {}, at = DIFFICULTIES.indexOf(difficulty);
  if (at < 0) return null;
  const step = (name, next) => button({ label: t(`list.${name}`), name: `list.${name}`, disabled: !next,
    onClick: () => generator.atLevel(next) });
  return el('div', { class: 'mg-level', role: 'group', 'aria-label': t('order.difficulty') },
    el('span', {}, `${t('order.enemy')} `, el('b', {}, t(`level.${difficulty}`).toLowerCase())),
    step('easier', DIFFICULTIES[at - 1]), step('harder', DIFFICULTIES[at + 1]));
}
