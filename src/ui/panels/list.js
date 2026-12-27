/** What is in the mission: by role for what was put here, by side and by kind for what came with the file. */
import { distance } from '../../core/geo.js';
import { minutesOf } from '../../core/player-checks.js';
import { loadTables } from '../../core/tables.js';
import { clock, groups } from '../../core/views.js';
import { storyOf } from '../../export/story.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, notice, section } from '../kit.js';
import { warningText } from '../refusals.js';
import { showOnMap } from '../rp.js';
import { countOf, piecesText, setOf, setTitle } from '../sets.js';
import { groupTitle, nameAfterTitle, objectiveOf, targetTitle, titleOf } from '../titles.js';
import { groupLook, targetLook } from '../map/look.js';
import { sideMark } from '../side.js';
import { distanceText } from '../units.js';
import { composition, hourText, number } from '../words.js';
import { checksOf, checksSection } from './checks.js';
import { drawnText, reasonsNow, whyList } from '../why.js';

const ROLES = ['objective', 'close', 'airDefence', 'fighters', 'patrol', 'friendly', 'placed'];
const KINDS = { vehicle: 'vehicle', static: 'static', plane: 'air', helicopter: 'air', ship: 'ship' };
const SIDES = ['red', 'blue', 'neutrals'];
const SHOWN = 30;
const isFlight = ({ category }) => category === 'plane' || category === 'helicopter';
/** Of the file, touched or not: only what was put here says where it comes from. */
export const fromFile = group => !group.meta?.source;

/**
 * @param {import('../app.js').App} app
 * @param {{ search: { text: string }, unfolded: Set<string>, generator: import('./order.js').Generator, onClose: () => void }} options
 *   `search` and `unfolded`, the keys of the sets that show their pieces, are kept from one drawing to the next
 */
export function missionList(app, { search, unfolded, generator, onClose }) {
  const { state } = app.store, all = groups(state), objective = objectiveOf(state), story = toldBy(state, all);
  const ours = all.filter(group => !fromFile(group)), theirs = all.filter(fromFile);
  // a column is met on its way: what is near it is near that place, and not near its start
  const met = objective && { ...objective, ...story?.place }, way = wayThere(state, all, met);
  const context = { objective: met, unfolded, redraw: () => app.show('mission') }, row = group => groupRow(app, group, context);
  const checks = checksOf(app), far = stillTooFar(state, checks);
  return el('div', {},
    heading(app, { all, theirs, objective, onClose }),
    state.archive && strangeThings(app.store),
    all.length > 0 && facts(state, all, way),
    far && el('div', { class: 'mg-notice mg-far', role: 'note' }, drawnText(far)),
    checksSection(app, checks),
    state.meta.generator && drawSection(app.store, { story, way, far }, generator),
    flights(ours, theirs, row),
    ...ROLES.map(role => rolePart(app, role, ours, context)),
    theirs.length > 0 && filePart(theirs, search, row));
}

function heading(app, { all, theirs, objective, onClose }) {
  const touched = theirs.filter(({ meta }) => meta?.touched).length;
  const file = theirs.length > 0 && [t('list.read', { n: theirs.length }), touched ? t('list.touched', { n: touched })
    : t('list.untouched')];
  const about = file ? file.join(' ') : !all.length ? t('mission.empty') : objective ? t('list.objective', { objective: objective.title })
    : t('list.noObjective');
  return el('header', { class: 'mg-heading' },
    el('div', {}, el('h2', { tabindex: -1 }, titleOf(app) || t('mission.unnamed')), el('p', {}, about)),
    button({ label: t('mission.close'), quiet: true, onClick: onClose }));
}

const saidOfFile = new WeakMap();

/** What the user should know of a file that comes from outside: a module it needs, a newer DCS, units that are not known here. */
function strangeThings(store) {
  const { archive } = store.state;
  if (!saidOfFile.has(archive)) saidOfFile.set(archive, store.run('describe_mission', {}).warnings);
  const said = saidOfFile.get(archive);
  return said.length > 0 && el('ul', { class: 'mg-warnings' }, ...said.map(warning => el('li', {}, warningText(warning))));
}

/** What the last draw says of the mission, as long as nobody moved what it is about; or null. */
const toldBy = (state, all) => (state.meta.generator ? storyOf(state, all, state.meta.generator.order?.side ?? 'blue') : null);

