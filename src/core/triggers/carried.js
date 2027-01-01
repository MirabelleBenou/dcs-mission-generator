/**
 * The entries of `trigrules` for « Carry troops »: counters, and not one group for each aircraft. Whichever aircraft lands at the pick-up
 * takes the next group; an empty seat stops nothing, one aircraft can go twice, and men who are lost are lost. Nothing but conditions and
 * actions of the DCS editor.
 *
 * Whether an aircraft is full belongs to the aircraft, not to the sentence: two sentences for one flight share that flag, so that it never
 * has the men of both aboard, and what it weighs is always that of the only men who are there.
 */
const MESSAGE_S = 15,
  ON_THE_GROUND_M = 5,
  STANDS_STILL_MPS = 1;
/** DCS takes the number of a mark from 1 to 100. */
const MARKS = 100;

const after = (seconds) => ({ predicate: 'c_time_after', seconds }),
  inTime = (seconds) => ({ predicate: 'c_time_before', seconds });
const isUp = (flag) => ({ predicate: 'c_flag_is_true', flag }),
  isDown = (flag) => ({ predicate: 'c_flag_is_false', flag }),
  under = (flag, value) => ({ predicate: 'c_flag_less', flag, value }),
  over = (flag, value) => ({ predicate: 'c_flag_more', flag, value }),
  upFor = (flag, seconds) => ({ predicate: 'c_time_since_flag', flag, seconds });
const raise = (flag) => ({ predicate: 'a_set_flag', flag }),
  lower = (flag) => ({ predicate: 'a_clear_flag', flag }),
  count = (flag, value = 1) => ({ predicate: 'a_inc_flag', flag, value });
const text = (key) => ({ text: key, KeyDict_text: key });
const once = (rules, actions) => ({ predicate: 'triggerOnce', rules, actions }),
  eachTime = (rules, actions) => ({ predicate: 'triggerFront', rules, actions });

/** The aircraft is down in the zone: less than five metres above the ground, and almost still. */
export const landedIn = (unit, zone) => [
  { predicate: 'c_unit_in_zone', unit, zone },
  { predicate: 'c_unit_altitude_lower_AGL', unit, altitude: ON_THE_GROUND_M },
  { predicate: 'c_unit_speed_lower', unit, speedU: STANDS_STILL_MPS },
];

/** Up while somebody is aboard this aircraft, whichever sentence put him there. */
export const fullOf = (unit) => `MG_FULL_${unit}`;

const toCrew = (unit, key) =>
  key ? [{ predicate: 'a_out_text_delay_u', unit, ...text(key), seconds: MESSAGE_S, clearview: false, start_delay: 0 }] : [];
const toSide = (side, key) =>
  key ? [{ predicate: 'a_out_text_delay_s', coalitionlist: side, ...text(key), seconds: MESSAGE_S, clearview: false, start_delay: 0 }] : [];
const load = (unit, kg) => ({ predicate: 'a_set_internal_cargo_unit', unit, cargo_mass: kg });

/** Marks of its own on the F10 map of a side, one second after the start, as one trigger or none. `marks`: `[zone, key]`. */
export function marking(id, side, marks) {
  const shown = marks.filter(([, key]) => key),
    markOf = ([zone, key], i) => ({
      ...{ predicate: 'a_mark_to_coalition', value: ((2 * id + i - 2) % MARKS) + 1, ...text(key) },
      // the editor gives the comment a key too, and Lua would stop on one that is not in the dictionary
      ...{ zone, coalitionlist: side, readonly: true, comment: key, KeyDict_comment: key },
    });
  return shown.length ? [once([after(1)], shown.map(markOf))] : [];
}

