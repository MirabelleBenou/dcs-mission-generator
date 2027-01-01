/**
 * A proposal in the words of the page: what it changes, with the names that « Undo » gives; what it takes out of a file that somebody
 * else may have written, apart and by name; what was refused; the checks that it gives rise to. All of it is read in the draft, never in
 * what the model says of itself. No DOM.
 *
 * @typedef {Object} Proposal
 * @property {string[]} changes @property {string[]} fromFile @property {string[]} notDone @property {string[]} refused
 * @property {string[]} checks
 */
import { distance } from '../../core/geo.js';
import { loadTables } from '../../core/tables.js';
import { withEarlier } from '../../core/ops/registry.js';
import { sentencesOf } from '../../core/triggers/ours.js';
import { clock, groupById, groupOfUnit, groups } from '../../core/views.js';
import { isDrawn, lastForm, redrawnIn } from '../panels/asked.js';
import { wrongText } from '../panels/checks.js';
import { countText } from '../panels/counted.js';
import { textOf } from '../panels/triggers/words.js';
import { refusalText, warningText } from '../refusals.js';
import { groupTitle, objectiveOf } from '../titles.js';
import { hasText, t } from '../i18n.js';
import { distanceText } from '../units.js';
import { anyTypeName, composition, hourText, spoken } from '../words.js';
import { drawnText, whyText } from '../why.js';
import { notPlaced, notPlacedText } from './flights.js';
import { landmarkOf } from './places.js';
import { sinceLast } from './since.js';
import { baseNameOf, newFindings, sourceOf, wayOf } from './summary.js';

const MOST_NAMES = 5;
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
  // the two that the core does not know
  draw_mission: 'generate', put_template: 'placeTemplate',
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

/** « Poser un vol ». @param {string} op @param {object} [input] */
export function labelOf(op, input = {}) {
  const name = LABELS[op] ?? BY_FIELD[op]?.find(([field]) => field === null || Object.hasOwn(input, field))[1];
  return name && hasText(`op.${name}`) ? t(`op.${name}`) : op;
}

/**
 * @param {import('./draft.js').Draft} draft @param {import('./order.js').Env} env @param {{ op: string, error: object }[]} [refused]
 * @param {import('./draft.js').Draft} [seen]  the proposal that this one replaces: what a new draw changed of it is said
 */
export function proposalOf(draft, env, refused = [], seen = draft) {
  const { steps, base, state } = draft, last = steps.findLastIndex((step) => step.draw);
  const isDated = steps.some(({ operations }) => operations.some(({ op }) => op === 'set_date_time')), { date, startS } = clock(state);
  // a mission that begins has a day and an hour that nobody may have asked for
  const day = draft.isFresh && !isDated ? [said(t('op.date'), `${spoken().date(date)}, ${hourText(startS)}`)] : [];
  const isSaid = (step, i) => !step.isAim && (!step.draw || i === last);
  const lines = steps.filter(isSaid).flatMap((step) => (step.draw ? drawLines(draft, env) : changeLines(step, draft)));
  const draw = steps[last]?.draw, aside = steps.flatMap((step) => step.aside ?? []), isNewDraw = draw && !seen.steps.includes(steps[last]);
  return {
    changes: together([...day, ...lines]),
    fromFile: takenFromFile(base, state),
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

/** French puts a thin space before these signs. */
const sign = (mark) => `${spoken().lang === 'fr' ? '\u202f' : ''}${mark} `;
const colon = () => sign(':');
const said = (label, detail) => ({ label, detail });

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
  ].filter(Boolean);
}
/** Where a column goes: that is what it does, whatever was asked. */
function goesText({ goesTo: { name: place, ...way }, arrivesAt: hour }) {
  const isThere = way.distanceM < NEXT_TO_M;
  return t(`assistant.goesTo${isThere ? '' : '.near'}${hour ? '' : '.noHour'}`,
    { place, hour, way: lowered(whyText({ code: 'NEAR_PLACE', params: { place, ...way } })) });
}
const lowered = (text) => text[0].toLowerCase() + text.slice(1);