/** What the mission is won with, and the hour that matters. */
function outcome(state, { genre, stance, atS, end, stops, waves, startUpMin }) {
  const { startS } = clock(state), { summary } = state.meta.generator, hour = seconds => hourText(startS + seconds);
  const flown = startUpMin ? (summary.flights ?? []).map(({ overS }) => overS) : [], over = flown.length ? hour(Math.min(...flown)) : '';
  const site = summary.kind === 'earlyWarning' ? 'radar' : 'site';
  const variant = { support: stance, interdiction: stops && 'stops', airDefence: site }[genre];
  const said = [t(['success', genre, variant].filter(Boolean).join('.'), end ? { hour: hour(end.atS) } : {})];
  if (genre === 'support' && atS) said.push(t(over ? 'hours.support' : 'hours.support.alone', { hour: hour(atS), over }));
  if (genre === 'interdiction') said.push(t(stops ? 'hours.interdiction.stops' : 'hours.interdiction', { hour: hour(atS) }));
  if (genre === 'airDefence' && over) said.push(t('hours.airDefence', { over }));
  if (waves.length > 1) said.push(t('hours.later', { minutes: Math.round(waves[1].afterS / 60) }));
  return notice({ title: t('success.title'), text: said.join(' ') });
}

/** What the draw says of a way that no session holds, and how to make it fit: before all the rest, for as long as the checks agree. */
const stillTooFar = ({ meta: { generator } }, checks) => checks.some(({ code, state }) => code === 'TOO_FAR' && state === 'toSee')
  && generator?.refused?.find(({ code }) => code === 'TOO_FAR_FOR_SESSION');

/** What the last draw says of itself, but for what was said above: what it is won with, its budget, why there, what found no place. */
function drawSection(store, { story, way, far }, generator) {
  const { state } = store, { order, refused: all = [], summary } = state.meta.generator, refused = all.filter(item => item !== far);
  const why = reasonsNow(store, null, summary?.objective?.why ?? []).map(reason => asFlown(reason, way));
  return section({ id: 'mission.draw', title: t('list.draw'), open: refused.length > 0 || Boolean(story?.startUpMin),
    summary: summary ? t('list.budget', { points: summary.threatPoints + (summary.alreadyThere ?? 0), budget: summary.budget })
      : t('order.seed.short', { seed: order.seed }), body: [
      story && outcome(state, story),
      why.length > 0 && whyList(why),
      refused.length > 0 && el('ul', { class: 'mg-warnings' }, ...refused.map(item => el('li', {}, drawnText(item)))),
      summary?.unspent?.points > 0 && note(t(`unspent.${summary.unspent.code}`, { n: summary.unspent.points })),
      button({ label: t('list.changeOrder'), onClick: generator.open })].filter(Boolean) });
}

// ---- the numbers

/** From the first flight of players to the objective: how far, in how long once on its way there (or null), and from which airfield. */
function wayThere(state, all, objective) {
  const first = all.find(({ players }) => players > 0);
  if (!objective || !first) return null;
  const there = first.route.findIndex(point => distance(point, objective) < 3000);
  return { distanceM: distance(first, objective), minutes: there > 0 ? minutesOf(first.route.slice(0, there + 1)) : null,
    base: loadTables().theatres.theatres[state.theatre]?.airports[first.route[0]?.airbaseId] };
}

/** The draw counted from the middle of the airfield, before anything was placed: on the screen, one way has one length. */
const asFlown = (reason, way) => (reason.code === 'FLIGHT_FROM_BASE' && way?.base === reason.params.base
  ? { ...reason, params: { ...reason.params, distanceM: way.distanceM, minutes: way.minutes ?? reason.params.minutes } } : reason);

function facts(state, all, way) {
  const players = all.filter(group => group.players > 0);
  const ground = all.filter(({ category }) => category === 'vehicle').reduce((sum, { units }) => sum + units.length, 0);
  const last = [number(ground), t('list.groundUnits', { n: ground })];
  if (!way) {
    const seats = players.reduce((sum, group) => sum + group.players, 0);
    const count = countOf(state), grouped = count.sets < count.groups;
    const what = grouped ? `${t('list.sets', { n: count.sets })}, ${t('count.groups', { n: count.groups })}`
      : t('list.groups', { n: count.groups });
    return factsRow([[number(count.sets), what], [number(seats), t('list.seats', { n: seats })], last]);
  }
  return factsRow([[distanceText(way.distanceM), t('list.toObjective')],
    [way.minutes === null ? '–' : `${way.minutes} min`, t('list.flightTime')], last]);
}

const factsRow = list => el('div', { class: 'mg-facts' },
  ...list.map(([value, text]) => el('div', {}, el('b', {}, value), el('span', {}, text))));

// ---- the groups

