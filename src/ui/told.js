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

/** Nothing is wrong and there is nothing to do: it is only good to know. */
const FOR_INFORMATION = ['ROUTE_CHANGED'];

/** What the exports say to whoever makes the mission: never in a file. @param {import('../export/picture.js').Warning[]} warnings */
export function warningsList(warnings) {
  const listOf = (look, some) => some.length > 0 && el('ul', { class: look },
    ...[...new Set(some.map(sentence))].map(text => el('li', {}, text)));
  const isInformation = ({ code }) => FOR_INFORMATION.includes(code);
  return warnings.length > 0 && el('div', {}, listOf('mg-warnings', warnings.filter(warning => !isInformation(warning))),
    listOf('mg-informations', warnings.filter(isInformation)));
}

function sentence({ code, params }) {
  const values = Object.fromEntries(Object.entries(params).map(([name, value]) =>
    [name, Array.isArray(value) ? value.join(', ') : name === 'side' ? sideName(value).toLowerCase() : value]));
  return hasText(`told.${code}`) ? t(`told.${code}`, { ...values, n: params.count ?? params.points?.length ?? params.n }) : code;
}
