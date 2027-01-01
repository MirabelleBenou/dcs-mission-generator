/**
 * A proposal in the words of the page. What changes is read in the two missions, value by value (`differences.js`), and never in what was
 * asked nor in what the model says of itself: nothing that changes goes without a word. Apart: what it takes out of a file that somebody
 * else may have written, what was not done, what was refused, the checks that it gives rise to. No DOM.
 *
 * @typedef {Object} Proposal
 * @property {string[]} changes @property {string[]} fromFile @property {string[]} notDone @property {string[]} refused
 * @property {string[]} checks
 */
import { distance } from '../../core/geo.js';
import { clock, groupById, groups } from '../../core/views.js';
import { isDrawn, lastForm, redrawnIn } from '../panels/asked.js';
import { wrongText } from '../panels/checks.js';
import { countText } from '../panels/counted.js';
import { refusalText, warningText } from '../refusals.js';
import { objectiveOf } from '../titles.js';
import { hasText, t } from '../i18n.js';
import { distanceText } from '../units.js';
import { hourText, listText, spoken } from '../words.js';
import { drawnText, whyText } from '../why.js';
import { differences } from './differences.js';
import { notPlaced, notPlacedText } from './flights.js';
import { landmarkOf } from './places.js';
import { sinceLast } from './since.js';
import { baseNameOf, newFindings, wayOf } from './summary.js';
import { nameOfThing, wordsOf } from './wording.js';

/** Closer than that, it is where it was asked. */
const ASIDE_FROM_M = 300;
const NEXT_TO_M = 1000;

/** The name of each operation in the list of « Undo »; one that depends on what is given says which field goes with which. */
const LABELS = {
  add_group: 'addGroup', add_ships: 'addGroup', add_flight: 'addFlight', add_static: 'addStatic', add_farp: 'addPad',
  set_pad_trucks: 'trucks', place_template: 'placeTemplate', duplicate_objects: 'duplicate', move_objects: 'move',
  rotate_objects: 'turn', arrange_units: 'arrange',
  delete_objects: 'delete', change_side: 'side', change_sides: 'side', copy_settings: 'copySettings', restore_group: 'restore',
  add_unit: 'addUnit', set_flight_type: 'type', set_group_type: 'type', set_payload: 'load', set_task: 'role',
  add_task: 'addTask', change_task: 'task',
  move_task: 'moveTask', remove_task: 'removeTask', set_ai_option: 'conduct', set_radio: 'radio', set_aircraft_options: 'fittings',
  set_ship: 'ship', set_rescue: 'rescue', turn_into_wind: 'intoWind', add_support: 'addSupport', set_support: 'support',
  add_escort: 'addEscort', set_refuelling: 'refuel', set_start: 'start', set_route: 'route', add_waypoint: 'addPoint',
  move_waypoint: 'movePoint', delete_waypoint: 'deletePoint', set_road_mode: 'roads', set_team_hour: 'teamHour', add_zone: 'addZone',
  set_zone: 'zone', add_target: 'addTarget', set_target: 'setTarget', set_objective: 'objective', set_date_time: 'date',
  set_weather: 'weather', set_country_side: 'sides', set_briefing_line: 'rewrite', carry_troops: 'carry', leave_troops: 'leave',
  set_load: 'mass',
  add_trigger: 'addTrigger', set_trigger: 'trigger', delete_trigger: 'removeTrigger',
  // those that the core does not know, and those that are not his
  draw_mission: 'generate', put_template: 'placeTemplate', lock_groups: 'lock', place_ensemble: 'placeEnsemble', add_file: 'addScript',
  set_file: 'script', remove_file: 'removeScript', reorder_files: 'scriptOrder', set_event: 'event', set_drawings: 'draw',
  write_drawings: 'draw', show_drawings: 'showDrawings', set_briefing_maps: 'setBriefingMap',
};
const BY_FIELD = {
  set_group: [['name', 'rename'], ['frequencyMhz', 'frequency'], [null, 'orders']],
  set_unit: [['type', 'type'], ['skill', 'skill'], ['livery', 'livery'], ['callsign', 'callsign'], ['onboard', 'onboard'],
    ['name', 'rename'], [null, 'orders']],
  set_waypoint: [['speedKmh', 'speed'], ['altM', 'altitude'], ['formation', 'pace'], ['airbaseId', 'landing'], ['padId', 'landing'],
    [null, 'movePoint']],
  set_airbase: [['side', 'sides'], [null, 'stock']],
  set_briefing: [['situation', 'correct'], ['blueTask', 'correct'], ['redTask', 'correct'], [null, 'title']],
};

