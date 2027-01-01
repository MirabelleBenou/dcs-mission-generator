/** The form of « Generate… »: the order given to the generator. The mission comes first; everything has a value to start from. */
import { GENRES, genresOn } from '../../engine/genres.js';
import { FIRST_YEAR } from '../../engine/order.js';
import { LIFE_LEVELS } from '../../core/life.js';
import { loadTables } from '../../core/tables.js';
import { clock, groups } from '../../core/views.js';
import { isTown } from '../../export/picture.js';
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { button, field, note, notice, section, segmented, select, textField, tick, whenTyped } from '../kit.js';
import { tryTo } from './run.js';
import { setOf, setTitle } from '../sets.js';
import { sideLabel } from '../side.js';
import { sideName, spoken } from '../words.js';
import {
  DIFFICULTIES, SESSIONS, USUAL_DATES, YEAR_OF_MAP, chosenObjective, dateFor, newSeed, periodOfDate, redrawnIn, yearFor,
} from './asked.js';
import { withCast } from './cover.js';
import { fightPart } from './order_fight.js';
import { othersPart } from './order_flights.js';
import { foesNote, playersPart } from './order_players.js';
import { canTrain, trainingParts } from './order_training.js';

const PICTURES = { strike: 'bridge', support: 'tank', interdiction: 'column', airDefence: 'radar', transport: 'lift',
  training: 'training' };
const FAMILIES = {
  forces: ['armour', 'mechanised', 'convoy', 'depot', 'commandPost', 'artillery', 'farp'], airDefence: ['samSite', 'earlyWarning'],
  buildings: ['factory', 'powerPlant', 'fuelDepot', 'radioRelay', 'building'], works: ['bridge', 'runway'],
};

/**
 * @param {import('../app.js').App} app
 * @param {Object} order  what the form holds
 * @param {(changes: Object) => void} set
 * @param {string} why  why nothing can be drawn, or ''
 * @param {{ asked: Object|null, ask: (changes: Object|null) => void, theatre: string }} training  a training is made from the mission that
 *   is open: it asks for nothing else, and `asked` is null as long as the order is for a mission; `theatre`: the map of the order
 */
export function orderForm(app, order, set, why, training) {
  const parts = [missionPart, playersPart, othersPart, lifePart, objectivePart, fightPart, enemyPart, seedPart];
  const body = training.asked ? [trainingPart(app, order, set, training)]
    : [app.store && keptPart(app.store.state), ...parts.map(part => part(app, order, set, training))];
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('start.generate.title')),
      el('p', {}, t('order.text')))),
    why && notice({ title: t('order.cannot'), text: why }), ...body.filter(Boolean));
}

/** What the next draw leaves where it is: whole sites, since the user touched one of their groups. */
function keptPart(state) {
  const isRedrawn = redrawnIn(state), stays = groups(state).filter(group => group.meta?.source === 'generated' && !isRedrawn(group));
  const sets = new Set(stays.map(({ id }) => setOf(state, id)));
  const names = [...sets].map(set => `${setTitle(set)} (${set.main.meta.site ?? set.main.name})`);
  return names.length > 0 && note(t('order.kept', { list: names.join(', ') }));
}

/**
 * The five genres first: what the next questions are about. Another genre has other objectives, and other flights. One that has no place on
 * the map is not offered, and that is said.
 */
function genreChoice(app, { genre, objective }, set, { asked, ask, theatre }) {
  const label = value => el('span', { class: 'mg-genre' }, icon(PICTURES[value]),
    el('span', {}, el('b', {}, t(`genre.${value}`)), el('small', {}, t(`genre.${value}.text`))));
  const choose = value => {
    ask(value === 'training' ? {} : null);
    if (value !== 'training') set({ genre: value, objective: GENRES[value].kinds.includes(objective) ? objective : 'any' });
  };
  const here = genresOn(theatre, loadTables());
  const values = Object.keys(PICTURES).filter(value => (value === 'training' ? canTrain(app) : here.includes(value)));
  const choice = segmented({ label: t('order.genre'), name: 'order.genre', value: asked ? 'training' : genre, onChange: choose,
    options: values.map(value => ({ value, label: label(value) })) });
  return el('div', { class: 'mg-genres' }, choice, !asked && note(t(`genre.${genre}.draw`)),
    !asked && genre === 'support' && note(t('genre.support.more')),
    !asked && genre === 'transport' && note(t('genre.transport.untried')),
    ...Object.keys(GENRES).filter(value => !here.includes(value)).map(value => note(t(`genre.${value}.notHere`))));
}

