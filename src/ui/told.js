/** What the players are told of the enemy: the choice, and what the files leave out because of it. */
import { loadTables } from '../core/tables.js';
import { hasTextReadAtOnce } from '../core/triggers/check.js';
import { namesFor } from '../export/names.js';
import { LEVELS } from '../export/picture.js';
import { LANGUAGES } from '../export/words.js';
import { el } from './dom.js';
import { hasText, language, t } from './i18n.js';
import { note, segmented } from './kit.js';
import { groupTitle, sideOfPlayers } from './titles.js';
import { sideName } from './words.js';

/** What the briefing and the files are written with. A file of ours keeps its language, whatever that of the page.
 * @param {import('./app.js').App} app */
export const toldWith = app => ({ lang: app.work.lang ?? language(), intel: app.work.intel, side: sideOfPlayers(app),
  terrain: app.terrain });

let last = {};

/** What the players call the groups of the enemy, and what they must not read: gathered once for each state, for it takes a while.
 * @param {import('./app.js').App} app @returns {ReturnType<typeof namesFor>} */
function namesIn(app) {
  const { store: { state }, work: { intel } } = app, side = sideOfPlayers(app), lang = language();
  if (last.state !== state || last.intel !== intel || last.side !== side || last.lang !== lang) {
    last = { state, intel, side, lang, names: namesFor(state, { intel, side }, groupTitle) };
  }
  return last.names;
}

/** The name that the players know a group by, or null. @param {import('./app.js').App} app */
export const toldAs = (app, group) => namesIn(app).toldAs(group);

/** The names that they must not read, or null when nothing that they read could have one. @param {import('./app.js').App} app */
export const untoldIn = app => (hasTextReadAtOnce({ state: app.store.state, tables: loadTables() }) ? namesIn(app).untold : null);

/** @param {import('./app.js').App} app @param {() => void} onChange */
export function toldChoice(app, onChange) {
  const { work } = app, isForeign = work.file.lang && work.file.lang !== language();
  const change = changes => {
    app.setWork(changes);
    onChange();
  };
  return el('div', {},
    segmented({ label: t('told.title'), name: 'told', value: work.intel,
      options: LEVELS.map(value => ({ value, label: t(`told.${value}`) })), onChange: intel => change({ intel }) }),
    note(`${t(`told.${work.intel}.text`)} ${t('told.scope')}`), note(t('told.f10')),
    isForeign && segmented({ label: t('told.lang'), name: 'told.lang', value: work.lang ?? language(),
      options: LANGUAGES.map(value => ({ value, label: t(`told.lang.${value}`) })), onChange: lang => change({ lang }) }));
}

/** Nothing is wrong and there is nothing to do: it is only good to know. */
const FOR_INFORMATION = ['ROUTE_CHANGED', 'HOURS_CHANGED'];

/** What the exports say to whoever makes the mission: never in a file. @param {import('../export/picture.js').Warning[]} warnings */
export function warningsList(warnings) {
  const listOf = (look, some) => some.length > 0 && el('ul', { class: look },
    ...[...new Set(together(some).map(sentence))].map(text => el('li', {}, text)));
  const isInformation = ({ code }) => FOR_INFORMATION.includes(code);
  return warnings.length > 0 && el('div', {}, listOf('mg-warnings', warnings.filter(warning => !isInformation(warning))),
    listOf('mg-informations', warnings.filter(isInformation)));
}

/** What moves in the routes is explained once, for all the flights that it touches. */
function together(warnings) {
  const moved = warnings.filter(({ code }) => code === 'ROUTE_CHANGED');
  if (moved.length < 2) return warnings;
  const list = moved.map(({ params: { flight, points } }) => t('told.ROUTE_CHANGED_ALL.one', { flight, points: points.join(', '),
    n: points.length })).join(language() === 'fr' ? '\u202f; ' : '; ');
  return [...warnings.filter(warning => !moved.includes(warning)), { code: 'ROUTE_CHANGED_ALL', params: { list } }];
}

function sentence({ code, params }) {
  const values = Object.fromEntries(Object.entries(params).map(([name, value]) =>
    [name, Array.isArray(value) ? value.join(', ') : name === 'side' ? sideName(value).toLowerCase() : value]));
  const n = params.count ?? (params.points ?? params.channels)?.length ?? params.n;
  return hasText(`told.${code}`) ? t(`told.${code}`, { ...values, n }) : code;
}
