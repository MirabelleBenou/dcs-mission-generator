/** The checks, each in one line: what is wrong first, with the thing it is about one touch away. */
import { check } from '../../core/checks.js';
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { section } from '../kit.js';
import { groupOfRef, groupTitle } from '../names.js';
import { firstText, number, sideName, typeName } from '../words.js';

/** @param {import('../app.js').App} app @returns {Object[]}  what `check` of src/core gives, what is wrong first */
export function checksOf({ store, terrain }) {
  const all = check(store.state, { terrain, tables: loadTables() });
  return [...all.filter(({ ok }) => !ok), ...all.filter(({ ok }) => ok)];
}

/** « 15 sur 15 », or « 13 bons, 2 à voir ». */
export function checksSummary(checks) {
  const wrong = checks.filter(({ ok }) => !ok).length, good = checks.length - wrong;
  return wrong ? t('check.someWrong', { good, wrong }) : t('check.allGood', { good });
}

/** The section of the list. @param {import('../app.js').App} app */
export function checksSection(app) {
  const checks = checksOf(app);
  return section({ id: 'mission.checks', title: t('mission.checks'), summary: checksSummary(checks), open: checks.some(({ ok }) => !ok),
    body: [el('ul', { class: 'mg-checks' }, ...checks.map(item => line(app, item)))] });
}

function line(app, { code, ok, params, refs }) {
  const title = firstText([`check.${code}`, 'check.other'], { code });
  if (ok) return el('li', {}, el('i', { 'aria-label': t('check.good') }, '✓'), el('b', {}, title));
  const [first = {}, ...others] = params.found ?? [];
  const about = el('span', {}, firstText([`check.${code}.${first.why}`, `check.${code}.wrong`, 'check.other.wrong'], written(first)),
    others.length > 0 && ` ${t('check.others', { n: others.length })}`);
  return el('li', { class: 'mg-wrong' }, el('i', { 'aria-label': t('check.wrong') }, '⚠'), el('b', {}, title), about,
    el('span', { class: 'mg-links' }, ...distinctGroups(app.store.state, refs).slice(0, 4).map(group => el('button', { type: 'button',
      class: 'mg-link', onclick: () => goTo(app, group) }, groupTitle(group)))));
}

function goTo({ session }, { id }) {
  session.selection.set({ kind: 'group', id });
  session.show({ kind: 'group', id });
}

function distinctGroups(state, refs) {
  return [...new Map(refs.map(ref => groupOfRef(state, ref)).filter(Boolean).map(group => [group.id, group])).values()];
}

const WRITTEN = { type: type => typeName(type), side: sideName, detour: number };
const written = params => Object.fromEntries(Object.entries(params).map(([name, value]) =>
  [name, value !== null && WRITTEN[name] ? WRITTEN[name](value) : value]));
