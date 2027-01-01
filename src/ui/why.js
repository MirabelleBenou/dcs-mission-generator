/**
 * Why a group is where it is: the reasons of the generator, each in a sentence. The draw wrote them once; when things have moved since,
 * what can be measured again is, what is no longer true goes away, and the rest says that it dates from the draw.
 */
import { distance, headingTo } from '../core/geo.js';
import { limitOf } from '../core/lift-hour.js';
import { timesOf, wayLengthM } from '../core/session.js';
import { teamOf } from '../core/team.js';
import { notesOf } from '../core/triggers/notes.js';
import { clock, groupById, groups } from '../core/views.js';
import { angleBetween } from '../engine/geometry.js';
import { nearestPlace } from '../engine/place.js';
import { el } from './dom.js';
import { t } from './i18n.js';
import { baseTitle, fromPlace } from './names.js';
import { redrawnIn } from './panels/asked.js';
import { objectiveOf } from './titles.js';
import { distanceText, heightText } from './units.js';
import { anyTypeName, hourText, number, spoken, yearsText } from './words.js';

/** How the values of a reason are written, by their name. */
const WRITTEN = {
  place: name => ({ place: name, ofPlace: spoken().of(name) }),
  base: name => ({ base: name, ofBase: spoken().of(name), fromBase: spoken().from(name) }),
  wanted: name => ({ wanted: name }),
  airfield: name => ({ airfield: name, ofAirfield: spoken().of(name) }),
  distanceM: metres => ({ distance: distanceText(metres) }),
  lengthM: metres => ({ length: distanceText(metres) }),
  widthM: metres => ({ width: distanceText(metres) }),
  rangeM: metres => ({ range: distanceText(metres) }),
  heightM: metres => ({ height: heightText(metres) }),
  headingDeg: deg => ({ towards: spoken().towards(deg), heading: spoken().heading(deg) }),
  fromS: seconds => ({ from: hourText(seconds) }),
  untilS: seconds => ({ until: hourText(seconds) }),
  atS: seconds => ({ time: hourText(seconds) }),
  clearM: metres => ({ clear: distanceText(metres) }),
  type: name => ({ type: anyTypeName(name) }),
};

/** A reason that is said in several ways: which one goes with its values. */
const VARIANTS = {
  ALREADY_ON_MAP: ({ widthM }) => (widthM ? '' : '.length'),
  WEAPON_RANGE: ({ coversObjective }) => (coversObjective ? '' : '.short'),
  ON_THE_ROAD: ({ network }) => (network === 'main' ? '.main' : ''),
  TRIPS: ({ trips, groups }) => (groups === 1 ? '.single' : trips > 1 ? '.again' : ''),
  MEN_GET_OFF: ({ place, groups: count }) => `${place ? '.from' : ''}${count === 1 ? '.single' : ''}`,
  ROUTE: ({ groundMin, airMin, isCarrying }) => (isCarrying && airMin ? '.stops' : groundMin && airMin ? '.both' : groundMin ? '.ground'
    : airMin ? '.air' : ''),
};

/** @param {{ code: string, params?: Object }} reason */
export function whyText({ code, params = {} }) {
  if (code === 'SERVES') return t(`serves.${params.role}`, params);
  const values = Object.assign({ ...params }, ...Object.entries(params).map(([name, value]) => WRITTEN[name]?.(value) ?? {}));
  if (code === 'ALREADY_ON_MAP') Object.assign(values, sizeOf(params));
  const variant = VARIANTS[code]?.(params) ?? '';
  return t(`why.${code}${variant}`, values);
}

/** The size of a thing of the map as the briefing gives it: to the metre, to ten of them from a kilometre on. */
const sizeOf = ({ lengthM = 0, widthM = 0 }) => ({ length: heightText(lengthM < 1000 ? lengthM : Math.round(lengthM / 10) * 10),
  width: heightText(widthM) });

// ---- as things stand now

/** An objective this far from where the draw had put it has moved; less is only the first of its units, not its middle. */
const MOVED_M = 500;
/** The vehicles of a site do not all look the same way: turned further than this from the front, one does not face the players. */
const FACING_DEG = 45;
/** A convoy stops where its road passes closest to the objective. */
const ARRIVES_WITHIN_M = 3000;

/**
 * What is measured again: the new values, null when the reason is no longer true, undefined when nothing here can tell.
 * @type {Object<string, (now: { here: Object, goal: Object|null, base: Object|undefined, terrain: Object|null, rangeM: number|undefined },
 *   then: Object) => Object|null|undefined>}
 */