/** One aircraft: men climb aboard, are aboard, get off, are on the ground, or are lost with it. */
function aircraftRules(unit, i, { troops, boardS, leaveS, side, manKg }, { zoneId, fromZoneId, keys, men }, flags) {
  const [landed, aboard, arrived] = ['LANDED', 'ABOARD', 'ARRIVED'].map((name) => `${flags.own}_${name}_${i + 1}`),
    full = fullOf(unit),
    boards = [...landedIn(unit, fromZoneId), isDown(full), under(flags.taken, troops.length)],
    leaves = [isUp(aboard), ...landedIn(unit, zoneId)];
  // a flag that is up already may keep the hour at which it went up: it goes down first. « Each time » waits for what was false to become
  // true: for an aircraft that is parked there from the start, the first second makes it false
  return [
    eachTime([after(1), ...boards], [lower(landed), raise(landed), ...toCrew(unit, keys.boarding)]),
    eachTime(
      [upFor(landed, boardS), ...boards],
      [lower(landed), raise(aboard), raise(full), count(flags.taken), load(unit, men * manKg), ...toCrew(unit, keys.aboard)],
    ),
    eachTime(leaves, [lower(arrived), raise(arrived), ...toCrew(unit, keys.leaving)]),
    eachTime(
      [upFor(arrived, leaveS), ...leaves],
      [lower(arrived), lower(aboard), lower(full), count(flags.delivered), load(unit, 0), ...toCrew(unit, keys.delivered)],
    ),
    eachTime(
      [isUp(aboard), { predicate: 'c_unit_dead', unit }],
      [lower(aboard), lower(full), lower(arrived), lower(landed), count(flags.lost), ...toSide(side, keys.lost)],
    ),
  ];
}

/**
 * A group that is destroyed before anybody took it climbs aboard nothing: when its turn comes, it is passed over and counts as lost. These
 * come before the aircraft, which then find the next one. Nothing tells how many men are left in a group that was only hurt: it goes whole.
 */
const passedOver = ({ troops, side }, { keys }, flags) =>
  troops.map((group, j) =>
    once(
      [after(1), under(flags.taken, j + 1), ...(j ? [over(flags.taken, j - 1)] : []), { predicate: 'c_group_dead', group }],
      [count(flags.taken), count(flags.lost), ...toSide(side, keys.fallen)],
    ),
  );

/**
 * The rules of the sentence, in the order in which DCS has to read them: three for each group, one of them before the aircraft, five for
 * each aircraft, and the ends. With the men of two groups of different sizes, an aircraft weighs the larger one: nothing tells which group
 * it takes. With an hour (`beforeS`), only what is on the ground before it is a success.
 * @param {object} values  `{ flightId, troops, enough, points, side, manKg, boardS, leaveS, … }`
 * @param {import('./sentences.js').Made} made
 * @param {{ id: number, own: string, points: string }} named  the number of the sentence, its flag, and the one that counts the points
 */
export function carryingRules(values, made, { id, own, points: pointsFlag }) {
  const { troops, enough = troops.length, points, side, beforeS } = values,
    { zoneId, fromZoneId, unitIds, groupIds, keys } = made;
  const flags = { own, taken: `${own}_TAKEN`, delivered: `${own}_DELIVERED`, lost: `${own}_LOST` };
  const isLast = (j) => j === troops.length - 1,
    wins = [...toSide(side, keys.text), ...(points > 0 ? [count(pointsFlag, points)] : [])];
  // one end is told: it is won in time, or no longer possible, or too late
  const mostLost = troops.length - enough,
    before = beforeS ? [inTime(beforeS)] : [],
    isOpen = [under(flags.delivered, enough), ...(keys.failed ? [under(flags.lost, mostLost + 1)] : [])];
  return [
    ...marking(id, side, [
      [fromZoneId, keys.fromMark],
      [zoneId, keys.toMark],
    ]),
    ...passedOver(values, made, flags),
    ...unitIds.flatMap((unit, i) => aircraftRules(unit, i, values, made, flags)),
    ...troops.map((group, j) =>
      once([over(flags.taken, j)], [{ predicate: 'a_deactivate_group', group }, ...(isLast(j) ? toSide(side, keys.nobodyLeft) : [])]),
    ),
    ...groupIds.map((group, j) => once([over(flags.delivered, j)], [{ predicate: 'a_activate_group', group }])),
    ...(wins.length ? [once([over(flags.delivered, enough - 1), ...before], wins)] : []),
    ...(beforeS && keys.late ? [once([after(beforeS), ...isOpen], toSide(side, keys.late))] : []),
    ...(keys.failed ? [once([over(flags.lost, mostLost), ...before], toSide(side, keys.failed))] : []),
  ];
}
