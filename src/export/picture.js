/**
 * What the players are told. The work file, the packages, the layers and the briefing are written from a picture and never from the state:
 * what a level hides is not in the picture, so it cannot come out in a name, an id or a field that somebody forgot.
 *
 * Levels (`intel`): `known`, the objective and the known air defences, each at the middle of its square of one kilometre; `exact`,
 * everything, where it is; `none`, the objective somewhere in a circle, and nothing else.
 *
 * @typedef {'known' | 'exact' | 'none'} Intel
 * @typedef {{ x: number, y: number, mgrs: string | null }} Place
 * @typedef {{ intel?: Intel, side?: 'blue' | 'red', terrain?: { towns: object[], airfields: object[] } | null }} PictureOptions  the
 *   terrain only gives names to places
 * @typedef {{ code: string, params: object, refs: { kind: string, id: number }[] }} Warning  for whoever makes the mission: never in a file
 * @typedef {{ system: import('./systems.js').System, count: number, places: Place[] }} Threat
 * @typedef {{ thing: string, counts: Record<string, number>, models: { model: string, count: number }[], place: Place, moves: boolean,
 *   later: boolean, types: string[] }} Seen
 * @typedef {{ thing: string, system: string | null, airfield: string | null, place: Place, radiusM: number, moves: boolean, ours: boolean,
 *   counts: Record<string, number>, types: string[], defences: import('./systems.js').System[],
 *   size: { headingDeg: number | null, lengthM: number | null, widthM: number | null } | null }} Objective  `radiusM`: it is within
 * @typedef {{ theatre: string, intel: Intel, title: string, date: string, startS: number, side: string, weather: object,
 *   objective: Objective | null, threats: Threat[], seen: Seen[], fighters: string[], friends: Seen[],
 *   flights: import('./flights.js').Flight[], landmarks: { name: string, nameFr?: string, x: number, y: number }[],
 *   bases: { name: string, x: number, y: number }[] }} Picture  `seen`: the other groups of the enemy, for `exact` alone;
 *   `fighters`: the types that may come, for `known` alone
 */
import { airbaseSides, briefing, clock, groupById, groups, weather } from '../core/views.js';
import { distance, offset } from '../core/geo.js';
import { loadTables } from '../core/tables.js';
import { diceOf } from './dice.js';
import { playerFlights } from './flights.js';
import { hasProjection, mgrsOf, squareOf } from './projection.js';
import { countsOf, isAircraft, modelOf, moves, thingOf } from './things.js';
import { systemsOf } from './systems.js';

export const LEVELS = ['known', 'exact', 'none'];
const OTHER_SIDE = { blue: 'red', red: 'blue' };
const CIRCLE_M = 5000;
/** The centre of the circle is off by this much, then moved to the middle of its square: the objective is never at it, nor outside. */
const OFF_CENTRE_M = [1500, 3500];
/** The groups of the objective stand around the one that is designated. */
const SITE_M = 3000;
const FRIENDS_M = 20000;
const FIGHTER_TASKS = ['CAP', 'Intercept', 'Fighter Sweep', 'Escort'];
/** A waypoint this close to the objective stands for it, so it goes where the objective is said to be. */
const ON_TARGET_M = { known: 1000, exact: 1000, none: 2500 };
/** A waypoint this close to an enemy that is hidden, or told to the kilometre, is told to the kilometre as well. */
const REVEALS_M = 1000;

/**
 * @param {import('../core/state.js').State} state
 * @param {PictureOptions} [options]
 * @returns {{ picture: Picture, warnings: Warning[], namesIn: (texts: { key: string, text: string }[]) => Warning[] }}  `namesIn` finds,
 *   in what somebody typed, the names that this level hides
 */
