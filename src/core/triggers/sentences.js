/**
 * What each sentence of the assistant writes in the mission: conditions and actions of the DCS editor, never a script, so that it opens
 * and changes there. Each is a plain function of its values and of what was made for it, so that writing it twice gives the same.
 *
 * @typedef {{ keys: Record<string, string>, zoneId?: number, fromZoneId?: number, unitIds?: number[], groupIds?: number[], men?: number,
 *   targetZoneId?: number, late?: boolean, beside?: { x: number, y: number } }} Made
 *   `keys`: the keys of its texts, by the name of the blank; `zoneId`: the zone that is its own; `fromZoneId`: the other one, for a
 *   sentence that has two; `unitIds`: the units it names one by one; `groupIds`: the groups that are its own; `men`: how many an aircraft
 *   takes at most; `targetZoneId`: the zone of a target of the map; `late`: it is the one that made its group wait; `beside`: from the
 *   middle of the men to where one lands for them
 * @typedef {{ id: number, recipe: string, name: string, values: object, made: Made }} Sentence
 */
import { carryingRules, endsOf, landedIn, marking, togetherRules, winsOf } from './carried.js';

/** The counter that every sentence adds its points to. */
export const POINTS_FLAG = 'MG_POINTS';
/** The recipe that loads the scripts of the user. It is not a sentence: the operations on files write it. */
export const SCRIPTS = 'loadScripts';
/** When a script loads: as the mission starts, or one second later, once the libraries are there. */
export const LOAD_AT = ['start', 'afterLibraries'];

const MESSAGE_S = 15;
const CHOSEN = 1,
  ANSWERED = 2;
const CAME = 1;
const UNIT_TYPES = { plane: 'AIRPLANE', helicopter: 'HELICOPTER' };
const SMOKE_COLOURS = { green: '0', red: '1', white: '2', orange: '3', blue: '4' };

const after = (seconds) => ({ predicate: 'c_time_after', seconds });
const flagIs = (flag, value) => ({ predicate: 'c_flag_equals', flag, value });
const activate = (group) => ({ predicate: 'a_activate_group', group });
const text = (key) => ({ text: key, KeyDict_text: key });
const once = (rules, actions) => ({ predicate: 'triggerOnce', rules, actions });
const always = (rules, actions) => ({ predicate: 'triggerContinious', rules, actions });

/** Any of these lists of conditions: « and » holds tighter than « or », so no bracket is needed, and DCS has none. */
const anyOf = (lists) => lists.flatMap((conditions, i) => (i ? [{ predicate: 'or' }, ...conditions] : conditions));

/** The name that a sentence gives to its flag and to its smoke. */
export const flagOf = (id) => `MG_${id}`;

function message(side, key, seconds = MESSAGE_S) {
  if (!key) return [];
  return [{ predicate: 'a_out_text_delay_s', coalitionlist: side, ...text(key), seconds, clearview: false, start_delay: 0 }];
}

function destroyed({ id }, { unitIds, targetZoneId }) {
  if (targetZoneId) return { predicate: 'c_dead_zone', zone: targetZoneId };
  return unitIds ? { predicate: 'c_unit_dead', unit: unitIds[0] } : { predicate: 'c_group_dead', group: id };
}

/** The flight in the zone, or any aircraft of the side, or its helicopters alone: vehicles that are already there must not count. */
function near({ flightId, side, aircraft }, { zoneId: zone }) {
  if (flightId) return [[{ predicate: 'c_part_of_group_in_zone', group: flightId, zone }]];
  const types = aircraft ? [UNIT_TYPES[aircraft]] : Object.values(UNIT_TYPES);
  return types.map((unitType) => [{ predicate: 'c_part_of_coalition_in_zone', coalitionlist: side, zone, unitType }]);
}

/** The same for several flights that one waits for: the first of them is enough. */
const nearOne = ({ flights, side }, made) => (flights ? flights.flatMap((flightId) => near({ flightId }, made)) : near({ side }, made));

function menuItem(side, key, flag) {
  const item = { predicate: 'a_add_radio_item_for_coalition', coalitionlist: side, radiotext: key, KeyDict_radiotext: key };
  return once([after(1)], [{ ...item, flag, value: CHOSEN }]);
}

/** What stops at the first second must not start in the same one. */
const fromSecond2 = (lists) => lists.map((conditions) => [after(2), ...conditions]);

const counted = (points) => (points > 0 ? [{ predicate: 'a_inc_flag', flag: POINTS_FLAG, value: points }] : []);

