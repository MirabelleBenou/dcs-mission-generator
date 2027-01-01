/**
 * A proposal in the words of the page. What changes is read in the two missions, value by value (`differences.js`), and never in what was
 * asked nor in what the model says of itself: nothing that changes goes without a word. Apart: what it takes out of a file that somebody
 * else may have written, what was not done, what was refused, the checks that it gives rise to. No DOM.
 *
 * @typedef {Object} Proposal
 * @property {string[]} changes @property {string[]} details  what a draw puts, piece by piece: folded, for whoever wants to read it all
 * @property {string[]} fromFile @property {string[]} notDone @property {string[]} refused @property {string[]} checks
 */
import { distance } from '../../core/geo.js';
import { clock, groupById, groups } from '../../core/views.js';
import { isDrawn, lastForm } from '../panels/asked.js';
import { wrongText } from '../panels/checks.js';
import { refusalText, warningText } from '../refusals.js';
import { groupTitle, objectiveOf } from '../titles.js';
import { hasText, t } from '../i18n.js';
import { distanceText } from '../units.js';
import { hourText, listText, spoken } from '../words.js';
import { drawnText, whyText } from '../why.js';
import { differences } from './differences.js';
import { drawnWords } from './drawn_words.js';
import { notPlaced, notPlacedText } from './flights.js';
import { landmarkOf } from './places.js';
import { sinceLast } from './since.js';
import { newFindings, wayOf } from './summary.js';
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
  const { lines, long, gone } = linesOf(draft, env, last), aside = steps.flatMap((step) => step.aside ?? []);
  const isNewDraw = draw && !seen.steps.includes(steps[last]);
  return {
    changes: together(lines),
    details: together(long),
    fromFile: gone,
    notDone: [...(draw ? drawNotes(steps[last], state) : []), ...(isNewDraw ? sinceLast(seen.state, state, env) : []),
      ...new Set(steps.filter((step) => !step.draw && !step.isAim).flatMap((step) => step.warnings).map((one) => warningText(one))),
      ...aside.filter(({ metres }) => metres >= ASIDE_FROM_M)
        .map(({ metres }) => t('assistant.aside', { distance: distanceText(metres) }))],
    refused: [...new Set(refused.map(({ op, error }) => `${labelOf(op)}${colon()}${refusedText(error, env)}`))],
    checks: newFindings({ state: base, ...env }, { state, ...env })
      .map(({ code, params }) => `${t(`check.${code}`)}${colon()}${wrongText({ code, params: inWords(params, state) })}`),
  };
}

/** The same in one list, for who reads it in lines. */
export const changesOf = (draft, env, refused, seen) => Object.entries(proposalOf(draft, env, refused, seen))
  .flatMap(([part, lines]) => lines.map((text) => ({ part, text })));

/** What he got wrong in writing what he wanted: the name of a field, or of a tool, says nothing to who reads the card. */
const MISWRITTEN = ['MISSING_FIELD', 'UNKNOWN_FIELD', 'BAD_VALUE', 'UNKNOWN_OPERATION', 'UNKNOWN_TOOL'];

/** Under a title that says « Refused » already. */
function refusedText({ code, params = {} }, { terrain }) {
  if (code === 'OPERATION_FAILED') return refusedText(params, { terrain });
  const why = params.why === 'land' && terrain?.isLandlocked ? 'noSea' : params.why;
  if (code === 'BAD_GROUND' && hasText(`assistant.ground.${why}`)) return t(`assistant.ground.${why}`);
  const isSaid = hasText(`refusal.${code}.${params.field}`)
    || (!MISWRITTEN.includes(code) && [`refusal.${code}`, `refusal.${code}.${params.why}`].some(hasText));
  return isSaid ? refusalText({ code, params }) : t('assistant.miswritten');
}

