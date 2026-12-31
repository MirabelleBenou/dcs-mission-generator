/** What the window of the templates offers beside the groups of the ground and of the sea: the aircraft that serve the others. */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button } from '../../kit.js';

const PICTURES = { awacs: 'radar', tanker: 'flight' };

/** @param {(kind: 'awacs' | 'tanker') => void} onChoose */
export const airRow = onChoose => el('div', { class: 'mg-field mg-air', role: 'group', 'aria-label': t('support.group') },
  el('span', { class: 'mg-label' }, t('support.group')),
  el('div', { class: 'mg-row' }, ...Object.entries(PICTURES).map(([kind, icon]) => button({ label: t(`support.${kind}`), icon,
    name: `templates.${kind}`, onClick: () => onChoose(kind) }))));