/** The kind of mission is still there, to come back to another one. */
const trainingPart = (app, order, change, training) => section({ id: 'order.mission', title: t('order.mission'),
  summary: t('genre.training'), body: [genreChoice(app, order, changes => change(withCast(app.store.state, order, changes)), training),
    ...trainingParts(app, training.asked, training.ask)] });

/** The usual lengths, and the one of the order when it is another: an event may give any. */
const sessionsWith = own => [...new Set([...SESSIONS, own])].sort((a, b) => a - b);

/** Another day for the mission: refused in words, or the flights are cast again for its year. */
function moveTo(app, order, change, date) {
  const refused = app.store ? tryTo(app, 'set_date_time', { date }, 'op.date') : '';
  if (!refused) change(withCast(app.store?.state, order, { date, period: periodOfDate(date) }));
  return refused;
}

/** The day of the mission, ahead of all: its year chooses the equipment. With a mission open, it is its own, as under « Réglages ». */
function dateChoice(app, order, change) {
  const control = el('input', { type: 'date', name: 'order.date', required: true });
  control.value = dateFor(app.store?.state, order.period, order.date);
  const cell = field({ label: t('order.date'), control });
  whenTyped(control, isWhole => cell.refuse(isWhole && control.value ? moveTo(app, order, change, control.value)
    : t(isWhole ? 'settings.empty' : 'settings.incomplete')));
  return cell;
}

/** A mission dated before anything that the generator can field: the year that it starts from is one touch away. */
function tooEarly(app, order, change) {
  const [year, ...day] = dateFor(app.store?.state, order.period, order.date).split('-'), first = { year: FIRST_YEAR };
  if (Number(year) >= FIRST_YEAR) return null;
  const move = () => moveTo(app, order, change, `${FIRST_YEAR}-${day.join('-').replace('02-29', '02-28')}`);
  return el('div', {}, notice({ title: t('order.tooEarly', { year }), text: t('order.tooEarly.text', first) }),
    el('div', { class: 'mg-row' }, button({ label: t('order.tooEarly.move', first), name: 'order.tooEarly', onClick: move })));
}

/** The bases and the towns of a map of 1944 under the aircraft of today: that is said, and why no date of 1944 is proposed. */
function mapOfBefore(app, { period, date }, theatre) {
  const map = YEAR_OF_MAP[theatre], year = yearFor(app.store?.state, period, date);
  return map && year >= FIRST_YEAR && note(t('order.mapOfBefore', { map: String(map), year: String(year), first: String(FIRST_YEAR) }));
}

function missionPart(app, order, change, training) {
  const { genre, side, period, sessionMin } = order, { state } = app.store ?? {};
  // the flights are cast for what these say
  const set = changes => change(withCast(state, order, changes));
  const choice = (name, value, options) =>
    segmented({ label: t(`order.${name}`), name: `order.${name}`, value, options, onChange: chosen => set({ [name]: chosen }) });
  const summary = [t(`genre.${genre}`), sideName(side).toLowerCase(), t(`period.${period}`).toLowerCase(), `${sessionMin} min`];
  return section({ id: 'order.mission', title: t('order.mission'), summary: summary.join(', '), body: [
    dateChoice(app, order, change),
    tooEarly(app, order, change),
    mapOfBefore(app, order, training.theatre),
    genreChoice(app, order, set, training),
    choice('side', side, ['blue', 'red'].map(value => ({ value, label: sideLabel(value) }))),
    choice('period', period, ['coldWar', 'modern'].map(value => ({ value, label: t(`period.${value}`) }))),
    state && dateFor(state, period) !== clock(state).date && note(t('order.newDate', { date: spoken().date(USUAL_DATES[period]) })),
    segmented({ label: t('order.session'), name: 'order.session', value: String(sessionMin), onChange: value =>
      change({ sessionMin: Number(value) }),
      options: sessionsWith(sessionMin).map(value => ({ value: String(value), label: `${value} min` })) }),
    GENRES[genre].keepsHours && note(t(genre === 'transport' ? 'order.session.trips' : 'order.session.hours')),
  ].filter(Boolean) });
}