export function pictureOf(state, { intel = 'known', side: wanted, terrain = null } = {}) {
  if (!LEVELS.includes(intel)) throw new RangeError(`no level of intelligence is called ${intel}`);
  const tables = loadTables(),
    all = groups(state).filter((g) => g.units.length),
    side = wanted ?? sideOfPlayers(state, all),
    enemy = all.filter((g) => g.side === OTHER_SIDE[side] && !g.dead);
  const context = { state, tables, intel, theatre: state.theatre, terrain },
    site = siteOf(context, all, side),
    others = enemy.filter((g) => !site?.groups.includes(g)),
    told = others.filter((g) => isTold(intel, g));
  const { flights, warnings } = playerFlights(state, all.filter((g) => g.side === side), {
    tables,
    nameOfBase: (id) => nameOfBase(context, id),
  });
  warnOtherFlights(enemy, warnings);
  const objective = site && objectiveOf(context, site),
    routes = tellRoutes(context, { flights, site, objective, enemy, warnings });
  if (intel === 'known') warnHidden(others, warnings);
  const picture = {
    theatre: state.theatre,
    intel,
    title: briefing(state).title.trim(),
    ...clock(state),
    side,
    weather: weather(state),
    objective,
    threats: threatsOf(context, told.filter(isDefence)),
    seen: intel === 'exact' ? told.filter((g) => !isDefence(g)).map((g) => seenAs(context, g, placeOf(context, g))) : [],
    fighters: intel === 'known' ? modelsOf(told.filter(isAircraft), tables).map(({ model }) => model) : [],
    friends: friendsOf(context, all, side, objective),
    flights: routes,
    landmarks: terrain?.towns ?? [],
    bases: basesOf(state, terrain, side),
  };
  return { picture, warnings, namesIn: (texts) => (intel === 'exact' ? [] : namesInTexts(texts, enemy)) };
}

/** The side that the files are for: that of the players, or the one that the objective does not belong to. */
function sideOfPlayers(state, all) {
  const seats = (side) => all.filter((g) => g.side === side).reduce((sum, g) => sum + g.players, 0),
    [blue, red] = [seats('blue'), seats('red')];
  if (blue || red) return red > blue ? 'red' : 'blue';
  const { group } = state.meta.objective ?? {};
  return OTHER_SIDE[group && groupById(state, group)?.side] ?? state.meta.generator?.order?.side ?? 'blue';
}

function nameOfBase({ tables, terrain, theatre }, id) {
  return tables.theatres.theatres[theatre]?.airports[id] ?? terrain?.airfields.find((a) => a.id === id)?.name ?? String(id);
}

function basesOf(state, terrain, side) {
  const sides = airbaseSides(state);
  return (terrain?.airfields ?? []).filter((a) => sides[a.id] === side).map(({ name, x, y }) => ({ name, x, y }));
}

// ---------------------------------------------------------------- places

const named = (theatre, { x, y }, digits) => ({ x, y, mgrs: hasProjection(theatre) ? mgrsOf(theatre, { x, y }, digits) : null });

/** Where a thing is said to be, at this level. */
function placeOf({ intel, theatre }, point) {
  if (intel === 'exact') return named(theatre, point, 5);
  if (hasProjection(theatre)) return squareOf(theatre, point);
  const middle = (metres) => Math.floor(metres / 1000) * 1000 + 500;
  return { x: middle(point.x), y: middle(point.y), mgrs: null };
}

/**
 * The centre of the circle that holds the objective. It depends on where the objective is, to the metre, and on nothing that a file tells:
 * the four files give the same circle, and the circle does not give the objective back.
 */
function circleAround(context, point) {
  const dice = diceOf(`${point.x.toFixed(2)} ${point.y.toFixed(2)}`),
    [least, most] = OFF_CENTRE_M;
  return placeOf(context, offset(point, dice() * 360, least + dice() * (most - least)));
}

// ---------------------------------------------------------------- the objective

