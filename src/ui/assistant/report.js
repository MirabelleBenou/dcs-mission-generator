/** What came of a draw or of a change, as the model reads it: what stands there now, what was not done, what the checks say. No DOM. */
import { distance } from '../../core/geo.js';
import { briefing, clock, groupById, groups } from '../../core/views.js';
import { t } from '../i18n.js';
import { lastForm } from '../panels/asked.js';
import { objectiveOf } from '../titles.js';
import { drawnText } from '../why.js';
import { notPlaced, notPlacedText } from './flights.js';
import { hourOf } from './hours.js';
import { lifeSaid } from './life.js';
import { sortOf } from './order.js';
import { awayFrom, whereabouts } from './places.js';
import { checkSaid, inEnglish, warningSaid, withSentences } from './said.js';
import { sinceLast } from './since.js';
import { dayOf, groupLine, makeUp, newFindings, roleInDraw } from './summary.js';

const LEFT_OUT = ['route', 'roadLegs', 'stock', 'summary', 'values', 'unit', 'weather'];

const inKm = (metres) => Math.round(metres / 1000);
const filled = (name, list) => (list.length ? { [name]: list } : {});

const newChecks = (before, after, env) => newFindings({ state: before.state, ...env }, { state: after.state, ...env }).map(checkSaid);

/** What the mission is about, who flies, who is against, what moved without being asked, and what the draw could not do. */
export const drawReport = (before, draft, env) => inEnglish(env, () => drawnSaid(before, draft, env));

function drawnSaid(before, draft, env) {
  const { state } = draft, where = { state, ...env }, { summary, order } = state.meta.generator, { draw } = draft.steps.at(-1);
  const drawn = groups(state).filter(({ meta }) => meta?.source === 'generated'), isFlight = ({ meta }) => meta.role === 'flight';
  return { drawn: true, map: state.theatre, title: briefing(state).title, ...dayOf(state), genre: summary.genre,
    objective: aboutObjective(where, summary), flights: drawn.filter(isFlight).map((group) => flightLine(where, summary, group)),
    ...filled('notPlaced', notPlaced(state, order.form).map(notPlacedText)),
    ...filled('otherwise', draw.told.map(({ key, params }) => t(key, params))),
    ...filled('sinceLastDraw', sinceLast(before.state, state, env)),
    others: drawn.filter((group) => !isFlight(group) && group.category !== 'static').map((group) => groupLine(where, group)),
    ...(lifeSaid(where) && { lifeOfTheBases: lifeSaid(where) }),
    notDone: draw.refused.map((one) => ({ code: one.code, says: drawnText(one) })), newChecks: newChecks(before, draft, env) };
}

/** Where it is, how far from what was asked; for a column, where it goes and where the flights meet it. */
function aboutObjective({ state, terrain, ...env }, summary) {
  const objective = objectiveOf(state), near = lastForm(state)?.near, { startS } = clock(state);
  if (!objective) return null;
  const { ref: { kind, id } } = objective, { goesTo, arrivesAt } = kind === 'group'
    ? groupLine({ state, terrain, ...env }, groupById(state, id)) : {};
  return { kind: sortOf(state), id, place: `${kind} ${id}`, title: objective.title, where: whereabouts(terrain, objective),
    ...(goesTo && { goesTo, arrivesAt }),
    ...(goesTo && summary.meeting && { metBy: { where: whereabouts(terrain, summary.meeting), at: hourOf(startS + summary.meeting.atS) } }),
    ...(near && { kmFromAskedPlace: inKm(distance(near, objective)) }),
    ...(summary.distanceM && { kmFromBase: inKm(summary.distanceM) }) };
}

/** A flight, who flies it, and its hours. */
function flightLine({ state, ...env }, summary, group) {
  const { slot } = group.meta, hours = summary.package?.flights.find((one) => one.slot === slot) ?? {}, { startS } = clock(state);
  const overS = hours.atS ?? summary.flights.find((one) => one.slot === slot)?.overS;
  const { where, ...line } = groupLine({ state, ...env }, group);
  const at = (name, seconds) => (Number.isFinite(seconds) ? { [name]: hourOf(startS + seconds) } : {});
  const role = roleInDraw(state, group), { minutes: flownMinutes } = summary.flights.find((one) => one.slot === slot) ?? {};
  return { place: Number(/\d+$/.exec(slot)[0]) - 1, ...line, crew: group.players ? 'players' : 'ai', ...(!line.base && { where }),
    ...(role && { role }), ...at('startsAt', hours.startS), ...at('takesOffAt', hours.takeOffS),
    ...at('overObjectiveAt', overS),
    ...(flownMinutes && { flownMinutes }), ...(overS === undefined && at('onStationFrom', hours.onStationS)),
    ...(overS === undefined && at('onStationUntil', hours.untilS)) };
}

/** What each operation returned, what went aside, and what there is to know. */
export const changeReport = (before, done, env) => inEnglish(env, () => changedSaid(before, done, env));

function changedSaid(before, { draft, results, warnings, aside, spots }, env) {
  const isTold = ([key, value]) => !LEFT_OUT.includes(key) && !(Array.isArray(value) && !value.length);
  // what was put, in the types that it really has, and where it stands
  const placeOf = (result, index) => {
    const id = result.groupId ?? result.groupIds?.[0], group = id && groupById(draft.state, id);
    if (!group || groupById(before.state, id)) return {};
    return { units: makeUp(group), where: whereabouts(env.terrain, group),
      ...(spots[index] && { kmFromAskedPlace: awayFrom(spots[index], group).km }) };
  };
  const returned = results.map((result, index) => ({ index, ...Object.fromEntries(Object.entries(result).filter(isTold)),
    ...placeOf(result, index) })).filter((one) => Object.keys(one).length > 1);
  const life = results.some(({ put }) => put !== undefined) && lifeSaid({ state: draft.state, ...env });
  return { done: true, ...(life && { lifeOfTheBases: life }), ...(returned.length && { returned: withSentences(returned, env.tables) }),
    ...filled('movedAside', aside.map((one) => ({ ...one, why: 'the ground there did not take it' }))),
    ...filled('warnings', warnings.map(warningSaid)), newChecks: newChecks(before, draft, env) };
}
