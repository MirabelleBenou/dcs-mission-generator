/** What the players typed or drew themselves can give the enemy away: the waypoints of their flights, and the names in a text. */
import { distance, offset } from '../core/geo.js';
import { mentions } from '../core/mentions.js';
import { diceOf } from './dice.js';
import { lengthOf } from './legs.js';
import { memberTold, toMinute, withToldHours } from './told_way.js';

/** A waypoint this close to the objective stands for it. */
const ON_TARGET_M = { known: 1000, exact: 1000, none: 2500 };
/** The same for what a flight goes for beside the objective, when this level does not tell it. */
const ON_AIM_M = 2500;
/** This close to a threat that is told to the kilometre, it stands for the threat. */
const ON_THREAT_M = 1000;
/** This close to a unit that is not told, it stands on it. It is moved, and not to the middle of a square: that would tell. */
const ON_SECRET_M = 100;
const ASIDE_M = [300, 600];
/** An escort that is this close to what its flights attack flies beside it: a known way aside, that would tell where it is. */
const BESIDE_M = 8500;

/**
 * The routes as the files have them. A point that stands for the objective or for a threat goes where they are said to be, one over
 * another target that is not told goes to the middle of a circle like that of the objective, one that stands on a hidden unit goes a little
 * aside, and a name that is that of an enemy group becomes a number. A flight that has a point elsewhere is told whole by the route that is
 * told: its hours, its speeds and its length (`told_way.js`). This is the only place where that is worked out: whoever writes reads it.
 * @param {{ flights: import('./flights.js').Flight[], unseated: { id: number, name: string, route: import('./flights.js').RoutePoint[] }[],
 *   team: import('./picture.js').TeamTold | null, startS: number }} who  at their true hours; `unseated`: those of the team that the AI
 *   flies, whose hours alone are told
 * @param {import('./picture.js').Intel} intel
 * @param {{ x: number, y: number } | null} site  where the objective is
 * @param {{ groups: object[], objective: object | null, threats: object[], aims: object[], untold: object[] }} secrets  `objective`,
 *   `threats` and `aims`: `x`, `y` and the `place` that is told; `untold`: units; `groups`: those whose names are not told
 * @param {import('./picture.js').Warning[]} warnings  gets one for each route that is not that of the mission, and one for the hours
 * @returns {{ flights: import('./flights.js').Flight[], team: import('./picture.js').TeamTold | null }}  `isKey` marks the point over the
 *   objective: the one that has the hour of the flight, wherever somebody moved it, else the closest to it
 */
export function tellRoutes({ flights, unseated, team, startS }, intel, site, secrets, warnings) {
  const names = namesOf(secrets.groups),
    ways = new Map();
  const tell = (flight) => {
    const way = wayTold(flight, { member: team?.members.find(({ id }) => id === flight.id), intel, site, secrets, names, startS });
    ways.set(flight.id, way);
    return way;
  };
  const seated = flights.map((flight) => {
    const { route, told, isMoved } = tell(flight),
      kept = withoutRepeats(told);
    const changed = route.flatMap((p, i) => (isSame(p, told[i]) && p.name === told[i].name && kept.includes(told[i]) ? [] : [i]));
    if (changed.length)
      warnings.push({ code: 'ROUTE_CHANGED', params: { flight: flight.name, points: changed }, refs: [{ kind: 'group', id: flight.id }] });
    return { ...flight, route: kept, ...(isMoved && { lengthM: lengthOf(kept) }) };
  });
  const moved = unseated.filter((flight) => tell(flight).isMoved);
  if (moved.length)
    warnings.push({
      code: 'HOURS_CHANGED',
      params: { flights: moved.map(({ name }) => name), count: moved.length },
      refs: moved.map(({ id }) => ({ kind: 'group', id })),
    });
  return { flights: seated, team: team && teamBy(team, ways, startS) };
}

/** Several points in a row that are told at one place are one: the one that has the hour, else the first. */
const withoutRepeats = (told) =>
  told.reduce((kept, p) => {
    const last = kept.at(-1),
      isAgain = Boolean(last?.isTarget && p.isTarget) && isSame(p, last);
    return isAgain ? (p.isKey ? kept.with(-1, p) : kept) : [...kept, p];
  }, []);