/** The objective as the state has it: its place, the groups that make it, and the target of the map when it is one. */
function siteOf({ state, intel }, all, side) {
  const { group: groupId, target: targetId } = state.meta.objective ?? {},
    group = all.find((g) => g.id === groupId),
    target = state.meta.targets.find((t) => t.id === targetId),
    at = group ?? target;
  if (!at) return null;
  const around = all.filter(
    (g) => g !== group && g.meta?.role === 'objective' && g.side !== side && distance(g, at) < SITE_M && (intel === 'exact' || isOpen(g)),
  );
  return { x: at.x, y: at.y, main: group ?? null, target: group ? null : target, groups: [...(group ? [group] : []), ...around], side };
}

function objectiveOf(context, { x, y, main, target, groups: parts, side }) {
  const { intel, tables } = context,
    ours = main?.side === side,
    types = typesOf(parts),
    systems = systemsOf(types);
  const hidden = intel === 'none' ? circleAround(context, { x, y }) : placeOf(context, { x, y }),
    place = ours ? named(context.theatre, { x, y }, 5) : hidden;
  // the name of an airfield is a position
  const airfield = target?.airfieldId && intel !== 'none' ? nameOfBase(context, target.airfieldId) : null,
    onMap = target?.kind === 'runway' && !airfield ? 'strip' : target?.kind,
    thing = main ? thingOf(main, tables) : onMap;
  const told = {
    thing,
    system: thing === 'samSite' ? systemsOf(typesOf([main]))[0].label : null,
    airfield,
    place: { x: place.x, y: place.y, mgrs: place.mgrs },
    radiusM: ours || intel === 'exact' ? 0 : intel === 'none' ? CIRCLE_M : 1000,
    moves: Boolean(main && moves(main)),
    ours,
  };
  if (intel === 'none') return { ...told, counts: {}, types: [], defences: [], size: null };
  const size = target && { headingDeg: target.headingDeg ?? null, lengthM: target.lengthM ?? null, widthM: target.widthM ?? null };
  return { ...told, counts: countsOf(parts, tables), types, defences: systems, size };
}

const typesOf = (parts) => [...new Set(parts.flatMap((g) => g.units.map((u) => u.type)))];

// ---------------------------------------------------------------- the enemy

/** Known: what stands there from the start, shoots at aircraft or sees them, and is not a surprise that somebody prepared. */
function isTold(intel, group) {
  if (group.players) return false;
  if (intel !== 'known') return intel === 'exact';
  if (!isOpen(group) || moves(group) || group.meta?.role === 'patrol') return false;
  return isAircraft(group) ? isFighter(group) : isDefence(group);
}

const isOpen = ({ lateActivation, hidden }) => !lateActivation && !hidden;
const isDefence = ({ category, units }) => category !== 'static' && systemsOf(units.map((u) => u.type)).length > 0;
const isFighter = ({ meta, task }) => meta?.role === 'fighters' || FIGHTER_TASKS.includes(task);

/** One entry per system, with each place where it stands. */
function threatsOf(context, told) {
  const threats = new Map();
  for (const group of told) {
    const place = placeOf(context, group);
    for (const system of systemsOf(group.units.map((u) => u.type))) {
      const threat = threats.get(system.id) ?? { system, count: 0, places: [] };
      threat.count += 1;
      if (!threat.places.some((p) => p.x === place.x && p.y === place.y)) threat.places.push({ x: place.x, y: place.y, mgrs: place.mgrs });
      threats.set(system.id, threat);
    }
  }
  return [...threats.values()].sort((a, b) => b.system.fireM - a.system.fireM || b.system.detectM - a.system.detectM);
}

/** The aircraft of some flights, by their usual names. */
function modelsOf(flights, tables) {
  const models = flights.flatMap((g) => g.units.map((u) => modelOf(tables, u.type)));
  return [...new Set(models)].map((model) => ({ model, count: models.filter((m) => m === model).length }));
}