function objectivePart(app, { genre, objective, near, mediumRange }, set) {
  const isDrop = genre === 'transport', chosen = app.store && chosenObjective(app.store.state);
  const title = t(isDrop ? 'order.drop' : 'order.objective');
  if (chosen) {
    return section({ id: 'order.objective', title, summary: chosen.title,
      body: [note(t(isDrop ? 'order.drop.chosen' : 'order.objective.chosen', { objective: chosen.title })),
        // a target of the map stands still: the other genres are about troops
        genre !== 'strike' && chosen.ref.kind === 'target' && notice({ title: t('order.objective.wrong'), text: t('draw.NOT_FOR_GENRE') }),
      ].filter(Boolean) });
  }
  const kinds = Object.entries(FAMILIES).map(([family, list]) => ({ group: t(`objective.family.${family}`),
    options: list.filter(kind => GENRES[genre].kinds.includes(kind)).map(kind => ({ value: kind, label: t(`objective.${kind}`) })) }))
    .filter(({ options }) => options.length);
  const towns = (app.terrain?.towns ?? []).filter(isTown).sort((a, b) => a.name.localeCompare(b.name));
  return section({ id: 'order.objective', title, open: false,
    summary: `${objective === 'any' ? t('order.any') : t(`objective.${objective}`)}${near ? `, ${near.name}` : ''}`, body: [
      // men are taken to troops of ours: there is nothing else to choose but where
      !isDrop && select({ label: t('order.nature'), name: 'order.nature', value: objective, onChange: value => set({ objective: value }),
        options: [{ value: 'any', label: t('order.any') }, ...kinds] }),
      objective === 'samSite' && tick({ label: t('order.mediumRange'), name: 'order.mediumRange', value: mediumRange,
        onChange: on => set({ mediumRange: on }) }),
      objective === 'samSite' && note(t('order.mediumRange.help')),
      select({ label: t('order.near'), name: 'order.near', search: true, value: near?.name ?? '',
        options: [{ value: '', label: t('order.any') }, ...towns.map(({ name }) => ({ value: name, label: name }))],
        onChange: name => {
          const town = towns.find(item => item.name === name);
          set({ near: town ? { name, x: town.x, y: town.y } : null });
        } }),
      note(t(isDrop ? 'order.drop.help' : 'order.objective.help')),
    ].filter(Boolean) });
}

/** The bases of the players look lived in, or not: the rest is set once the mission is there. */
function lifePart(app, { life }, set) {
  const value = life?.level ?? 'none', options = ['none', ...LIFE_LEVELS].map(level => ({ value: level, label: t(`life.level.${level}`) }));
  return section({ id: 'order.life', title: t('life.title'), open: false, summary: t(`life.level.${value}`).toLowerCase(), body: [
    segmented({ label: t('life.level'), name: 'order.life', value, options,
      onChange: level => set({ life: level === 'none' ? null : { ...life, level } }) }), note(t('life.order')), note(t('life.unseen'))] });
}

function enemyPart(app, order, set) {
  const { genre, difficulty, fighters, patrols, friendly } = order;
  const box = (name, value) => tick({ label: t(`order.${name}`), name: `order.${name}`, value, onChange: on => set({ [name]: on }) });
  return section({ id: 'order.enemy', title: t('order.enemy'), open: false,
    summary: [t(`level.${difficulty}`), fighters && t('order.fighters')].filter(Boolean).join(', ').toLowerCase(), body: [
    segmented({ label: t('order.difficulty'), name: 'order.difficulty', value: difficulty, onChange: value => set({ difficulty: value }),
      options: DIFFICULTIES.map(value => ({ value, label: t(`level.${value}`) })) }),
    note(t(`level.${difficulty}.text`)),
    // ticked by hand, they are the user's: no role takes them away
    tick({ label: t('order.fighters'), name: 'order.fighters', value: fighters, onChange: on => set({ fighters: on, isCalled: false }) }),
    foesNote(app, order, { onlyNobody: true }), box('patrols', patrols),
    genre === 'support' ? note(t('order.friendly.support')) : box('friendly', friendly)].filter(Boolean) });
}

function seedPart(app, order, change) {
  const { seed } = order, set = changes => change(withCast(app.store?.state, order, changes));
  return section({ id: 'order.seed', title: t('order.draw'), open: false, summary: t('order.seed.short', { seed }), body: [
    el('div', { class: 'mg-adder' }, textField({ label: t('order.seed'), name: 'order.seed', value: seed, onChange: value =>
      set({ seed: value.trim() }),
      check: value => (value.trim() ? '' : t('order.seed.empty')) }),
    button({ label: t('order.newSeed'), icon: 'dice', iconOnly: true, onClick: () => set({ seed: newSeed() }) })),
    note(t('order.seed.text'))] });
}
