/** What the players are told of the enemy: the choice, and what the files leave out because of it. */
import { LEVELS } from '../export/picture.js';
import { el } from './dom.js';
import { hasText, t } from './i18n.js';
import { note, segmented } from './kit.js';
import { sideName } from './words.js';

/** @param {import('./app.js').App} app @param {() => void} onChange */
export const toldChoice = (app, onChange) => el('div', {},
  segmented({ label: t('told.title'), name: 'told', value: app.work.intel,
    options: LEVELS.map(value => ({ value, label: t(`told.${value}`) })),
    onChange: intel => {
      app.setWork({ intel });
      onChange();
    } }),
  note(`${t(`told.${app.work.intel}.text`)} ${t('told.scope')}`));

/** What the exports say to whoever makes the mission: never in a file. @param {import('../export/picture.js').Warning[]} warnings */
export function warningsList(warnings) {
  const said = [...new Set(warnings.map(sentence))];
  return said.length > 0 && el('ul', { class: 'mg-warnings' }, ...said.map(text => el('li', {}, text)));
}

function sentence({ code, params }) {
  const values = Object.fromEntries(Object.entries(params).map(([name, value]) =>
    [name, Array.isArray(value) ? value.join(', ') : name === 'side' ? sideName(value).toLowerCase() : value]));
  return hasText(`told.${code}`) ? t(`told.${code}`, { ...values, n: params.count ?? params.n }) : code;
}