const MEASURED = {
  NEAR_PLACE({ here, terrain }) {
    const { name: place, ...near } = (terrain && nearestPlace(terrain, here)) ?? {};
    return place && { place, ...near };
  },
  FLIGHT_FROM_BASE({ here, base }, { base: name, distanceM, minutes }) {
    const metres = base?.name === name && distance(base, here);
    return metres && distanceM ? { base: name, distanceM: metres, minutes: Math.round(minutes * metres / distanceM) } : undefined;
  },
  FROM_OBJECTIVE: fromGoal,
  SECOND_OBJECTIVE: fromGoal,
  FRIENDLY_LINE: fromGoal,
  WEAPON_RANGE: ({ here, goal }, { rangeM }) => (goal ? { rangeM, coversObjective: distance(goal, here) < rangeM } : undefined),
  FACES_PLAYERS: ({ here }, { headingDeg }) => facing(here, headingDeg),
  BASE_OUT_OF_REACH({ here, base, rangeM }, { base: name }) {
    if (base?.name !== name || !rangeM) return undefined;
    const distanceM = distance(base, here);
    return distanceM > rangeM ? { base: name, distanceM } : null;
  },
  DRIVES_TO_OBJECTIVE({ here: { route }, goal }) {
    return goal && route?.length && distance(route.at(-1), goal) < ARRIVES_WITHIN_M ? {} : null;
  },
  ROUTE: ({ here: { route } }) => (route?.length > 1 ? asFlown(route) : undefined),
};

/** A route as it is now, moved or not: the draw cannot say what a flight waits for. */
function asFlown(route) {
  const { flownMin: minutes, ...waits } = timesOf(route);
  return { lengthM: wayLengthM(route), minutes, ...waits };
}

function fromGoal({ here, goal }) {
  if (!goal) return undefined;
  return goal.ref.id === here.id ? null : { distanceM: distance(goal, here), headingDeg: headingTo(goal, here) };
}

/** The heading of this very group, when it is still that of the front. */
function facing({ headingDeg }, front) {
  return angleBetween(headingDeg, front) <= FACING_DEG ? { headingDeg } : null;
}

/** What hangs on a place, and cannot be measured here. */
const OF_THE_DRAW = ['ROAD_NEARBY', 'ON_ARRIVAL_AXIS', 'BEHIND_OBJECTIVE', 'AROUND_OBJECTIVE', 'HIGH_GROUND', 'ON_THE_ROAD',
  'ON_AIRFIELD', 'ACROSS_YOUR_AXIS', 'ROUTE_AVOIDS_FIRE', 'ROUTE_UNDER_FIRE', 'RUNWAY_TARGET', 'ALREADY_ON_MAP',
  'FACES_OURS', 'COMES_TO_OURS', 'COMES_TO_THEM', 'THEN_COMES_TO_OURS', 'THEN_GOES_TO_THEM',
  'ROAD_BETWEEN', 'WATER_BETWEEN', 'ON_ITS_WAY', 'DECOY', 'HIDDEN_BY_GROUND', 'OVER_AT',
  'OPENS_THE_WAY', 'KEEPS_THE_SKY', 'KEEPS_THE_SKY_OF', 'HUNTS_FROM', 'ON_STATION', 'SILENCED_BEFORE',
  'FAR_FROM_ENEMY', 'OUT_OF_THEIR_REACH', 'ALONG_THE_FRONT',
  'MEN_GET_OFF', 'MEN_WAIT', 'MEN_AT_THE_BASE', 'OPEN_GROUND', 'OUT_OF_RANGE_THERE', 'BESIDE_THE_WAY', 'COMES_TOO_LATE',
  'TRIPS', 'LANDS_AT'];

/**
 * What is told by the clock, in seconds after midnight: read in the mission as it is now, whose hour may have changed since the draw. Null
 * when there is no such hour any more.
 * @type {Object<string, (state: Object, group: import('../core/views.js').GroupView | null, then: Object) => Object | null>}
 */
const BY_THE_CLOCK = {
  MEN_IN_TIME: (state, group) => hourOfMen(state, group, lift => limitOf(state, lift)),
  COMES_TOO_LATE: (state, group) => hourOfMen(state, group, ({ lateS }) => lateS),
  ON_STATION_AT(state, group, then) {
    const there = group && teamOf(state, groups(state))?.members.find(one => one.group.id === group.id), { startS } = clock(state);
    return there ? { fromS: startS + there.onStationS, untilS: startS + there.untilS } : then;
  },
};

