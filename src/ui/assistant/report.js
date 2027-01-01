/** What came of a draw or of a change, as the model reads it: what stands there now, what was not done, what the checks say. No DOM. */
import { distance } from '../../core/geo.js';
import { clock, groups } from '../../core/views.js';
import { lastForm } from '../panels/asked.js';
import { wrongText } from '../panels/checks.js';
import { warningText } from '../refusals.js';
import { objectiveOf } from '../titles.js';
import { drawnText } from '../why.js';
import { hourOf, startOf } from './order.js';
import { whereabouts } from './places.js';
import { groupLine, newFindings } from './summary.js';

const LEFT_OUT = ['route', 'roadLegs', 'stock', 'summary', 'values', 'unit', 'weather'];
const MOST_NAMED = 12;

/** A check in a sentence, with the groups that it is about. */
export const checkSaid = ({ code, severity, params, refs = [] }) => ({ code, severity, says: wrongText({ code, params }),
  groups: [...new Set(refs.filter(({ kind }) => kind === 'group').map(({ id }) => id))].slice(0, MOST_NAMED) });

const inKm = (metres) => Math.round(metres / 1000);

const newChecks = (before, after, env) => newFindings({ state: before.state, ...env }, { state: after.state, ...env }).map(checkSaid);

/** What the mission is about, who flies, who is against, and what the draw could not do. */
export function drawReport(before, draft, env) {
  const { state } = draft, where = { state, ...env }, objective = objectiveOf(state), { summary } = state.meta.generator;
  const { airports = {} } = env.tables.theatres.theatres[state.theatre] ?? {}, { date, startS } = clock(state);
  const { draw } = draft.steps.at(-1);
  const near = lastForm(state)?.near;
  const drawn = groups(state).filter(({ meta }) => meta?.source === 'generated'), isFlight = ({ meta }) => meta.role === 'flight';
  const overOf = ({ meta }) => summary.flights.find(({ slot }) => slot === meta.slot)?.overS;
  const flightLine = (group) => ({ ...groupLine(where, group), where: undefined, base: airports[group.route[0]?.airbaseId],
    ...(overOf(group) !== undefined && { overObjectiveAt: hourOf(startS + overOf(group)) }) });
  return { drawn: true, map: state.theatre, date, start: startOf(state), genre: summary.genre,
    objective: objective && { ...objective.ref, kind: summary.kind, title: objective.title, where: whereabouts(env.terrain, objective),
      ...(near && { kmFromAskedPlace: inKm(distance(near, objective)) }),
      ...(summary.distanceM && { kmFromBase: inKm(summary.distanceM) }) },
    flights: drawn.filter(isFlight).map(flightLine),
    others: drawn.filter((group) => !isFlight(group) && group.category !== 'static').map((group) => groupLine(where, group)),
    notDone: draw.refused.map((one) => ({ code: one.code, says: drawnText(one) })), newChecks: newChecks(before, draft, env) };
}

/** What each operation returned, what went aside, and what there is to know. */
export function changeReport(before, { draft, results, warnings, aside }, env) {
  const isTold = ([key, value]) => !LEFT_OUT.includes(key) && !(Array.isArray(value) && !value.length);
  const returned = results.map((result, index) => ({ index, ...Object.fromEntries(Object.entries(result).filter(isTold)) }))
    .filter((one) => Object.keys(one).length > 1);
  return { done: true, ...(returned.length && { returned }),
    ...(aside.length && { movedAside: aside.map((one) => ({ ...one, why: 'the ground there did not take it' })) }),
    ...(warnings.length && { warnings: warnings.map((one) => ({ code: one.code, says: warningText(one) })) }),
    newChecks: newChecks(before, draft, env) };
}