/** @returns {{ route: object[], told: object[], isMoved: boolean }} the same points in both */
function wayTold({ route }, { member, intel, site, secrets, names, startS }) {
  const isOnTime = Boolean(member) && !member.isOld,
    isOnWay = (i) => i > 0 && route[i].baseId === null,
    isOver = (i) => isOnWay(i) && Boolean(site) && distance(route[i], site) <= ON_TARGET_M[intel];
  const over = nearest(route, isOver, site),
    beside = over === null && member?.role === 'escort' ? besideWhat(route, isOnWay, intel, secrets) : null,
    target = isOnTime && member.atS !== null && member.aim !== 'other' ? (member.key ?? over) : over;
  const told = route.map((point, i) => {
    if (!isOnWay(i)) return point;
    const name = names.some((n) => mentions(point.name, n)) ? `WP${i}` : point.name,
      hour = i === target ? { isKey: true } : {};
    const place = intel === 'exact' ? xy(point) : i === beside?.i ? beside.place : placeToTell(point, isOver(i), secrets);
    return { ...point, ...place, name, isTarget: isOver(i), isTimed: point.isTimed && isSame(point, place), ...hour };
  });
  const isMoved = route.some((point, i) => !isSame(point, told[i]));
  if (!isMoved) return { route, told, isMoved };
  // the hour that stays: over what the flight goes for, else the one that somebody set, else the first
  const own = isOnTime ? member.key : null,
    hours = [member?.atS === null ? null : own, target, beside?.i, own, route.findIndex((p, i) => i > 0 && p.isTimed && p.etaS > 0),
      route.findIndex((p, i) => i > 0 && p.etaS > 0)];
  const at = hours.find((i) => route[i]?.etaS > 0);
  return { route, told: withToldHours(route, told, { startS, at }), isMoved };
}

/** Of the points that pass the test, the closest to a place, the first of them when several are; null without any. */
function nearest(route, test, place) {
  const found = route.map((_, i) => i).filter(test);
  return found.length ? found.reduce((best, i) => (distance(route[i], place) < distance(route[best], place) ? i : best)) : null;
}

/** An escort stays beside those that it goes with, as far from what they attack as it was: the one goes with the other. */
function besideWhat(route, isOnWay, intel, { objective, aims }) {
  if (intel === 'exact') return null;
  const [best] = [objective, ...aims]
    .filter(Boolean)
    .map((what) => ({ what, i: nearest(route, isOnWay, what) }))
    .filter(({ what, i }) => i !== null && distance(route[i], what) <= BESIDE_M)
    .sort((a, b) => distance(route[a.i], a.what) - distance(route[b.i], b.what));
  if (!best) return null;
  const { what, i } = best;
  return { i, place: { x: route[i].x + what.place.x - what.x, y: route[i].y + what.place.y - what.y } };
}

/** The hours of the team by the routes that are told; that of the whole is the hour of those over the objective. */
function teamBy(team, ways, startS) {
  const isMoved = ({ id }) => Boolean(ways.get(id)?.isMoved),
    isSet = team.members.some((member) => member.isMain && isMoved(member));
  const members = team.members.map((member) => (isMoved(member) ? memberTold(member, { ...ways.get(member.id), startS }) : member));
  return { ...team, atS: isSet ? toMinute(startS, team.atS) : team.atS, members };
}

const isSame = (a, b) => a.x === b.x && a.y === b.y;
const xy = ({ x, y }) => ({ x, y });

function placeToTell(point, isTarget, { objective, threats, aims, untold }) {
  if (isTarget && objective) return xy(objective.place);
  const threat = threats.find((t) => distance(t, point) <= ON_THREAT_M);
  if (threat) return xy(threat.place);
  const aim = aims.find((t) => distance(t, point) <= ON_AIM_M);
  if (aim) return xy(aim.place);
  if (!untold.some((unit) => distance(unit, point) <= ON_SECRET_M)) return xy(point);
  const dice = diceOf(`${point.x} ${point.y}`),
    [least, most] = ASIDE_M;
  return offset(point, dice() * 360, least + dice() * (most - least));
}

/** What somebody typed is left as it is, but whoever makes the mission is told when it has the name of an enemy group. */
export function namesInTexts(texts, groups) {
  const names = namesOf(groups);
  return texts.flatMap(({ key, text }) => {
    const name = names.find((n) => mentions(text, n));
    return name === undefined ? [] : [{ code: 'NAME_IN_TEXT', params: { key, name }, refs: [] }];
  });
}

const namesOf = (groups) => groups.flatMap((g) => [g.name, ...g.units.map((u) => u.name)].map((name) => name.trim())).filter(Boolean);
