/** What the players typed or drew themselves can give the enemy away: the waypoints of their flights, and the names in a text. */
import { distance, offset } from '../core/geo.js';
import { diceOf } from './dice.js';

/** A waypoint this close to the objective stands for it. */
const ON_TARGET_M = { known: 1000, exact: 1000, none: 2500 };
/** This close to a threat that is told to the kilometre, it stands for the threat. */
const ON_THREAT_M = 1000;
/** This close to a unit that is not told, it stands on it. It is moved, and not to the middle of a square: that would tell. */
const ON_SECRET_M = 100;
const ASIDE_M = [300, 600];

/**
 * The routes as the files have them. A point that stands for the objective or for a threat goes where they are said to be, one that stands
 * on a hidden unit goes a little aside, and a name that is that of an enemy group becomes a number.
 * @param {import('./flights.js').Flight[]} flights
 * @param {import('./picture.js').Intel} intel
 * @param {{ x: number, y: number } | null} site  where the objective is
 * @param {{ groups: object[], objective: object | null, threats: object[], untold: object[] }} secrets  `objective` and `threats`: `x`, `y`
 *   and the `place` that is told; `untold`: units; `groups`: those whose names are not told
 * @param {import('./picture.js').Warning[]} warnings  gets one for each route that is not that of the mission
 */
export function tellRoutes(flights, intel, site, secrets, warnings) {
  const names = namesOf(secrets.groups);
  return flights.map((flight) => {
    const told = flight.route.map((point, i) => {
      if (i === 0 || point.baseId !== null) return point;
      const isTarget = Boolean(site) && distance(point, site) <= ON_TARGET_M[intel],
        name = names.some((n) => mentions(point.name, n)) ? `WP${i}` : point.name;
      return { ...point, ...(intel !== 'exact' && placeToTell(point, isTarget, secrets)), name, isTarget };
    });
    const route = told.filter((p, i) => !(p.isTarget && told[i - 1]?.isTarget && isSame(p, told[i - 1])));
    const changed = flight.route.flatMap((p, i) => (isSame(p, told[i]) && p.name === told[i].name && route.includes(told[i]) ? [] : [i]));
    if (changed.length)
      warnings.push({ code: 'ROUTE_CHANGED', params: { flight: flight.name, points: changed }, refs: [{ kind: 'group', id: flight.id }] });
    return { ...flight, route };
  });
}

const isSame = (a, b) => a.x === b.x && a.y === b.y;
const xy = ({ x, y }) => ({ x, y });

function placeToTell(point, isTarget, { objective, threats, untold }) {
  if (isTarget && objective) return xy(objective.place);
  const threat = threats.find((t) => distance(t, point) <= ON_THREAT_M);
  if (threat) return xy(threat.place);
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

/** Is the whole name in the text, as words of their own? */
function mentions(text, name) {
  const [where, what] = [text.toLowerCase(), name.toLowerCase()],
    isWord = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  for (let at = where.indexOf(what); at >= 0; at = where.indexOf(what, at + 1))
    if (!isWord(where[at - 1]) && !isWord(where[at + what.length])) return true;
  return false;
}