function seenAs({ tables }, group, place) {
  return {
    thing: thingOf(group, tables),
    counts: countsOf([group], tables),
    models: isAircraft(group) ? modelsOf([group], tables) : [],
    place,
    moves: moves(group),
    later: group.lateActivation,
    types: typesOf([group]),
  };
}

/** The hidden flag of DCS is often forgotten on a site that everybody knows: say that it is left out. */
function warnHidden(others, warnings) {
  const hidden = others.filter((g) => g.hidden && isTold('known', { ...g, hidden: false }));
  if (!hidden.length) return;
  warnings.push({ code: 'HIDDEN_NOT_TOLD', params: { count: hidden.length }, refs: refsOf(hidden) });
}

const refsOf = (list) => list.map(({ id }) => ({ kind: 'group', id }));

/** The files are for one side: players of the other one are neither told nor served. */
function warnOtherFlights(enemy, warnings) {
  const others = enemy.filter((g) => g.players);
  if (others.length) warnings.push({ code: 'OTHER_SIDE_FLIGHTS', params: { count: others.length }, refs: refsOf(others) });
}

/** The friendly ground groups around the objective, the nearest first. They are told as they are: what matters is not to fire at them. */
function friendsOf(context, all, side, objective) {
  if (!objective) return [];
  return all
    .filter((g) => g.side === side && g.category === 'vehicle' && !g.lateActivation && distance(g, objective.place) < FRIENDS_M)
    .sort((a, b) => distance(a, objective.place) - distance(b, objective.place))
    .map((g) => seenAs(context, g, named(context.theatre, g, 3)));
}

// ---------------------------------------------------------------- the routes

/** The routes, without what they would give away: where the objective and the hidden groups are, and how these are called. */
function tellRoutes(context, { flights, site, objective, enemy, warnings }) {
  const { intel } = context,
    blurs = intel !== 'exact',
    secrets = blurs ? { names: namesOf(enemy), places: enemy.flatMap((g) => g.units) } : { names: [], places: [] };
  return flights.map((flight) => {
    const changed = [],
      route = [];
    flight.route.forEach((point, i) => {
      const told = { ...point };
      if (i > 0 && point.baseId === null && site && distance(point, site) <= ON_TARGET_M[intel]) {
        told.isTarget = true;
        if (blurs && !objective.ours) Object.assign(told, { x: objective.place.x, y: objective.place.y });
      } else if (i > 0 && point.baseId === null && secrets.places.some((unit) => distance(point, unit) <= REVEALS_M)) {
        const { x, y } = placeOf(context, point);
        Object.assign(told, { x, y });
      }
      if (secrets.names.some((name) => mentions(point.name, name))) told.name = `WP${i}`;
      const before = route.at(-1);
      if (told.isTarget && before?.isTarget && told.x === before.x && told.y === before.y) changed.push(i);
      else route.push(told);
      if (told.x !== point.x || told.y !== point.y || told.name !== point.name) changed.push(i);
    });
    if (changed.length)
      warnings.push({
        code: 'ROUTE_BLURRED',
        params: { flight: flight.name, points: [...new Set(changed)] },
        refs: refsOf([flight]),
      });
    return { ...flight, route };
  });
}

const namesOf = (enemy) => enemy.flatMap((g) => [g.name, ...g.units.map((u) => u.name)]).filter((name) => name.trim());

/** The title and the corrections are left as they were typed: whoever wrote them is told, and decides. */
function namesInTexts(texts, enemy) {
  const names = namesOf(enemy);
  return texts.flatMap(({ key, text }) => {
    const name = names.find((n) => mentions(text, n));
    return name === undefined ? [] : [{ code: 'NAME_IN_TEXT', params: { key, name }, refs: [] }];
  });
}

/** Is the whole name in the text, as words of their own? */
function mentions(text, name) {
  const at = text.toLowerCase().indexOf(name.trim().toLowerCase());
  if (at < 0) return false;
  const isWord = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  return !isWord(text[at - 1]) && !isWord(text[at + name.trim().length]);
}
