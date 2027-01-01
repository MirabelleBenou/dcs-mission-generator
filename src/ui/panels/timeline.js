/**
 * The hours of the flights that the draw set to work together: one bar each, around the hour when the first one is over the objective, and
 * under each flight those that are its support. It reads at a glance on a phone, and a touch on a bar chooses the flight and shows its
 * whole way.
 */
import { carriedBy } from '../../core/carriage.js';
import { withLetter } from '../../core/letters.js';
import { loadTables } from '../../core/tables.js';
import { inRanks, teamOf } from '../../core/team.js';
import { clock, groups } from '../../core/views.js';
import { isRouteOurs } from '../../engine/flights.js';
import { hourAt } from '../../core/lift-hour.js';
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, section } from '../kit.js';
import { limitText } from '../late.js';
import { letterOf, lettersIn } from '../letters.js';
import { lock } from '../several.js';
import { composition, hourText } from '../words.js';
import { lastForm, worksTogether } from './asked.js';
import { act } from './run.js';

const MINUTE = 60;
const LEAST_MIN = 20;                                      // on each side of H
const STEPS_MIN = [5, 10, 15, 20, 30, 60];
const MOST_STEPS = 3;                                      // on each side of H: their numbers have room at 390 px
/** What a flight does has the picture of the kind of mission that is about the same thing. */
const ROLE_ICONS = { strike: 'bridge', support: 'tank', sead: 'radar', cap: 'cap', escort: 'escort', transport: 'lift' };

/**
 * The scale of the bars, H in the middle.
 * @param {import('../../core/team.js').Team} team
 * @returns {{ at: (seconds: number) => number, ticks: number[] }}  `at`: the place of an hour, in percents of the width; `ticks`: the
 *   minutes before and after H that are written, H left out
 */
export function scaleOf({ atS, members }) {
  const away = members.flatMap(({ startS, untilS }) => [atS - startS, untilS - atS]);
  const half = Math.max(LEAST_MIN * MINUTE, ...away);
  const step = STEPS_MIN.find(minutes => half / MINUTE / minutes < MOST_STEPS + 1) ?? Math.ceil(half / MINUTE / MOST_STEPS);
  const count = Math.floor(half / MINUTE / step * 0.95);   // a number at the very edge would be cut
  const after = Array.from({ length: count }, (_, i) => (i + 1) * step);
  return { at: seconds => 50 + (seconds - atS) / half * 50, ticks: [...after.toReversed().map(minutes => -minutes), ...after] };
}

/**
 * The flight that keeps the others from working together: one that the last draw could not send where it sends them.
 * @returns {{ group: import('../../core/views.js').GroupView, why: 'locked' | 'unlocked' | 'ownRoute' } | null}
 */
export function whoHolds(state) {
  const { refused = [] } = state.meta.generator ?? {}, all = groups(state);
  if (!worksTogether(lastForm(state)?.flights ?? []) || teamOf(state, all)) return null;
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
  return team ? barsSection(app, team, 'mission.timeline') : noTimeline(app);
}

/** The same in the panel of a flight of the team: what is done to its way shows there at once. Nothing for another flight. */
export function timelineOfFlight(app, { id }) {
  const { state } = app.store, team = teamOf(state, groups(state));
  return Boolean(team?.members.some(({ group }) => group.id === id)) && barsSection(app, team, 'group.timeline');
}

function barsSection(app, team, id) {
  const bars = el('div', { class: 'mg-bars' }, ...barsOf(app, team));
  followHand(app, bars);
  const summary = t('timeline.hour', { hour: hourOf(app.store.state)(team.atS) });
  // more than three would push the list of the mission off a phone: folded the first time, then as it was left. One that is late opens it
  const isOpen = id !== 'mission.timeline' || team.members.length <= 3 || team.members.some(isApart);
  return section({ id, title: t('timeline.title'), summary, body: [bars], open: isOpen });
}

const hourOf = state => seconds => hourText(clock(state).startS + seconds);

function barsOf(app, team) {
  const scale = scaleOf(team), hour = hourOf(app.store.state);
  return [
    el('div', { class: 'mg-timeline', 'data-side': team.side },
      axis(scale, team), ...inRanks(team.members).map(member => line(app, member, { scale, hour })), legend()),
    ...team.members.filter(isApart).map(member => apart(app, team, member)),
    (team.isOld || team.members.some(({ isOld }) => isOld)) && note(t('timeline.old')),
  ].filter(Boolean);
}

/** The panel waits for the end of a gesture, and is then drawn again; the bars go along with the point that the hand drags. */
function followHand(app, bars) {
  const { store } = app;
  let frame = 0;
  const draw = () => {
    frame = 0;
    const team = bars.isConnected && store.gesturing && bars.firstChild.checkVisibility() && teamOf(store.state, groups(store.state));
    if (team) bars.replaceChildren(...barsOf(app, team));
  };
  const stop = store.subscribe(() => {
    if (!bars.isConnected) stop();
    else if (store.gesturing) frame ||= requestAnimationFrame(draw);
  });
}