/** « Poser un vol »; what is no operation at all is « a change ». @param {string} op @param {object} [input] */
export function labelOf(op, input = {}) {
  const name = LABELS[op] ?? BY_FIELD[op]?.find(([field]) => field === null || Object.hasOwn(input, field))[1];
  return name && hasText(`op.${name}`) ? t(`op.${name}`) : t('assistant.aChange');
}

/**
 * @param {import('./draft.js').Draft} draft @param {import('./order.js').Env} env @param {{ op: string, error: object }[]} [refused]
 * @param {import('./draft.js').Draft} [seen]  the proposal that this one replaces: what a new draw changed of it is said
 */
export function proposalOf(draft, env, refused = [], seen = draft) {
  const { steps, base, state } = draft, last = steps.findLastIndex((step) => step.draw), { draw } = steps[last] ?? {};
  const { lines, gone } = linesOf(draft, env, last), aside = steps.flatMap((step) => step.aside ?? []);
  const isNewDraw = draw && !seen.steps.includes(steps[last]);
  return {
    changes: together(lines),
    fromFile: gone,
    notDone: [...(draw ? drawNotes(steps[last], state) : []), ...(isNewDraw ? sinceLast(seen.state, state, env) : []),
      ...new Set(steps.filter((step) => !step.draw && !step.isAim).flatMap((step) => step.warnings).map((one) => warningText(one))),
      ...aside.filter(({ metres }) => metres >= ASIDE_FROM_M)
        .map(({ metres }) => t('assistant.aside', { distance: distanceText(metres) }))],
    refused: [...new Set(refused.map(({ op, error }) => `${labelOf(op)}${colon()}${refusalText(error)}`))],
    checks: newFindings({ state: base, ...env }, { state, ...env })
      .map(({ code, params }) => `${t(`check.${code}`)}${colon()}${wrongText({ code, params })}`),
  };
}

/** The same in one list, for who reads it in lines. */
export const changesOf = (draft, env, refused, seen) => Object.entries(proposalOf(draft, env, refused, seen))
  .flatMap(([part, lines]) => lines.map((text) => ({ part, text })));

/** Why a proposal no longer holds: what moved under it, by name, or what an operation refuses now. */
export function lostText(draft, state, { error, theirs = [] }) {
  const named = (error.params?.keys ?? theirs).map((key) => nameOfThing(key, [state, draft.base]));
  const names = [...new Set(named.filter(Boolean))];
  if (names.length) return t('assistant.lost.named', { names: listText(names) });
  return error.code === 'CHANGED_SINCE' ? t('assistant.lost.other') : refusalText(error);
}

/** French puts a thin space before these signs. */
const sign = (mark) => `${spoken().lang === 'fr' ? '\u202f' : ''}${mark} `;
const colon = () => sign(':');
const said = (label, detail) => ({ label, detail });

/**
 * All that differs between the mission and the draft. What a draw puts is counted in one line; what was done to it afterwards is said by
 * name, as what was there before.
 */
function linesOf(draft, env, last) {
  const { steps, base, state, isFresh } = draft, hasDraw = last >= 0, column = lastForm(state)?.column?.groupId;
  const isCounted = (group) => hasDraw && (isDrawn(group) || group.meta?.source === 'generated' || group.id === column);
  const things = differences(base, state), { lines, gone } = wordsOf(things, base, state, { isCounted, hasDraw });
  const isOfDate = ({ kind }) => kind === 'date', { date, startS } = clock(state);
  // a mission that begins has a day and an hour that nobody may have asked for
  const day = isFresh && !things.some(isOfDate) ? [said(t('op.date'), `${spoken().date(date)}, ${hourText(startS)}`)] : [];
  const isDay = ({ label }) => label === t('op.date');
  return { gone, lines: [...day, ...lines.filter(isDay), ...(hasDraw ? drawLines(draft, env) : []), ...lines.filter((one) => !isDay(one)),
    ...(hasDraw ? sinceTheDraw(steps[last + 1]?.before ?? state, state, isCounted) : [])] };
}

