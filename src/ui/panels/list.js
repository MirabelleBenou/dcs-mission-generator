/** What is in the mission: by role for what was put here, by side and by kind for what came with the file. */
import { distance } from '../../core/geo.js';
import { loadTables } from '../../core/tables.js';
import { groups } from '../../core/views.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, section } from '../kit.js';
import { groupTitle, objectiveOf, targetTitle, titleOf } from '../titles.js';
import { groupLook, targetLook } from '../map/look.js';
import { sideMark } from '../side.js';
import { composition, distanceText, number } from '../words.js';
import { checksSection } from './checks.js';
import { drawnText, whyList } from './why.js';

const ROLES = ['objective', 'close', 'airDefence', 'fighters', 'patrol', 'friendly', 'placed'];
const KINDS = { vehicle: 'vehicle', static: 'static', plane: 'air', helicopter: 'air', ship: 'ship' };
const SIDES = ['red', 'blue', 'neutrals'];
const SHOWN = 30;
const isFlight = ({ category }) => category === 'plane' || category === 'helicopter';
/** Of the file, touched or not: only what was put here says where it comes from. */
export const fromFile = group => !group.meta?.source;

/**
 * @param {import('../app.js').App} app
 * @param {{ search: { text: string }, generator: import('./order.js').Generator, onClose: () => void }} options  `search` is kept from
 *   one drawing to the next
 */
export function missionList(app, { search, generator, onClose }) {
  const { state } = app.store, all = groups(state), objective = objectiveOf(state);
  const ours = all.filter(group => !fromFile(group)), theirs = all.filter(fromFile);
  const row = group => groupRow(app, group, objective);
  return el('div', {},
    heading(app, { all, theirs, objective, onClose }),
    all.length > 0 && facts(all, objective),
    checksSection(app),
    state.meta.generator && drawSection(state.meta.generator, generator),
    flights(ours, theirs, row),
    ...ROLES.map(role => rolePart(app, role, ours, row)),
    theirs.length > 0 && filePart(theirs, search, row));
}

function heading(app, { all, theirs, objective, onClose }) {
  const touched = theirs.filter(({ meta }) => meta?.touched).length;
  const file = theirs.length > 0 && [t('list.read', { n: theirs.length }), touched ? t('list.touched', { n: touched }) : t('list.untouched')];
  const about = file ? file.join(' ') : !all.length ? t('mission.empty') : objective ? t('list.objective', { objective: objective.title })
    : t('list.noObjective');
  return el('header', { class: 'mg-heading' },
    el('div', {}, el('h2', { tabindex: -1 }, titleOf(app) || t('mission.unnamed')), el('p', {}, about)),
    button({ label: t('mission.close'), quiet: true, onClick: onClose }));
}

/** What the last draw says of itself: its budget, why there, what found no place. */
function drawSection({ order, refused = [], summary }, generator) {
  const why = summary?.objective?.why ?? [];
  return section({ id: 'mission.draw', title: t('list.draw'), open: refused.length > 0,
    summary: summary ? t('list.budget', { points: summary.threatPoints, budget: summary.budget }) : t('order.seed.short', { seed: order.seed }), body: [
      why.length > 0 && whyList(why),
      refused.length > 0 && el('ul', { class: 'mg-warnings' }, ...refused.map(item => el('li', {}, drawnText(item)))),
      button({ label: t('list.changeOrder'), onClick: generator.open })].filter(Boolean) });
}

// ---- the numbers

function facts(all, objective) {
  const players = all.filter(group => group.players > 0), [first] = players;
  const ground = all.filter(({ category }) => category === 'vehicle').reduce((sum, { units }) => sum + units.length, 0);
  const last = [number(ground), t('list.groundUnits', { n: ground })];
  if (!objective || !first) {
    const seats = players.reduce((sum, group) => sum + group.players, 0);
    return factsRow([[number(all.length), t('list.groups', { n: all.length })], [number(seats), t('list.seats', { n: seats })], last]);
  }
  const there = first.route.findIndex(point => distance(point, objective) < 3000);
  return factsRow([[distanceText(distance(first, objective)), t('list.toObjective')],
    [there > 0 ? `${Math.round((first.route[there].etaS - first.route[0].etaS) / 60)} min` : '–', t('list.flightTime')], last]);
}

const factsRow = list => el('div', { class: 'mg-facts' }, ...list.map(([value, text]) => el('div', {}, el('b', {}, value), el('span', {}, text))));

