/** The checks, each in one line: what is wrong first, with the thing it is about one touch away. */
import { check } from '../../core/checks.js';
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { section } from '../kit.js';
import { fuelAtCheck } from './fuel.js';
import { act } from './run.js';
import { groupOfRef, groupTitle } from '../titles.js';
import { written } from '../refusals.js';
import { untoldIn } from '../told.js';
import { openById, repairButton } from './triggers/sentence.js';
import { listed } from './triggers/write.js';
import { firstText } from '../words.js';

const ORDER = ['toSee', 'good', 'notLooked'];
const stateIs = wanted => ({ state }) => state === wanted;

/** What is wrong comes first, what nobody looked at last. @param {import('../app.js').App} app */
export function checksOf(app) {
  const { store, terrain } = app, all = check(store.state, { terrain, tables: loadTables(), untold: untoldIn(app) });
  return ORDER.flatMap(state => all.filter(stateIs(state)));
}

/** « 15 sur 15 », « 13 bons, 2 à voir »: what nobody could look at is counted apart, never as good. */
export function checksSummary(checks) {
  const [wrong, good, unlooked] = ORDER.map(state => checks.filter(stateIs(state)).length);
  const said = wrong ? t('check.someWrong', { n: good, wrong }) : good ? t('check.allGood', { good }) : '';
  return [said, unlooked && t('check.unlooked', { n: unlooked })].filter(Boolean).join(', ');
}

/** The section of the list. @param {import('../app.js').App} app @param {ReturnType<typeof checksOf>} checks */
export function checksSection(app, checks) {
  return section({ id: 'mission.checks', title: t('mission.checks'), summary: checksSummary(checks), open: checks.some(stateIs('toSee')),
    body: [el('ul', { class: 'mg-checks' }, ...checks.map(item => line(app, item)))] });
}

/** « Nos tables ne connaissent pas : … »: what lacked, by its name when the check says it. */
export const whyNotLooked = (why, params = {}, code = '') =>
  firstText([params.types && `check.notLooked.${why}.named.${code}`, params.types && `check.notLooked.${why}.named`,
    `check.notLooked.${why}`].filter(Boolean), written(params));

/** What a check found wrong: the first thing, and how many others. @param {{ code: string, params: Object }} check */
export function wrongText({ code, params }) {
  const [first = {}, ...others] = params.found ?? [];
  const textOf = one => firstText([`check.${code}.${one.why ?? one.code}`, `check.${code}.wrong`, 'check.other.wrong'],
    { n: one.points, ...written(one) });
  // what is not of its year is named, every one of it: « and one other » would hide which
  if (NAMES_ALL.has(code)) return [...new Set([first, ...others].map(textOf))].join(' ');
  return [textOf(first), others.length > 0 && t('check.others', { n: others.length })].filter(Boolean).join(' ');
}

const NAMES_ALL = new Set(['TOO_RECENT']);

const sign = (state, mark) => el('i', { role: 'img', 'aria-label': t(`check.${state}`) }, mark);

function line(app, { code, state, why, params, refs }) {
  const title = el('b', {}, firstText([`check.${code}`, 'check.other'], { code }));
  if (state === 'good') return el('li', {}, sign('good', '✓'), title);
  if (state === 'notLooked') {
    return el('li', { class: 'mg-unlooked' }, sign('notLooked', '–'), title,
      el('span', {}, whyNotLooked(why, params, code)));
  }
  if (code === 'TOO_FAR') return el('li', { class: 'mg-wrong' }, sign('wrong', '⚠'), title, ...eachFlight(app, { code, params, refs }));
  const [first = {}] = params.found ?? [];
  return el('li', { class: 'mg-wrong' }, sign('wrong', '⚠'), title,
    el('span', {}, wrongText({ code, params })),
    el('span', { class: 'mg-links' }, ...linked(app, code, refs).map(group => el('button', { type: 'button', class: 'mg-link',
      onclick: () => goTo(app, group) }, groupTitle(group))),
      first.fix && el('button', { type: 'button', class: 'mg-link', name: `check.fix.${code}`,
        onclick: () => act(app, first.fix.op, first.fix.input, 'op.fix') }, t(`check.${code}.fix`, written(first))),
      first.sentenceId && el('button', { type: 'button', class: 'mg-link', name: 'check.sentence',
        onclick: () => openById(app, first.sentenceId) }, t('check.sentence')),
      first.sentenceId && repairAt(app, first)));
}

/** The gesture that puts a sentence right, beside what the check says of it. */
function repairAt(app, { sentenceId, code, ...params }) {
  const sentence = listed(app).sentences.find(({ id }) => id === sentenceId);
  return sentence && repairButton(app, sentence, { code, params }, `check.fix.${code}`);
}

/** A flight has its own sentence and its own way out: one that goes by the tanker says nothing of the others. */
const eachFlight = (app, { code, params, refs }) => params.found.flatMap((found, i) => {
  const group = groupOfRef(app.store.state, refs[i]), fuel = fuelAtCheck(app, found, group?.id);
  return [el('span', {}, [wrongText({ code, params: { found: [found] } }), fuel.text].filter(Boolean).join(' ')),
    el('span', { class: 'mg-links' }, group && el('button', { type: 'button', class: 'mg-link', onclick: () => goTo(app, group) },
      groupTitle(group)), fuel.action)];
});

/** The groups that a check leads to: the first few, or all of them when all are named. */
const linked = (app, code, refs) => distinctGroups(app.store.state, refs).slice(0, NAMES_ALL.has(code) ? refs.length : 4);

function goTo({ session }, { id }) {
  session.selection.set({ kind: 'group', id });
  session.show({ kind: 'group', id });
}

function distinctGroups(state, refs) {
  return [...new Map(refs.map(ref => groupOfRef(state, ref)).filter(Boolean).map(group => [group.id, group])).values()];
}