/** What a check says, with what a group is in the place of the code that the draw gave it: « AD-02 » is a name for the game. */
function inWords(params, state) {
  const titles = new Map(groups(state).filter((group) => isDrawn(group) && group.meta.role !== 'flight')
    .map((group) => [group.name, groupTitle(group)]));
  const word = (text) => titles.get(text) ?? text;
  const said = (value) => (Array.isArray(value) ? [...new Set(value.map(said))]
    : typeof value === 'string' ? [...new Set(value.split(', ').map(word))].join(', ') : value);
  const NAMES = ['name', 'names', 'by'];
  const inside = (one) => Object.fromEntries(Object.entries(one).map(([key, value]) => [key, NAMES.includes(key) ? said(value) : value]));
  return { ...inside(params), ...(params.found && { found: params.found.map(inside) }) };
}

/**
 * What becomes of one thing of the map, in lines. @param {import('./draft.js').Draft} draft
 * @param {string} key  `group 12`, as `differences.js` calls it
 */
export function becomes({ base, state }, key) {
  const things = differences(base, state).filter((one) => one.key === key), [one] = things;
  if (!one) return [t('assistant.becomes.same')];
  if (one.was === undefined) {
    const isOfDraw = key.startsWith('group ') && isDrawn(groupById(state, one.id));
    return [t(`assistant.becomes.${isOfDraw ? 'drawn' : 'new'}`)];
  }
  return together(wordsOf(things, base, state).lines);
}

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

/** What a draw gives the mission with the rest, and that nobody has to read to decide: its name, and who holds each airfield. */
const OF_THE_DRAW = ['briefing', 'airbase', 'countries'];

/**
 * All that differs between the mission and the draft. What a draw puts is said site by site; what was done to it afterwards is said by
 * name, as what was there before. `long` holds what is folded.
 */
function linesOf(draft, env, last) {
  const { steps, base, state, isFresh } = draft, hasDraw = last >= 0, column = lastForm(state)?.column?.groupId;
  const isCounted = (group) => hasDraw && (isDrawn(group) || group.meta?.source === 'generated' || group.id === column);
  const things = differences(base, state), { lines, gone } = wordsOf(things, base, state, { isCounted, hasDraw });
  const isOf = (...kinds) => ({ of }) => kinds.includes(of), dated = lines.filter(isOf('date'));
  const rest = lines.filter((line) => !dated.includes(line)), day = dayLines(state, isFresh, dated);
  if (!hasDraw) return { gone, lines: [...day, ...rest], long: [] };
  const drawn = steps[last + 1]?.before ?? state, later = new Set(differences(drawn, state).map(({ kind }) => kind));
  const quiet = rest.filter(isOf(...OF_THE_DRAW.filter((kind) => !later.has(kind)))), { short, long } = drawnWords(draft, env);
  return { gone, lines: [...day, ...aboutLines(state, env), ...short, ...rest.filter((line) => !quiet.includes(line)),
    ...sinceTheDraw(drawn, state, isCounted)], long: [...long, ...quiet] };
}

/** A mission that begins has a day that nobody may have asked for: it is said with the hour. */
function dayLines(state, isFresh, dated) {
  const { date, startS } = clock(state), day = spoken().date(date), hour = hourText(startS);
  if (!isFresh) return dated;
  const isHour = dated.length && dated[0].label !== t('op.date');
  return [isHour ? said(dated[0].label, t('assistant.says.onDay', { hour, day })) : said(t('op.date'), `${day}, ${hour}`)];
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

/** What a draw is about, where that is, and where it goes. */
function aboutLines(state, env) {
  const objective = objectiveOf(state), near = objective && landmarkOf(env.terrain, objective), { name: place, ...way } = near ?? {};
  const moving = objective?.ref.kind === 'group' && wayOf({ state, terrain: env.terrain }, groupById(state, objective.ref.id));
  return [
    objective && said(t('op.generate'), [t(`genre.${state.meta.generator.summary.genre}`), objective.title,
      near && (near.distanceM >= NEXT_TO_M ? lowered(whyText({ code: 'NEAR_PLACE', params: { place, ...way } })) : spoken().at(place))]
      .filter(Boolean).join(', ')),
    moving?.goesTo && said(null, goesText(moving)),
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