/** What the operations of a batch did, each with the name of what it is about, as it is called once all is done. */
function changeLines({ operations, results, before }, { base, state }) {
  const known = [state, before, base], titleOf = (id) => {
    const group = known.map((one) => groupById(one, id)).find(Boolean);
    return group && groupTitle(group);
  };
  return operations.map(({ op, input }, i) => said(labelOf(op, input),
    detailOf({ op, input: withEarlier(input, results), result: results[i] ?? {}, state, known, titleOf,
      sentences: () => sentencesOf(state, loadTables()) })));
}

const PUTS = ['add_group', 'add_ships', 'add_flight', 'add_farp', 'add_static', 'add_support'];

function detailOf({ op, input, result, state, known, titleOf, sentences }) {
  const made = result.groupId ?? result.groupIds?.[0] ?? result.squads?.[0], group = made && groupById(state, made);
  const { date, startS } = clock(state);
  if (op === 'set_date_time') return [input.date && spoken().date(date), input.startS !== undefined && hourText(startS)]
    .filter(Boolean).join(', ');
  if (op === 'set_weather') return skyText(input);
  if (op === 'set_unit' && input.type) return `${titleOf(groupOfUnit(state, input.unitId)?.id)}, ${anyTypeName(input.type)}`;
  if (op === 'set_flight_type' || op === 'set_group_type') return `${titleOf(input.groupId)}, ${anyTypeName(input.type)}`;
  if (op === 'set_objective') return objectiveOf(state)?.title ?? '';
  if (op === 'set_briefing' && input.title) return input.title;
  if (['add_trigger', 'set_trigger'].includes(op)) {
    const sentence = sentences().find(({ id }) => id === result.sentenceId);
    return sentence ? textOf(state, sentence) : '';
  }
  if (PUTS.includes(op) && group) return `${groupTitle(group)}, ${composition(group)}`;
  const ids = made ? [made] : idsIn(input, known);
  return namesText([...new Set(ids.map(titleOf).filter(Boolean))]);
}

/** What of the weather was asked: the sky, the wind, the fog. */
function skyText({ sky, preset, winds, baseWind, fog, autoFog, dust }) {
  const parts = [preset && 'sky', (winds || baseWind) && 'wind', (fog || autoFog) && 'fog', fog === null && 'noFog', dust && 'dust'];
  const said = parts.filter(Boolean).map((part) => t(`assistant.weather.${part}`));
  return [...(sky ? [t(`weather.sky.${sky}`)] : []), ...said].join(', ');
}

/** The groups that an input is about: by their number, by their name, or by one of their units; `known`: the states to look in. */
function idsIn({ groupId, groupIds = [], toGroupIds = [], unitId, unitIds = [], refs = [], changes = [] }, known) {
  const byUnit = (id) => known.map((one) => groupOfUnit(one, id)).find(Boolean)?.id;
  const named = refs.map(({ kind, id, name }) => (kind === 'unit' && id ? byUnit(id) : kind !== 'group' ? undefined
    : id ?? known.map((one) => groups(one).find((group) => group.name === name)?.id).find(Boolean)));
  return [groupId, ...groupIds, ...toGroupIds, ...[unitId, ...unitIds].filter(Boolean).map(byUnit), ...named,
    ...changes.map((one) => one.groupId)].filter(Number.isInteger);
}

function namesText(names) {
  const more = names.length - MOST_NAMES;
  return more > 0 ? t('assistant.someMore', { names: names.slice(0, MOST_NAMES).join(', '), n: more }) : names.join(', ');
}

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

/** What was in the file that the user opened, and is there no more: every name, for nobody takes that away in passing. */
function takenFromFile(base, state) {
  return groups(base).filter((group) => sourceOf(group) === 'file').flatMap((group) => {
    const left = groupById(state, group.id);
    if (!left) return [`${group.name} (${composition(group)})`];
    const gone = group.units.filter(({ id }) => !left.units.some((unit) => unit.id === id)).length;
    return gone ? [t('assistant.fromFile.units', { name: group.name, n: gone })] : [];
  });
}