/** What the last draw noted says nothing of a group that was there before it. */
function hourOfMen(state, group, hourIn) {
  const { lift } = state.meta.generator?.summary ?? {}, seconds = lift && !(group && !isOfLastDraw(state, group)) && hourIn(lift);
  return Number.isFinite(seconds) ? { atS: clock(state).startS + seconds } : null;
}

/**
 * Where the players find the objective, or null. One that drives starts elsewhere: it is as far from there now as it was at the draw.
 * Men get off at the mark of the drop-off, whatever becomes of those who hold the place.
 * @param {import('../core/state.js').State} state @param {Object} [summary]  what the last draw noted
 */
export function goalOf(state, { objective, start, contact, lift } = {}) {
  const goal = objectiveOf(state);
  if (lift) return { ...goal, x: lift.drop.x, y: lift.drop.y };
  if (!goal || !start || contact?.stance === 'advances') return goal;
  return { ...goal, x: goal.x + objective.x - start.x, y: goal.y + objective.y - start.y };
}

/**
 * @param {{ state: Object, terrain: Object|null }} store
 * @param {import('../core/views.js').GroupView | null} group  the one that the reasons are about; null for the objective of the draw
 * @param {{ code: string, params?: Object }[]} reasons
 * @returns {{ code: string, params: Object, old: boolean }[]}  `old`: true at the time of the draw, and nobody can say since
 */
export function reasonsNow({ state, terrain }, group, all) {
  // what a flight that takes men waits for is on the ground, and not in the air
  const isCarrying = all.some(({ code }) => code === 'TRIPS');
  const reasons = all.map(({ code, params }) => ({ code, params: code in BY_THE_CLOCK ? BY_THE_CLOCK[code](state, group, params)
    : code === 'ROUTE' && isCarrying ? { ...params, isCarrying } : params })).filter(({ params }) => params !== null);
  const { summary } = state.meta.generator ?? {}, goal = goalOf(state, summary), here = group ?? goal;
  const hasMoved = (group && (group.meta.touched || !isOfLastDraw(state, group))) || !goal || !summary?.objective
    || distance(summary.objective, goal) > MOVED_M;
  const isPastReason = one => (one.code === 'STRONGER' && areForcesTouched(state)) || isOfAnotherStart(state, one);
  if (!hasMoved) {
    return reasons.flatMap(({ code, params = {} }) => {
      const said = code === 'FACES_PLAYERS' && group ? facing(group, params.headingDeg)
        : code === 'ROUTE' && group?.route.length > 1 ? { ...asFlown(group.route), ...(isCarrying && { isCarrying }) } : params;
      return said ? [{ code, params: said, old: isPastReason({ code, params }) }] : [];
    });
  }
  const now = { here, goal, base: summary?.base, terrain, rangeM: reasons.find(({ code }) => code === 'WEAPON_RANGE')?.params.rangeM };
  return reasons.flatMap(({ code, params = {} }) => {
    const measured = here && MEASURED[code]?.(now, params);
    if (measured === null && here) return [];
    const isOld = code in MEASURED || OF_THE_DRAW.includes(code) || isPastReason({ code, params });
    return [{ code, params: measured || params, old: !measured && isOld }];
  });
}

/** Did somebody touch one of the two forces of a close support, or take it away? How strong they were is then no news. */
export function areForcesTouched(state) {
  const { groupId, friendsId } = state.meta.generator?.summary?.success ?? {};
  return friendsId !== undefined && [groupId, friendsId].map(id => groupById(state, id)).some(group => !group || group.meta?.touched);
}

/** The sentence that makes the two forces of a close support wait, as it is now; undefined when nothing does. */
function waitOf(state) {
  const { groupId, friendsId } = state.meta.generator?.summary?.success ?? {};
  return friendsId === undefined ? undefined : notesOf(state).find(({ recipe, values }) => recipe === 'fightWaits'
    && [groupId, friendsId].every(id => [values?.groupId, values?.otherId].includes(id)));
}

/** What a force waits for, or the hour of its way, as the draw gave them: somebody may have set the start of the fight again since. */
const isOfAnotherStart = (state, { code, params = {} }) => (code.startsWith('WAITS_')
  ? waitOf(state)?.values.distanceM !== params.distanceM : ['COMES_TO_OURS', 'COMES_TO_THEM'].includes(code) && Boolean(waitOf(state)));

/** The hours of two that the draw gave, and that the mission rounds its own way. */
const SAME_MINUTES = 1;
/** So many minutes after the first shots, the draw says it: see `warnings.js`. */
const LATE_MIN = 2;

