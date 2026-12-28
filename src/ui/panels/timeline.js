/**
 * The hours of the flights that the draw set to work together: one bar each, around the hour when the main one is over the objective. It
 * reads at a glance on a phone, and a touch on a bar chooses the flight and shows its whole way.
 */
import { teamOf } from '../../export/team.js';
import { loadTables } from '../../core/tables.js';
import { clock, groups } from '../../core/views.js';
import { isRouteOurs } from '../../engine/flights.js';
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, section } from '../kit.js';
import { lock } from '../several.js';
import { composition, hourText } from '../words.js';

const MINUTE = 60;
const LEAST_MIN = 20;                                      // on each side of H
const STEPS_MIN = [5, 10, 15, 20, 30, 60];
const MOST_STEPS = 3;                                      // on each side of H: their numbers have room at 390 px
const ROLE_ICONS = { strike: 'target', support: 'unit', sead: 'sead', cap: 'cap', escort: 'escort' };

/**
 * The scale of the bars, H in the middle.
 * @param {import('../../export/team.js').Team} team
 * @returns {{ at: (seconds: number) => number, ticks: number[] }}  `at`: the place of an hour, in percents of the width; `ticks`: the
 *   minutes before and after H that are written, H left out
 */
export function scaleOf({ atS, members }) {
  const away = members.flatMap(({ startS, untilS }) => [atS - startS, untilS - atS]), half = Math.max(LEAST_MIN * MINUTE, ...away);
  const step = STEPS_MIN.find(minutes => half / MINUTE / minutes < MOST_STEPS + 1) ?? Math.ceil(half / MINUTE / MOST_STEPS);
  const count = Math.floor(half / MINUTE / step * 0.95);   // a number at the very edge would be cut
  const after = Array.from({ length: count }, (_, i) => (i + 1) * step);
  return { at: seconds => 50 + (seconds - atS) / half * 50, ticks: [...after.toReversed().map(minutes => -minutes), ...after] };
}

/** Were these flights asked to work together? Several of one kind that nobody told apart go side by side, and have no timeline. */
const worksTogether = cards => cards.length > 1 && (cards.some(({ role, crew }) => role || crew === 'ai')
  || new Set(cards.map(({ type }) => Boolean(loadTables().aircraft.types[type]?.helicopter))).size > 1);

/**
 * The flight that keeps the others from working together: the main one, which the last draw could not send where it sends them.
 * @returns {{ group: import('../../core/views.js').GroupView, why: 'locked' | 'unlocked' | 'ownRoute' } | null}
 */
export function whoHolds(state) {
  const { refused = [], order } = state.meta.generator ?? {}, all = groups(state);
  if (!order?.form?.withFlights || !worksTogether(order.form.flights) || teamOf(state, all)) return null;
  const kept = refused.filter(({ code }) => code === 'ROUTE_KEPT').map(({ params }) => all.find(({ id }) => id === params?.groupId))
    .filter(Boolean);
  const group = kept.find(({ category }) => category === 'helicopter') ?? kept[0];
  return group ? { group, why: group.meta?.locked ? 'locked' : isRouteOurs(group) ? 'unlocked' : 'ownRoute' } : null;
}

/** In the place of the timeline, and of « Who does what »: why there is none, with the padlock to open. @returns {HTMLElement | null} */
export function noTimeline(app) {
  const held = whoHolds(app.store.state);
  if (!held) return null;
  const { group: { id, name }, why } = held;
  return el('div', { class: 'mg-notice mg-no-timeline', role: 'note' }, t(`timeline.${why}`, { name }), why === 'locked'
    && el('div', { class: 'mg-row' }, button({ label: t('timeline.unlock', { name }), icon: 'unlock', name: 'timeline.unlock',
      onClick: () => lock(app.session, [id], false) })));
}

/** @param {import('../app.js').App} app @returns {HTMLElement | null}  nothing when no flights were asked to work together */
export function timelineSection(app) {
  const { state } = app.store, team = teamOf(state, groups(state));
  if (!team) return noTimeline(app);
  const { startS } = clock(state), hour = seconds => hourText(startS + seconds), scale = scaleOf(team);
  return section({ id: 'mission.timeline', title: t('timeline.title'), summary: t('timeline.hour', { hour: hour(team.atS) }), body: [
    el('div', { class: 'mg-timeline', 'data-side': team.side },
      axis(scale, team), ...team.members.map(member => line(app, member, { scale, hour })), legend()),
    (team.isOld || team.members.some(({ isOld }) => isOld)) && note(t('timeline.old')),
  ].filter(Boolean) });
}

const placed = (name, from, to) => el('i', { class: name, style: `left: ${from.toFixed(2)}%; width: ${(to - from).toFixed(2)}%` });

const axis = ({ at, ticks }, { atS }) => el('div', { class: 'mg-time-axis', 'aria-hidden': 'true' }, el('b', {}, 'H'),
  ...ticks.map(minutes => el('span', { style: `left: ${at(atS + minutes * MINUTE).toFixed(2)}%` },
    `${minutes < 0 ? '−' : '+'}${Math.abs(minutes)}`)));

function line(app, member, { scale: { at }, hour }) {
  const { group, role, crew, startS, takeOffS, onStationS, untilS, atS, isOld } = member, ref = { kind: 'group', id: group.id };
  const there = atS === null ? `${hour(onStationS)} – ${hour(untilS)}` : hour(atS);
  const about = [composition(group), t(`order.role.${role}.short`), crew === 'ai' && t('order.crew.ai'), isOld && '✎'].filter(Boolean);
  const hours = t(atS === null ? 'timeline.station' : 'timeline.over',
    { start: hour(startS), takeOff: hour(takeOffS), from: hour(onStationS), to: hour(untilS), over: atS === null ? '' : hour(atS) });
  const isChosen = app.session.selection.get()?.id === group.id && app.session.selection.get().kind === 'group';
  return el('button', { type: 'button', class: 'mg-time-line', name: `timeline.${group.id}`, 'aria-current': isChosen ? 'true' : null,
    'aria-label': `${group.name}, ${about.join(', ')}. ${hours}`, title: hours, onclick: () => {
      app.session.selection.set(ref);
      app.session.show({ ...ref, way: true });
    } },
  el('span', { class: 'mg-time-who' }, icon(ROLE_ICONS[role]), el('b', {}, group.name), el('small', {}, about.join(' · ')),
    el('em', {}, there)),
  el('span', { class: 'mg-time-bar' }, placed('mg-engines', at(startS), at(takeOffS)), placed('mg-way', at(takeOffS), at(onStationS)),
    placed('mg-there', at(onStationS), at(untilS))));
}

/** What each part of a bar is, by its drawing. */
const legend = () => el('p', { class: 'mg-time-legend', 'aria-hidden': 'true' }, ...['engines', 'way', 'there'].map(part =>
  el('span', {}, el('i', { class: `mg-${part}` }), t(`timeline.${part}`))));