function flights(ours, theirs, row) {
  const mine = ours.filter(group => isFlight(group) && group.players > 0), inFile = theirs.filter(({ players }) => players > 0);
  if (mine.length) return part(t('list.flights'), mine.map(row));
  const seats = inFile.reduce((sum, { players }) => sum + players, 0);
  return part(t('list.flights'), [note(inFile.length ? t('list.flightsInFile', { seats: number(seats), n: inFile.length })
    : t('list.noFlights'))]);
}

function rolePart(app, role, ours, context) {
  const { state } = app.store, sets = new Set(ours.filter(group => !(isFlight(group) && group.players)).map(({ id }) => setOf(state, id)));
  const rows = [...sets].filter(({ main }) => roleOf(main) === role).map(set => setRow(app, set, context));
  const targets = state.meta.targets.filter(target => targetRole(state, target) === role).map(target => targetRow(app, target));
  return (targets.length > 0 || rows.length > 0) && part(t(`list.role.${role}`), [...targets, ...rows]);
}

const roleOf = ({ meta }) => (ROLES.includes(meta?.role) ? meta.role : 'placed');
const targetRole = ({ meta }, { id }) => (meta.objective?.target === id ? 'objective' : 'placed');
const part = (title, rows) => el('section', { class: 'mg-part' }, el('h3', {}, title), ...rows);

/** A set takes one line, which unfolds to choose one of its pieces. Touching the line chooses the main one and shows all of them. */
function setRow(app, set, context) {
  const { key, main, members } = set, { unfolded, redraw } = context;
  if (members.length === 1) return groupRow(app, main, context);
  const open = unfolded.has(key), name = setTitle(set), ref = { kind: 'group', id: main.id };
  const toggle = () => {
    if (!unfolded.delete(key)) unfolded.add(key);
    redraw();
  };
  const line = row(app, { ref, picture: drawing(groupLook(main, loadTables())), title: `${name}${members.some(isTouched) ? ' ✎' : ''}`,
    detail: joined(nameAfterTitle(main), piecesText(members)), distanceM: awayFrom(context.objective, main),
    show: () => showOnMap(members) });
  const fold = button({ label: t(open ? 'list.fold' : 'list.unfold', { name }), icon: open ? 'up' : 'down', iconOnly: true, quiet: true,
    name: `set.${key}`, onClick: toggle });
  fold.setAttribute('aria-expanded', String(open));
  return el('div', { class: 'mg-set' }, el('div', { class: 'mg-set-line' }, line, fold),
    open && el('div', { class: 'mg-set-pieces' }, ...members.map(group => pieceRow(app, group))));
}

const joined = (...parts) => parts.filter(Boolean).join(' · ');

/** Touched here, a group of a set is in hand by itself. */
const pieceRow = (app, group) => row(app, { ref: { kind: 'group', id: group.id, alone: true },
  picture: drawing(groupLook(group, loadTables())),
  title: group.name, detail: composition(group), distanceM: null });

const isTouched = ({ meta }) => Boolean(meta?.touched);
const awayFrom = (objective, group) => (objective && !(objective.ref.kind === 'group' && objective.ref.id === group.id)
  ? distance(group, objective) : null);

function groupRow(app, group, { objective }) {
  const title = groupTitle(group);
  return row(app, { ref: { kind: 'group', id: group.id }, picture: drawing(groupLook(group, loadTables())),
    title: `${title}${isTouched(group) ? ' ✎' : ''}`, detail: joined(nameAfterTitle(group), composition(group)),
    distanceM: fromFile(group) ? null : awayFrom(objective, group) });
}

function targetRow(app, target) {
  return row(app, { ref: { kind: 'target', id: target.id }, picture: drawing(targetLook(target)),
    title: targetTitle(app.store.state, target),
    detail: t('list.onMap'), distanceM: null });
}

function row(app, { ref, picture, title, detail, distanceM, show = () => app.session.show(ref) }) {
  const chosen = app.session.selection.get();
  const on = chosen?.kind === ref.kind && chosen.id === ref.id && chosen.alone === Boolean(ref.alone);
  return el('button', { type: 'button', class: 'mg-item', 'aria-current': on ? 'true' : null, onclick: () => {
    app.session.selection.set(ref);
    show();
  } }, el('span', { class: 'mg-item-picture' }, picture),
    el('span', { class: 'mg-item-text' }, el('b', {}, title), el('small', {}, detail)),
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
      kindPart(found.filter(group => group.side === side && KINDS[group.category] === kind), side, kind, Boolean(words), row)))
        .filter(Boolean),
    found.length ? '' : note(t('list.nothingFound')));
  };
  const field = el('input', { type: 'search', name: 'search', placeholder: t('list.search'), 'aria-label': t('list.search'),
    autocomplete: 'off',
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