/** How long after the first shots the flights come: what the draw said, until somebody sends them at another hour; null when none does. */
function lateNow(state, minutes) {
  const { order: { side }, summary } = state.meta.generator, isOurs = group => group.side === side && !group.dead && !group.lateActivation;
  const hours = groups(state).filter(isOurs).map(({ route }) => route.find(({ name }) => name === 'OBJ')?.etaS).filter(s => s > 0);
  const now = Math.round((Math.min(...hours) - summary.contact?.atS) / 60);
  return !hours.length ? null : Math.abs(now - minutes) <= SAME_MINUTES ? minutes : now;
}

/**
 * What the draw said of the two forces of a close support, as it stands now: the same, with the minutes of today, or null when it is past.
 * @param {{ code: string, params?: Object }} refused
 */
export function asItStands(state, refused) {
  const { code, params = {} } = refused;
  if (code.startsWith('FORCE_')) return areForcesTouched(state) ? null : refused;
  if (code === 'FIGHT_NOT_SO_SOON') return waitOf(state)?.values.distanceM === params.rangeM ? refused : null;
  if (code !== 'FRIENDS_GONE') return refused;
  const minutes = waitOf(state) ? null : lateNow(state, params.minutes);
  return minutes === params.minutes ? refused : minutes >= LATE_MIN ? { ...refused, params: { ...params, minutes } } : null;
}
export const isPast = (state, refused) => asItStands(state, refused) === null;

/** A draw takes away what nobody touched or locked: what is held may be older than the last one, unless its site has a place in it. */
function isOfLastDraw(state, group) {
  if (redrawnIn(state)(group)) return true;
  const placed = Object.values(state.meta.generator?.slots ?? {}).flat();
  return placed.some(id => id === group.id || groupById(state, id)?.meta?.site === group.meta.site);
}

/** @param {{ code: string, params?: Object }[]} reasons  as `reasonsNow` gives them */
export const whyList = reasons => el('ul', { class: 'mg-why' }, ...reasons.map(reason =>
  el('li', {}, reason.old ? t('why.then', { text: whyText(reason) }) : whyText(reason))));

/**
 * What the generator could not do, or wants the players to know.
 * @param {{ role: string, code: string, params?: Object }} refused
 * @param {{ params: Object }} [pad]  the forward pad that would do, for a way that is too far
 */
export function drawnText({ role, code, params: own = {} }, pad) {
  const isTooFar = code === 'TOO_FAR_FOR_SESSION', params = { ...own, ...pad?.params };
  const variant = isTooFar ? wayOut(params, pad) : params.what ? `.${params.what}` : code === 'OWN_HOUR' && params.fits ? '.fits' : '';
  return t(`draw.${code}${variant}`, { ...params, n: params.points, role: t(`draw.role.${role}`),
    type: params.type && anyTypeName(params.type), ...(params.served && { served: anyTypeName(params.served) }),
    ...(params.wanted && wantedText(params)), ...(params.base && { from: fromPlace(baseTitle(params.base)) }),
    ...(isTooFar && params.base && { base: fromPlace(baseTitle(params.base)) }),
    ...(params.ratio && { ratio: number(params.ratio) }),
    ...(params.distanceM !== undefined && { distance: distanceText(params.distanceM) }),
    ...(params.lengthM !== undefined && { length: distanceText(params.lengthM) }),
    ...(params.ship && { ship: anyTypeName(params.ship) }),
    ...(OF_OTHER_YEARS.includes(code) && { years: yearsText(params) }),
    ...(params.leastM !== undefined && { least: distanceText(params.leastM), most: distanceText(params.mostM) }),
    ...(params.rangeM !== undefined && { range: distanceText(params.rangeM) }) });
}

/** What was asked and could not be: a role, and what keeps it from being, or the base that had no room. */
const wantedText = ({ wanted, why, ...params }) => (why ? { wanted: t(`order.role.${wanted}.short`), why: t(`order.role.${why}`, params) }
  : { wanted: baseTitle(wanted) });

/** What is there though it is not of the year of the mission. */
const OF_OTHER_YEARS = ['OF_OTHER_YEARS', 'SHIP_OF_OTHER_YEARS'];

/** What would make a way fit: a longer session, another base, a pad where no base will do, one of two, or nothing. */
const wayOut = ({ neededMin, base }, pad) => `.${neededMin ? 'time' : 'never'}${base ? 'OrBase' : pad ? 'OrPad' : ''}`;