const WRITERS = {
  groupDestroyed: ({ target, points, side }, made) => [
    once([destroyed(target, made)], [...message(side, made.keys.text), ...counted(points)]),
  ],
  troopsCarried: (values, made, own, id) => carryingRules(values, made, { id, own, points: POINTS_FLAG, teamFlag: flagOf }),
  troopsTogether: (values, made, own) => togetherRules(values, made, { own, points: POINTS_FLAG }),
  loadDelivered: ({ points, side }, { unitIds: [cargo], zoneId: zone, keys }, flag, id) => [
    ...marking(id, side, [[zone, keys.toMark]]),
    once([{ predicate: 'c_cargo_unhooked_in_zone', cargo, zone }], [...message(side, keys.text), ...counted(points)]),
  ],
  // men whom the AI puts down are the same as those who climbed aboard: a group counts once all of it is there
  troopsArrived: ({ troops, enough = troops.length, points, side, beforeS }, { zoneId: zone, keys }, flag, id) => {
    const there = `${flag}_THERE`,
      oneMore = { predicate: 'a_inc_flag', flag: there, value: 1 },
      ends = { total: troops.length, enough, beforeS, side, keys, wins: winsOf(side, keys.text, points, POINTS_FLAG) };
    return [
      ...marking(id, side, [[zone, keys.toMark]]),
      ...troops.map((group) => once([{ predicate: 'c_all_of_group_in_zone', group, zone }], [oneMore])),
      ...endsOf({ delivered: there, ended: `${flag}_ENDED` }, ends),
    ];
  },
  playerNear: (values, made) => [once(anyOf(near(values, made)), [activate(values.spawnId)])],
  ambush: (values, made) => [
    once([after(1)], [{ predicate: 'a_group_off', group: values.groupId }]),
    once(anyOf(fromSecond2(near(values, made))), [{ predicate: 'a_group_on', group: values.groupId }]),
  ],
  reinforceAtTime: ({ afterS, spawnId, side }, { keys }) => [once([after(afterS)], [activate(spawnId), ...message(side, keys.text)])],
  reinforceMaybe: ({ afterS, chancePercent, spawnId }, made, flag) => [
    { predicate: 'triggerStart', rules: [], actions: [{ predicate: 'a_set_flag_random', flag, min_value: 1, max_value: 100 }] },
    once([after(afterS), { predicate: 'c_flag_less', flag, value: chancePercent + 1 }], [activate(spawnId)]),
  ],
  reactToLosses: ({ groupId, remainingPercent, delayS, spawnId }, made, flag) => [
    once([{ predicate: 'c_group_life_less', group: groupId, percent: remainingPercent }], [{ predicate: 'a_set_flag', flag }]),
    once([{ predicate: 'c_time_since_flag', flag, seconds: delayS }], [activate(spawnId)]),
  ],
  convoyLeaves: (values, made) => [
    once([after(1)], [{ predicate: 'a_group_stop', group: values.groupId }]),
    once(anyOf([...fromSecond2(near(values, made)), [after(values.afterS)]]), [{ predicate: 'a_group_resume', group: values.groupId }]),
  ],
  // `others` are there too early for the rest: that they came, within a wider zone, is remembered, and only counts from their hour on
  fightWaits: (values, made, flag) => {
    const { groupId, otherId, others: flights, othersAfterS } = values,
      switched = (predicate) => [groupId, otherId].map((group) => ({ predicate, group }));
    const asleep = once([after(1)], switched('a_group_off')),
      wakes = fromSecond2(nearOne(values, made));
    if (!flights) return [asleep, once(anyOf(wakes), switched('a_group_on'))];
    const passed = fromSecond2(nearOne({ flights }, { zoneId: made.fromZoneId })),
      comes = once(anyOf(passed), [{ predicate: 'a_set_flag_value', flag, value: CAME }]);
    return [asleep, comes, once(anyOf([...wakes, [after(othersAfterS), flagIs(flag, CAME)]]), switched('a_group_on'))];
  },
  flightLanded: ({ side }, { unitIds = [], zoneId, keys }) => [
    once(anyOf(unitIds.map((unit) => landedIn(unit, zoneId))), message(side, keys.text)),
  ],
  // the command stays in the menu: DCS gives the number of one that is taken off to the next, and an open menu would then run that one
  radioCommand: ({ side, colour }, { zoneId, keys }, flag) => [
    menuItem(side, keys.menuText, flag),
    always(
      [flagIs(flag, CHOSEN)],
      [
        { predicate: 'a_set_flag_value', flag, value: ANSWERED },
        { predicate: 'a_explosion_marker', zone: zoneId, altitude: 1, color: SMOKE_COLOURS[colour], name: flag },
      ],
    ),
  ],
  threatSwitchedOff: ({ side, groupId }, { keys }, flag) => [
    menuItem(side, keys.menuText, flag),
    once([flagIs(flag, CHOSEN)], [{ predicate: 'a_group_off', group: groupId }]),
  ],
  messageAtStart: ({ side, durationS }, { keys }) => [once([after(1)], message(side, keys.text, durationS))],
  endMission: ({ target, afterS, delayS, side }, made) => [
    once(
      [after(afterS), destroyed(target, made)],
      [...message(side, made.keys.text), { predicate: 'a_end_mission', winner: side, ...text(made.keys.text), start_delay: delayS }],
    ),
  ],
  [SCRIPTS]: ({ files }, { keys }) => {
    const [start, later] = LOAD_AT;
    const load = (when) =>
      files.filter(({ loadAt }) => loadAt === when).map(({ name }) => ({ predicate: 'a_do_script_file', file: keys[name] }));
    return [{ predicate: 'triggerStart', rules: [], actions: load(start) }, once([after(1)], load(later))].filter(
      ({ actions }) => actions.length,
    );
  },
};

/**
 * The entries of `trigrules` that a sentence stands for, as plain JavaScript.
 * @param {Sentence} sentence
 */
export function rulesOfSentence({ id, recipe, name, values, made }) {
  const rules = WRITERS[recipe](values, made, flagOf(id), id);
  return rules.map((rule, i) => ({
    rules: rule.rules,
    eventlist: '',
    comment: rules.length > 1 ? `${name} (${i + 1})` : name,
    predicate: rule.predicate,
    actions: rule.actions,
  }));
}