/** What was changed or taken away of what the draw had just put: nobody saw it as it was. */
function sinceTheDraw(drawn, state, isCounted) {
  const isOwn = (group) => group && isCounted(group);
  const own = differences(drawn, state).filter(({ kind, id }) => kind === 'group' && isOwn(groupById(drawn, id)));
  return wordsOf(own, drawn, state).lines;
}

/** What a draw could not do, or did otherwise than asked. How far its objective is from there goes away with an objective that moved. */
function drawNotes({ draw: { refused, told } }, state) {
  const objective = objectiveOf(state), { order, summary } = state.meta.generator, drawnAt = summary?.start ?? summary?.objective;
  const hasMoved = !objective || (drawnAt && distance(drawnAt, objective) > ASIDE_FROM_M);
  return [...told.map(({ key, params }) => t(key, params)), ...notPlaced(state, order.form).map(notPlacedText),
    ...refused.filter(({ code }) => !(hasMoved && code === 'FAR_FROM_ASKED')).map((one) => drawnText(one))];
}

/** A draw: what it is about and where, where the players leave from, and how much it puts. */
function drawLines({ base, state }, env) {
  const objective = objectiveOf(state), near = objective && landmarkOf(env.terrain, objective);
  const column = lastForm(state)?.column?.groupId, isNew = (group) => groupById(base, group.id)?.units !== group.units;
  const fresh = groups(state).filter((group) => (group.id === column || (isDrawn(group) && redrawnIn(state)(group))) && isNew(group));
  const former = groups(base).filter((group) => isDrawn(group) && !groupById(state, group.id));
  const bases = [...new Set(fresh.filter(({ players }) => players).map((group) => baseNameOf(state, env.tables, group))
    .filter(Boolean))];
  const count = countText(fresh), { name: place, ...way } = near ?? {}, moving = objective?.ref.kind === 'group' && wayOf({ state,
    terrain: env.terrain }, groupById(state, objective.ref.id));
  return [
    objective && said(t('op.generate'), [t(`genre.${state.meta.generator.summary.genre}`), objective.title,
      near && (near.distanceM >= NEXT_TO_M ? lowered(whyText({ code: 'NEAR_PLACE', params: { place, ...way } })) : spoken().at(place))]
      .filter(Boolean).join(', ')),
    moving?.goesTo && { label: null, detail: goesText(moving) },
    bases.length && { label: null, detail: t('assistant.base', { base: bases.join(', ') }) },
    count && { label: null, detail: t('order.placed', { count }) },
    former.length && { label: null,
      detail: t('assistant.says.redrawn', { count: countText(former) || t('count.groups', { n: former.length }) }) },
  ].filter(Boolean);
}
/** Where a column goes: that is what it does, whatever was asked. */
function goesText({ goesTo: { name: place, ...way }, arrivesAt: hour }) {
  const isThere = way.distanceM < NEXT_TO_M;
  return t(`assistant.goesTo${isThere ? '' : '.near'}${hour ? '' : '.noHour'}`,
    { place, hour, way: lowered(whyText({ code: 'NEAR_PLACE', params: { place, ...way } })) });
}
const lowered = (text) => text[0].toLowerCase() + text.slice(1);

/** The same thing done twelve times is one line; several things of one sort share theirs. */
function together(lines) {
  const byLabel = new Map();
  for (const { label, detail } of lines) {
    const key = label ?? detail, details = byLabel.get(key)?.details ?? new Map();
    details.set(detail, (details.get(detail) ?? 0) + 1);
    byLabel.set(key, { label, details });
  }
  return [...byLabel.values()].map(({ label, details }) => {
    const all = [...details].filter(([detail]) => detail)
      .map(([detail, count]) => (count > 1 ? t('assistant.times', { text: detail, count }) : detail));
    return label === null ? all.join(' ') : all.length ? `${label}${colon()}${all.join(sign(';'))}` : label;
  });
}
