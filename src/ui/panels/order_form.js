/** The form of « Generate… »: the order given to the generator. Everything has a value to start from. */
import { GENRES } from '../../engine/genres.js';
import { loadTables } from '../../core/tables.js';
import { clock, groups } from '../../core/views.js';
import { isTown } from '../../export/picture.js';
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, notice, section, segmented, select, textField, tick } from '../kit.js';
import { setOf, setTitle } from '../sets.js';
import { sideLabel } from '../side.js';
import { spoken } from '../words.js';
import { DIFFICULTIES, USUAL_DATES, chosenObjective, dateFor, newSeed, redrawnIn, yearFor } from './asked.js';
import { withFoes } from './cover.js';
import { flightsPart, foesNote } from './order_flights.js';
import { flightsFor } from './presets.js';

const PICTURES = { strike: 'target', support: 'unit', interdiction: 'flight', airDefence: 'triggers' };
const SESSIONS = ['60', '90', '120'];
const FAMILIES = {
  forces: ['armour', 'mechanised', 'convoy', 'depot', 'commandPost', 'artillery', 'farp'], airDefence: ['samSite', 'earlyWarning'],
  buildings: ['factory', 'powerPlant', 'fuelDepot', 'radioRelay', 'building'], works: ['bridge', 'runway'],
};

/**
 * @param {import('../app.js').App} app
 * @param {Object} order  what the form holds
 * @param {(changes: Object) => void} set
 * @param {string} why  why nothing can be drawn, or ''
 */
export function orderForm(app, order, set, why) {
  const parts = [missionPart, flightsPart, objectivePart, enemyPart, seedPart];
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('start.generate.title')),
      el('p', {}, t('order.text')))),
    why && notice({ title: t('order.cannot'), text: why }), app.store && keptPart(app.store.state),
    ...parts.map(part => part(app, order, set)));
}

/** What the next draw leaves where it is: whole sites, since the user touched one of their groups. */
function keptPart(state) {
  const isRedrawn = redrawnIn(state), stays = groups(state).filter(group => group.meta?.source === 'generated' && !isRedrawn(group));
  const sets = new Set(stays.map(({ id }) => setOf(state, id)));
  const names = [...sets].map(set => `${setTitle(set)} (${set.main.meta.site ?? set.main.name})`);
  return names.length > 0 && note(t('order.kept', { list: names.join(', ') }));
}

/** The four genres first: what the next questions are about. Another genre has other objectives. */
function genreChoice({ genre, objective }, set) {
  const label = value => el('span', { class: 'mg-genre' }, icon(PICTURES[value]),
    el('span', {}, el('b', {}, t(`genre.${value}`)), el('small', {}, t(`genre.${value}.text`))));
  const choice = segmented({ label: t('order.genre'), name: 'order.genre', value: genre, onChange: value =>
    set({ genre: value, objective: GENRES[value].kinds.includes(objective) ? objective : 'any' }),
    options: Object.keys(PICTURES).map(value => ({ value, label: label(value) })) });
  return el('div', { class: 'mg-genres' }, choice, note(t(`genre.${genre}.draw`)));
}

function missionPart(app, order, set) {
  const { genre, period, sessionMin, side } = order;
  const choice = (name, value, values, change) =>
    segmented({ label: t(`order.${name}`), name: `order.${name}`, value, options: values, onChange: change });
  const periods = ['coldWar', 'modern'].map(value => ({ value, label: t(`period.${value}`) }));
  // the flights that were composed for the user are those of the side and of the year
  const missionOf = asked => ({ side: asked.side, year: yearFor(app.store?.state, asked.period) });
  const setWithFlights = changes => set(withFoes(app.store?.state, order, { ...changes,
    flights: flightsFor(order, missionOf(order), missionOf({ ...order, ...changes }), loadTables()) }));
  return section({ id: 'order.mission', title: t('order.mission'),
    summary: `${t(`genre.${genre}`)}, ${t(`period.${period}`).toLowerCase()}`, body: [
    genreChoice(order, set),
    choice('period', period, periods, value => setWithFlights({ period: value })),
    app.store && dateFor(app.store.state, period) !== clock(app.store.state).date
      && note(t('order.newDate', { date: spoken().date(USUAL_DATES[period]) })),
    choice('session', String(sessionMin), SESSIONS.map(value => ({ value, label: `${value} min` })),
      value => set({ sessionMin: Number(value) })),
    GENRES[genre].keepsHours && note(t('order.session.hours')),
    choice('side', side, ['blue', 'red'].map(value => ({ value, label: sideLabel(value) })),
      value => setWithFlights({ side: value })),
  ].filter(Boolean) });
}

function objectivePart(app, { genre, objective, near, mediumRange }, set) {
  const chosen = app.store && chosenObjective(app.store.state), title = t('order.objective');
  if (chosen) {
    return section({ id: 'order.objective', title, summary: chosen.title,
      body: [note(t('order.objective.chosen', { objective: chosen.title })),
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
      select({ label: t('order.nature'), name: 'order.nature', value: objective, onChange: value => set({ objective: value }),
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
      note(t('order.objective.help')),
    ].filter(Boolean) });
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

function seedPart(app, { seed }, set) {
  return section({ id: 'order.seed', title: t('order.draw'), open: false, summary: t('order.seed.short', { seed }), body: [
    el('div', { class: 'mg-adder' }, textField({ label: t('order.seed'), name: 'order.seed', value: seed, onChange: value =>
      set({ seed: value.trim() }),
      check: value => (value.trim() ? '' : t('order.seed.empty')) }),
    button({ label: t('order.newSeed'), icon: 'dice', iconOnly: true, onClick: () => set({ seed: newSeed() }) })),
    note(t('order.seed.text'))] });
}
