/** How hard the last draw is, in its section, and one step easier or harder: the same draw, with less or more to face. */
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { DIFFICULTIES, lastForm } from './asked.js';

const levelText = difficulty => t(`level.${difficulty}`).toLowerCase();

/** The same in two words, for what is folded: « Adversaire normal », or nothing. @param {Object} state */
export function levelSummary(state) {
  const { difficulty } = lastForm(state) ?? {};
  return DIFFICULTIES.includes(difficulty) ? `${t('order.enemy')} ${levelText(difficulty)}` : '';
}

/** @param {Object} state @param {import('./order.js').Generator} generator @returns {HTMLElement | null}  null without a draw */
export function levelRow(state, generator) {
  const { difficulty } = lastForm(state) ?? {}, at = DIFFICULTIES.indexOf(difficulty);
  if (at < 0) return null;
  const step = (name, next) => button({ label: t(`list.${name}`), name: `list.${name}`, disabled: !next,
    onClick: () => generator.atLevel(next) });
  return el('div', { class: 'mg-level', role: 'group', 'aria-label': t('order.difficulty') },
    el('span', {}, `${t('order.enemy')} `, el('b', {}, levelText(difficulty))),
    step('easier', DIFFICULTIES[at - 1]), step('harder', DIFFICULTIES[at + 1]));
}