const placed = (name, from, to) => el('i', { class: name, style: `left: ${from.toFixed(2)}%; width: ${(to - from).toFixed(2)}%` });

const axis = ({ at, ticks }, { atS }) => el('div', { class: 'mg-time-axis', 'aria-hidden': 'true' }, el('b', {}, 'H'),
  ...ticks.map(minutes => el('span', { style: `left: ${at(atS + minutes * MINUTE).toFixed(2)}%` },
    `${minutes < 0 ? '−' : '+'}${Math.abs(minutes)}`)));

/** By how much a flight is not where the others count on it, to the minute; less than one is nobody's business. */
const isApart = ({ gapS }) => Math.abs(gapS) >= MINUTE;
const gapText = ({ gapS }) => t('timeline.gap', { sign: gapS > 0 ? '+' : '−', minutes: Math.round(Math.abs(gapS) / MINUTE) });

/** One that is late, or early, with the gesture that puts the others back with it. */
function apart(app, { members }, { group: { id, name }, gapS }) {
  const others = members.filter(({ group, key }) => group.id !== id && key !== null);
  return el('div', { class: 'mg-notice mg-time-apart', role: 'note' },
    [t(gapS > 0 ? 'timeline.late' : 'timeline.early', { name, minutes: Math.round(Math.abs(gapS) / MINUTE) }),
      others.length > 0 && limitText(app.store.state)].filter(Boolean).join(' '),
    others.length > 0 && el('div', { class: 'mg-row' }, button({ label: t('timeline.follow', { name }), icon: 'time',
      name: `timeline.follow.${id}`, onClick: () => act(app, 'set_team_hour', { groupId: id }, 'op.teamHour') })));
}

function line(app, member, { scale: { at }, hour }) {
  const { group, role, crew, served, startS, takeOffS, onStationS, untilS, atS, isOld } = member, ref = { kind: 'group', id: group.id };
  const there = atS === null ? `${hour(onStationS)} – ${hour(untilS)}` : hour(atS);
  const gap = isApart(member) && gapText(member);
  const what = served ? t(`serves.${role}`, { name: served.name }) : t(`order.role.${role}.short`);
  const about = [what, composition(group), crew === 'ai' && t('order.crew.ai'), isOld && '✎',
    ...stopsOf(app.store.state, group).map(([key, seconds]) => t(key, { hour: hour(seconds) }))].filter(Boolean);
  const hours = t(atS === null ? 'timeline.station' : 'timeline.over',
    { start: hour(startS), takeOff: hour(takeOffS), from: hour(onStationS), to: hour(untilS), over: atS === null ? '' : hour(atS) });
  const isChosen = app.session.selection.get()?.id === group.id && app.session.selection.get().kind === 'group';
  const looks = ['mg-time-line', gap && 'mg-apart', served && 'mg-serves'].filter(Boolean).join(' ');
  return el('button', { type: 'button', class: looks, name: `timeline.${group.id}`,
    'aria-current': isChosen ? 'true' : null,
    'aria-label': `${withLetter(lettersIn(app).get(group.id), group.name)}, ${[...about, gap].filter(Boolean).join(', ')}. ${hours}`,
    title: hours, onclick: () => {
      app.session.selection.set(ref);
      app.session.show({ ...ref, way: true });
    } },
  el('span', { class: 'mg-time-who' }, icon(ROLE_ICONS[role]), letterOf(app, group), el('b', {}, group.name),
    el('small', {}, about.join(' · ')), el('em', {}, there, gap && el('strong', {}, gap))),
  el('span', { class: 'mg-time-bar' }, placed('mg-engines', at(startS), at(takeOffS)), placed('mg-way', at(takeOffS), at(onStationS)),
    placed('mg-there', at(onStationS), at(untilS))));
}

/** When a flight that carries men takes them, and puts them down: by the points of its route, or as the AI does it. */
const stopsOf = (state, group) => carriedBy(state, loadTables(), group.id)
  .flatMap(({ from, to, hours }) => [['timeline.pickUp', hours ? hours.fromS : from && hourAt(group.route, from)],
    ['timeline.dropOff', hours ? hours.toS : to && hourAt(group.route, to)]]).filter(([, seconds]) => seconds);

/** What each part of a bar is, by its drawing. */
const legend = () => el('p', { class: 'mg-time-legend', 'aria-hidden': 'true' }, ...['engines', 'way', 'there'].map(part =>
  el('span', {}, el('i', { class: `mg-${part}` }), t(`timeline.${part}`))));