// ---- the groups

function flights(ours, theirs, row) {
  const mine = ours.filter(group => isFlight(group) && group.players > 0), inFile = theirs.filter(({ players }) => players > 0);
  if (mine.length) return part(t('list.flights'), mine.map(row));
  const seats = inFile.reduce((sum, { players }) => sum + players, 0);
  return part(t('list.flights'), [note(inFile.length ? t('list.flightsInFile', { seats: number(seats), n: inFile.length }) : t('list.noFlights'))]);
}

function rolePart(app, role, ours, row) {
  const rows = ours.filter(group => roleOf(group) === role && !(isFlight(group) && group.players)).map(row);
  const targets = app.store.state.meta.targets.filter(target => targetRole(app.store.state, target) === role);
  const all = [...targets.map(target => targetRow(app, target)), ...rows];
  return all.length > 0 && part(t(`list.role.${role}`), all);
}

const roleOf = ({ meta }) => (ROLES.includes(meta.role) ? meta.role : 'placed');
const targetRole = ({ meta }, { id }) => (meta.objective?.target === id ? 'objective' : 'placed');
const part = (title, rows) => el('section', { class: 'mg-part' }, el('h3', {}, title), ...rows);

/** What a list row says of a group. */
export function groupRow(app, group, objective) {
  const title = groupTitle(group), more = group.meta?.template && title !== group.name ? `${group.name} · ` : '';
  const isObjective = objective?.ref.kind === 'group' && objective.ref.id === group.id;
  return row(app, { ref: { kind: 'group', id: group.id }, picture: drawing(groupLook(group, loadTables())), title: `${title}${group.meta?.touched ? ' ✎' : ''}`,
    detail: more + composition(group), distanceM: objective && !isObjective && !fromFile(group) ? distance(group, objective) : null });
}

function targetRow(app, target) {
  return row(app, { ref: { kind: 'target', id: target.id }, picture: drawing(targetLook(target)), title: targetTitle(app.store.state, target),
    detail: t('list.onMap'), distanceM: null });
}

function row(app, { ref, picture, title, detail, distanceM }) {
  const chosen = app.session.selection.get(), on = chosen?.kind === ref.kind && chosen.id === ref.id;
  return el('button', { type: 'button', class: 'mg-item', 'aria-current': on ? 'true' : null, onclick: () => {
    app.session.selection.set(ref);
    app.session.show(ref);
  } }, el('span', { class: 'mg-item-picture' }, picture), el('span', { class: 'mg-item-text' }, el('b', {}, title), el('small', {}, detail)),
  distanceM !== null && el('span', { class: 'mg-item-end' }, distanceText(distanceM)));
}

/** The drawing of a thing, as on the map. */
function drawing({ html }) {
  const holder = el('span', {});
  holder.innerHTML = html;                                    // made from codes of ours, never from a text of the file
  return holder;
}

// ---- what came with the file: maybe more than a thousand groups, folded, with a search

function filePart(theirs, search, row) {
  const lists = el('div', {});
  const draw = () => {
    const words = search.text.trim().toLowerCase();
    const found = words ? theirs.filter(group => `${group.name} ${composition(group)}`.toLowerCase().includes(words)) : theirs;
    lists.replaceChildren(...SIDES.flatMap(side => ['vehicle', 'static', 'air', 'ship'].map(kind =>
      kindPart(found.filter(group => group.side === side && KINDS[group.category] === kind), side, kind, Boolean(words), row))).filter(Boolean),
    found.length ? '' : note(t('list.nothingFound')));
  };
  const field = el('input', { type: 'search', name: 'search', placeholder: t('list.search'), 'aria-label': t('list.search'), autocomplete: 'off',
    oninput: () => {
      search.text = field.value;
      draw();
    } });
  field.value = search.text;
  draw();
  return el('section', { class: 'mg-part' }, el('h3', {}, t('list.inFile')), el('div', { class: 'mg-field mg-search' }, field), lists);
}

function kindPart(found, side, kind, open, row) {
  if (!found.length) return null;
  const more = found.length - SHOWN;
  const title = el('span', {}, sideMark(side), ` ${t(`list.kind.${kind}`)}`);
  return section({ id: `file.${side}.${kind}${open ? '.found' : ''}`, title, summary: number(found.length), open,
    body: [...found.slice(0, SHOWN).map(row), more > 0 && note(t('list.more', { n: more }))].filter(Boolean) });
}
