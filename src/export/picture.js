/**
 * What the players are told. The work file, the packages, the layers and the briefing are written from a picture and never from the state:
 * what a level hides is not in the picture, so it cannot come out in a name, an id or a field that somebody forgot.
 *
 * Levels (`intel`): `known`, the objective and the known air defences, each at the middle of its square of one kilometre; `exact`,
 * everything, where it is; `none`, the objective somewhere in a circle, and nothing else.
 *
 * @typedef {'known' | 'exact' | 'none'} Intel
 * @typedef {{ x: number, y: number, mgrs: string | null }} Place
 * @typedef {{ intel?: Intel, side?: 'blue' | 'red', attackers?: 'blue' | 'red', terrain?: { towns: object[], airfields: object[] } | null
 *   }} PictureOptions  `attackers`: who goes for an objective that is only a place of the map, when no order says it; `side` if it is not
 *   given. The terrain gives names to places, and the altitude of the base, which commands its wind
 * @typedef {{ code: string, params: object, refs: { kind: string, id: number }[] }} Warning  for whoever makes the mission: never in a file
 * @typedef {{ system: import('./systems.js').System, count: number, places: Place[],
 *   course: { headingDeg: number, speedKmh: number } | null }} Threat  those that stand, together; each group under way, alone
 * @typedef {{ thing: string, counts: Record<string, number>, models: { model: string, count: number }[], place: Place, moves: boolean,
 *   later: boolean, types: string[] }} Seen
 * @typedef {{ thing: string, system: string | null, airfield: string | null, place: Place, radiusM: number, moves: boolean, ours: boolean,
 *   counts: Record<string, number>, types: string[], defences: import('./systems.js').System[],
 *   size: { headingDeg: number | null, lengthM: number | null, widthM: number | null } | null }} Objective  `radiusM`: it is within
 * @typedef {{ genre: string, stance: 'holds' | 'advances' | null, atS: number | null, isUrgent: boolean, troops: Seen | null,
 *   end: { place: Place, atS: number } | null, signal: { colour: string, menuText: string } | null,
 *   waves: { ids: number[], afterS: number }[], startUpMin: number | null }} Told  what `storyOf` found, as far as this level tells it;
 *   `troops`: those to help, where they fight
 * @typedef {{ atS: number, commonMhz: number | null, isOld: boolean, members: { id: number, name: string,
 *   models: { model: string, count: number }[], role: string, crew: 'players' | 'ai', base: { name: string | null } | null,
 *   startS: number, takeOffS: number, onStationS: number, untilS: number,
 *   atS: number | null, isOld: boolean, aim: 'objective' | 'other' | null,
 *   target: { thing: string, system: string | null, place: Place } | null,
 *   frequencyMhz: number | null, modulation: 'AM' | 'FM' }[] }} TeamTold  who does what among the flights of the side, those of the AI
 *   too; `target`: what it goes for when it is not the objective, as far as this level tells it
 * @typedef {{ id: number, name: string, models: { model: string, count: number }[], base: { name: string | null } | null, isLate: boolean,
 *   doing: import('./wing.js').Doing, atS: number | null, fromS: number | null, untilS: number | null, aim: 'objective' | 'other',
 *   target: { thing: string, system: string | null, place: Place } | null, escorted: string | null, frequencyMhz: number | null,
 *   modulation: 'AM' | 'FM' }} WingTold  a flight of the side that the AI flies; `escorted`: the name of the flight that it goes with
 * @typedef {{ theatre: string, intel: Intel, title: string, isTraining: boolean, date: string, startS: number, side: string,
 *   weather: object, onBase: object,
 *   winds: { base: { id: number, name: string } | null, flights: { id: number, name: string }[], fromDeg: number,
 *   speedKmh: number }[],
 *   objective: Objective | null, story: Told | null, team: TeamTold | null, wing: WingTold[], threats: Threat[], seen: Seen[],
 *   fighters: string[], friends: Seen[], transports: import('./carried.js').Transport[], loads: import('./carried.js').Load[],
 *   flights: import('./flights.js').Flight[], landmarks: { name: string, nameFr?: string, x: number, y: number }[],
 *   bases: { name: string, x: number, y: number }[], airfields: { name: string, x: number, y: number }[] }} Picture  `bases`: those of the
 *   side; `airfields`: those that have a runway, but for the one where the objective is; `seen`: the other groups of the enemy, for
 *   `exact` alone; `fighters`: the types that may come, for `known` alone; `weather`: the one that everybody reads, as the mission has it,
 *   its lowest wind that of the sea; `onBase`: the same with the wind of the base of the players; `winds`: that of each base they leave
 */
import { carriageOf } from '../core/carriage.js';
import { isLife } from '../core/life.js';
import { airbaseSides, briefing, clock, groupById, groups, rawGroup, tasksAt, weather } from '../core/views.js';
import { weatherOnBase, windsAtStarts } from '../core/weather-base.js';
import { distance, offset, headingTo } from '../core/geo.js';
import { loadTables } from '../core/tables.js';
import { inRanks, teamOf } from '../core/team.js';
import { commonOf } from '../core/team-radio.js';
import { heldOf, surprisesOf } from '../core/triggers/surprises.js';
import { diceOf } from './dice.js';
import { isOnGround, playerFlights, routeOf } from './flights.js';
import { loadsOf, transportsOf } from './carried.js';
import { carriersOf, withoutGuards } from './carriers.js';
import { supportsToldOf, withoutSupport } from './support.js';
import { padsOf } from './pads.js';
import { hasProjection, mgrsOf, squareOf } from './projection.js';
import { namesInTexts, tellRoutes } from './secrets.js';
import { storyOf, toldHour } from './story.js';
import { countsOf, isAircraft, modelOf, moves, thingOf } from './things.js';
import { systemsOf, systemsOfGroup } from './systems.js';
import { hourOver, wingOf } from './wing.js';

export const LEVELS = ['known', 'exact', 'none'];
const OTHER_SIDE = { blue: 'red', red: 'blue' };
const CIRCLE_M = 5000;
/** The centre of the circle is off by this much, then moved to the middle of its square: the objective is never at it, nor outside. */
const OFF_CENTRE_M = [1500, 3500];
/**
 * In close support, the circle is drawn from the troops, one square of a kilometre away from theirs. The objective is some 2 km from them,
 * no further than this from the square that is told.
 */
const FROM_TROOPS_M = 1000,
  NEAR_TROOPS_M = 3500;
/** The groups of the objective stand around the one that is designated. */
const SITE_M = 3000;
const FRIENDS_M = 20000;
/** From the middle of an airfield, what stands this close is on it. */
const ON_AIRFIELD_M = 5000;
/** The roles of what the generator places against the players. */
const ENEMY_ROLES = ['objective', 'close', 'airDefence', 'patrol', 'fighters'];
const CARRIER = { fr: 'porte-avions', en: 'Aircraft carrier' };
const FIGHTER_TASKS = ['CAP', 'Intercept', 'Fighter Sweep', 'Escort'];
/** The map of DCS also has the names of barracks, hotels and mosques: nobody finds his way by them. */
const NOT_A_TOWN = new RegExp(
  '[\\d%&]|\\b(Academy|Bank|Base|Basilica|Beach|Brigade|Building|Castle|Cathedral|Cent(er|re)|Church|Citadel|Column|Dam|Division|Factory|' +
    'Fair|Gate|Ground|Hall|Headquarters|Hospital|Hotel|Krak|Lighthouse|Mall|Mine|Ministry|Monastery|Monument|Mosque|Palace|Park|Port|' +
    'Prison|Regiment|Stadium|Station|Storage|Temple|Tower|Town|University|Watertower|and|of|the)\\b',
  'i',
);
/** The same in German and in French, and the few that no word tells. « Burg » alone is a town. */
const NOT_A_TOWN_THERE = new RegExp(
  '\\b(Anlage|Burg \\w+|\\w*halle \\w+|Hauptbahnhof|[\\w-]+haus|[\\w-]+kirche|Oper|Palais|Schloss|\\w+turm)\\b|' +
    '^(Colonius|Hammershus|Reichstag|Teufelsberg|Valentin)$',
  'i',
);

/** Among the places that the map names, some are barracks, factories or stations. @param {{ name: string }} place */
export function isTown({ name }) {
  const words = name.replaceAll('_', ' ');
  return !NOT_A_TOWN.test(words) && !NOT_A_TOWN_THERE.test(words);
}

/**
 * @param {import('../core/state.js').State} state
 * @param {PictureOptions} [options]
 * @returns {{ picture: Picture, warnings: Warning[], namesIn: (texts: { key: string, text: string }[]) => Warning[], known: Set<number> }}
 *   `namesIn` finds, in what somebody typed, the names that this level hides; `known`: the groups of the enemy that this level tells
 */
export function pictureOf(state, { intel = 'known', side: wanted, attackers, terrain = null } = {}) {
  if (!LEVELS.includes(intel)) throw new RangeError(`no level of intelligence is called ${intel}`);
  const tables = loadTables(),
    all = groups(state).filter((g) => g.units.length && !isLife(g)),
    found = wanted ?? sideOfPlayers(state, all),
    side = found ?? 'blue',
    enemy = all.filter((g) => g.side === OTHER_SIDE[side] && !g.dead);
  const padAt = padsOf(all, side),
    waits = waitingIn(state),
    context = {
      ...{ state, tables, intel, theatre: state.theatre, terrain, padAt, waits, held: heldOf(state) },
      surprises: surprisesIn(state, all),
    },
    isOurs = isObjectiveOurs(state, all, side, state.meta.generator?.order?.side ?? attackers ?? side),
    // it is told from the side that attacks, or from that of the men who are taken somewhere
    story = isOurs && state.meta.generator?.summary?.genre !== 'transport' ? null : storyOf(state, all, side),
    site = siteOf(context, all, side, { ours: isOurs, story }),
    others = enemy.filter((g) => !site?.groups.includes(g)),
    told = others.filter((g) => isTold(context, g)),
    placed = told.filter((g) => intel === 'exact' || isDefence(g));
  const { flights, warnings } = playerFlights(
    state,
    all.filter((g) => g.side === side),
    {
      tables,
      nameOfBase: (id) => nameOfBase(context, id),
      padAt,
    },
  );
  if (!found) warnings.push({ code: 'SIDE_ASSUMED', params: { side }, refs: [] });
  warnOtherFlights(enemy, warnings);
  const transports = transportsOf(context, side, (point) => atMark(context, point));
  const objective = site && objectiveOf(context, site, story),
    team = teamToldOf(context, all, side, { placed, site }),
    secrets = {
      groups: intel === 'exact' ? [] : enemy,
      objective: site && !objective.ours ? { x: site.x, y: site.y, place: objective.place } : null,
      threats: placed.map((g) => ({ x: g.x, y: g.y, place: placeOf(context, g) })),
      aims: intel === 'exact' ? [] : aimsOf(state, all, side).filter((g) => !placed.includes(g))
        .map((g) => ({ x: g.x, y: g.y, place: circleAround(context, g) })),
      untold: enemy.filter((g) => !placed.includes(g)).flatMap((g) => g.units),
    };
  if (intel === 'known') warnHidden(context, others, warnings);
  const who = {
    flights: flights.map((flight) => atItsHours(flight, team)),
    unseated: unseatedOf(context, all, team).map((flight) => atItsHours(flight, team)),
    ...{ team, startS: clock(state).startS },
  };
  const ways = tellRoutes(who, intel, site, secrets, warnings);
  const picture = {
    theatre: state.theatre,
    intel,
    title: briefing(state).title.trim(),
    isTraining: Boolean(state.meta.generator?.summary?.training),
    ...clock(state),
    side,
    weather: weather(state),
    onBase: weatherOnBase(state, terrain, side),
    winds: windsOf(context, side, flights),
    objective,
    story: story && toldOf(context, story),
    team: ways.team,
    wing: wingToldOf(context, withoutSupport(state, withoutGuards(all)), side, { placed, site }),
    carriers: carriersOf(context, all, side, (point) => placeOf({ ...context, intel: 'exact' }, point)),
    support: supportsToldOf(context, all, side, (point) => ({ ...point, ...atMark(context, point) })),
    threats: threatsOf(context, told.filter(isDefence)),
    seen: intel === 'exact' ? told.filter((g) => !isDefence(g)).map((g) => seenAs(context, g, placeOf(context, g))) : [],
    fighters: intel === 'known' ? modelsOf(told.filter(isAircraft), tables).map(({ model }) => model) : [],
    friends: friendsOf(context, all, side, objective)
      .filter(({ id }) => id !== story?.friends?.id && !isCarried(context, id))
      .map(({ seen }) => seen),
    transports,
    loads: loadsOf(context, side, (point) => atMark(context, point)),
    flights: ways.flights,
    landmarks: (terrain?.towns ?? []).filter(isTown),
    bases: basesOf(state, terrain, side),
    airfields: knownAirfields(terrain, site),
  };
  const known = [...told, ...(intel === 'none' ? [site?.main].filter(Boolean) : (site?.groups ?? []))];
  return { picture, warnings, namesIn: (texts) => namesInTexts(texts, secrets.groups), known: new Set(known.map(({ id }) => id)) };
}

/**
 * The side that the files are for, when nobody says: that of the players, that of the order given to the generator, that of the friends it
 * placed, or the one that the enemy it placed or the objective does not belong to. Null when nothing tells.
 */
function sideOfPlayers(state, all) {
  const seats = (side) => all.filter((g) => g.side === side).reduce((sum, g) => sum + g.players, 0),
    [blue, red] = [seats('blue'), seats('red')];
  if (blue || red) return red > blue ? 'red' : 'blue';
  const { objective, generator } = state.meta,
    withRole = (roles) => all.find((g) => roles.includes(g.meta?.role))?.side,
    theirs = withRole(ENEMY_ROLES) ?? (objective?.group && groupById(state, objective.group)?.side);
  return generator?.order?.side ?? withRole(['friendly']) ?? OTHER_SIDE[theirs] ?? null;
}

/** The groups that the flights of a team go for, beside the objective. */
function aimsOf(state, all, side) {
  const team = teamOf(state, all),
    ids = team?.side === side ? team.members.map(({ targetId }) => targetId) : [];
  return all.filter((g) => ids.includes(g.id) && g.id !== state.meta.objective?.group);
}

/** The flights that the draw set to work together, for their own side alone. A target that is not told is left out, not its flight. */
function teamToldOf(context, all, side, { placed, site }) {
  const { state, tables } = context,
    team = teamOf(state, all);
  if (team?.side !== side) return null;
  const targetOf = (id) => {
    const group = placed.find((g) => g.id === id);
    return group ? { thing: thingOf(group, tables), system: labelOf(group), place: placeOf(context, group) } : null;
  };
  const isObjective = (id) => id === null || Boolean(site?.groups.some((g) => g.id === id));
  const members = inRanks(team.members).map(({ group, targetId, served, ...member }) => {
    const { id, name, units, frequencyMhz } = group;
    return {
      ...{ id, name, frequencyMhz, modulation: rawGroup(state, id).modulation === 1 ? 'FM' : 'AM' },
      models: modelsOf([{ units }], tables),
      base: baseOf(context, group),
      ...member,
      served: served && { id: served.id, name: served.name },
      aim: targetId === null && member.atS === null ? null : isObjective(targetId) ? 'objective' : 'other',
      target: targetOf(targetId),
    };
  });
  const common = commonOf(state, tables, team);
  return { atS: team.atS, commonMhz: common && !common.without.length ? common.mhz : null, isOld: team.isOld, members };
}

/**
 * A flight whose route leaves out its engines is told at the hours of its team, at each of its points: whatever is written from the picture
 * reads the same ones.
 */
function atItsHours(flight, team) {
  const { lateS, isOld } = team?.members.find(({ id }) => id === flight.id) ?? {};
  if (!lateS || isOld) return flight;
  return { ...flight, route: flight.route.map((point) => ({ ...point, etaS: point.etaS + lateS })) };
}

/** The ways of those of a team that no player flies: they are in no file, but their hours are, and go by them. */
const unseatedOf = (context, all, team) =>
  (team?.members ?? [])
    .filter(({ crew }) => crew === 'ai')
    .map(({ id, name }) => ({ id, name, route: routeOf(all.find((g) => g.id === id), (base) => nameOfBase(context, base)) }));

/**
 * The flights of the side that the AI flies, the first ones to be busy first. Those that come later are a surprise for our side too. What
 * this level does not tell of a target is « another target ».
 */
function wingToldOf(context, all, side, { placed, site }) {
  const { state, intel, tables } = context,
    ours = all.filter((g) => g.side === side && (intel === 'exact' || isOpen(context, g)));
  const isObjective = ({ groupId, airfieldId, place }) =>
    Boolean(site) &&
    !site.ours &&
    (site.groups.some((g) => g.id === groupId) ||
      (airfieldId !== undefined && airfieldId === site.target?.airfieldId) ||
      (groupId === undefined && place !== null && distance(place, site) < SITE_M));
  const told = ({ group, doing, goal, ...hours }) => {
    const { id, name, route, units, frequencyMhz, lateActivation } = group,
      overS = doing === 'hunt' && site && !site.ours ? hourOver(route, site) : null,
      target = goal && placed.find((g) => g.id === goal.groupId);
    return {
      ...{ id, name, frequencyMhz, modulation: rawGroup(state, id).modulation === 1 ? 'FM' : 'AM', isLate: lateActivation },
      ...{ models: modelsOf([{ units }], tables), base: baseOf(context, group), ...hours },
      ...(overS === null ? { doing } : { doing: 'attack', atS: overS }),
      aim: overS !== null || (goal && isObjective(goal)) ? 'objective' : 'other',
      target: target ? { thing: thingOf(target, tables), system: labelOf(target), place: placeOf(context, target) } : null,
      escorted: ours.find((g) => g.id === goal?.groupId)?.name ?? null,
    };
  };
  const firstS = ({ atS, fromS }) => atS ?? fromS ?? Infinity;
  return wingOf(state, ours)
    .map(told)
    .sort((a, b) => Math.sign(firstS(a) - firstS(b)) || a.id - b.id);
}

const labelOf = ({ units }) => systemsOf(units.map((u) => u.type))[0]?.label ?? null;

/** The wind on each base that the flights of a side leave, told once; where they leave no base, by the flights that have the same. */
function windsOf({ state, terrain }, side, flights) {
  const found = new Map();
  for (const { groupId, airbaseId, fromDeg, speedKmh } of windsAtStarts(state, terrain, side)) {
    const flight = flights.find(({ id }) => id === groupId),
      place = airbaseId ?? `${Math.round(fromDeg)} ${Math.round(speedKmh)}`;
    if (!flight) continue;
    if (!found.has(place)) found.set(place, { base: flight.base, flights: [], fromDeg, speedKmh });
    found.get(place).flights.push({ id: flight.id, name: flight.name });
  }
  return [...found.values()];
}

/** Where a flight starts: a base, that may have no name, or a pad that has one. Null in the air and in the open. */
function baseOf(context, group) {
  const [first] = group.route,
    pad = isOnGround(group) ? context.padAt(group, first) : null;
  if (pad) return { name: pad };
  return (first?.airbaseId ?? null) === null ? null : { name: nameOfBase(context, first.airbaseId) };
}

/** Null for a base that neither our tables nor the terrain know: its number would tell nobody anything. */
function nameOfBase({ tables, terrain, theatre }, id) {
  return tables.theatres.theatres[theatre]?.airports[id] ?? terrain?.airfields.find((a) => a.id === id)?.name ?? null;
}


/** Both sides read which region it is: an airfield that is struck, or that the objective stands on, would name the objective. */
function knownAirfields(terrain, site) {
  const isStruck = (airfield) => site && (airfield.id === site.target?.airfieldId || distance(airfield, site) < ON_AIRFIELD_M);
  return (terrain?.airfields ?? []).filter((a) => a.runways.length && !isStruck(a)).map(({ name, x, y }) => ({ name, x, y }));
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

/** To the hundred metres, at every level: what the crews have on their map in DCS, or hear on the radio. */
const atMark = ({ theatre }, point) => named(theatre, point, 3);

/** Our own troops are told where they are, for nobody is to fire at them; without intelligence, to the kilometre. */
const placeOfOurs = (context, point) => (context.intel === 'none' ? placeOf(context, point) : named(context.theatre, point, 3));

/** Where those that the players help fight: at the end of their way. */
const placeOfTroops = (context, { friends }) => placeOfOurs(context, friends.route.at(-1) ?? friends);

/**
 * The centre of the circle of the objective. Close to troops that are told, a circle drawn from the objective would give it back: it is so
 * far from the ones, and so far from the other. This one is drawn from what is told of the troops, and adds nothing to it.
 */
function circleOf(context, site, story) {
  const troops = story?.friends ? placeOfTroops(context, story) : null;
  if (!troops || distance(troops, site) > NEAR_TROOPS_M) return circleAround(context, site);
  const dice = diceOf(`${troops.x.toFixed(2)} ${troops.y.toFixed(2)}`);
  return placeOf(context, offset(troops, dice() * 360, FROM_TROOPS_M));
}

// ---------------------------------------------------------------- the objective

/** Is the objective one that this side holds? A group says it; a place of the map belongs to who does not attack it. */
function isObjectiveOurs(state, all, side, attackers) {
  const { group: groupId, target } = state.meta.objective ?? {},
    group = all.find((g) => g.id === groupId);
  return group ? group.side === side : target !== undefined && attackers !== side;
}

/**
 * The objective as the state has it: its place, the groups that make it, and the target of the map when it is one. A column is where the
 * players meet it, and what rolls with it is part of it. `ours`: of `side`.
 */
function siteOf(context, all, side, { ours, story }) {
  const { state, intel } = context,
    { group: groupId, target: targetId } = state.meta.objective ?? {},
    group = all.find((g) => g.id === groupId),
    target = state.meta.targets.find((t) => t.id === targetId),
    at = group ?? target;
  if (!at) return null;
  const rolls = (g) => story?.genre === 'interdiction' && Boolean(g.meta?.site) && g.meta.site === group.meta?.site,
    isPart = (g) => g.meta?.role === 'objective' || rolls(g);
  const around = all.filter(
    (g) => g !== group && isPart(g) && g.side !== side && distance(g, at) < SITE_M && (intel === 'exact' || isOpen(context, g)),
  );
  const { x, y } = story?.place ?? at;
  return { x, y, main: group ?? null, target: group ? null : target, groups: [...(group ? [group] : []), ...around], ours };
}

function objectiveOf(context, { x, y, main, target, groups: parts, ours }, story) {
  const { intel, tables } = context,
    types = typesOf(parts),
    systems = systemsOf(types);
  const hidden = intel === 'none' ? circleOf(context, { x, y }, story) : placeOf(context, { x, y }),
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
  return { ...told, counts: countsOf(parts, tables), types, defences: ours ? [] : systems, size };
}

/** The hour and the end of a column are not said without intelligence; those of our own troops always are. */
function toldOf(context, story) {
  const { genre, friends, stance, atS, isUrgent, end, signal, stops, waves, startUpMin, byS, lateS } = story;
  const { state, intel, tables } = context,
    hour = (seconds) => toldHour({ genre }, seconds, { startS: clock(state).startS, intel }),
    isTold = genre !== 'interdiction' || intel !== 'none';
  return {
    genre,
    stance,
    atS: atS === null || !isTold ? null : hour(atS),
    // without intelligence, nobody says that the enemy has tanks
    ...(story.waits && { waits: { ...story.waits, tanks: intel === 'none' && story.waits.tanks !== 'ours' ? null : story.waits.tanks } }),
    ...(story.atOnce && { atOnce: true }),
    isUrgent,
    troops: friends && { ...seenAs({ tables }, friends, placeOfTroops(context, story)), moves: stance === 'advances' },
    end: end && isTold ? { place: placeOf(context, end), atS: hour(end.atS) } : null,
    signal: signal && { colour: signal.colour, menuText: signal.menuText },
    stops,
    waves,
    startUpMin,
    ...(byS !== undefined && { byS: byS === null ? null : hour(byS), lateS: lateS === null || intel === 'none' ? null : hour(lateS) }),
    ...(story.nobody && { nobody: true }),
  };
}

const typesOf = (parts) => [...new Set(parts.flatMap((g) => g.units.map((u) => u.type)))];

// ---------------------------------------------------------------- the enemy

/** Known: what stands there from the start, shoots at aircraft or sees them, and is not a surprise that somebody prepared. */
function isTold(context, group) {
  const { intel } = context;
  if (group.players) return false;
  if (intel !== 'known') return intel === 'exact';
  if (!isOpen(context, group) || group.meta?.role === 'patrol') return false;
  // what a trigger halts, to let it go later, is not told with a route; else what moves is told if it waits, or if it is met far from there
  if (moves(group) && (context.held.has(group.id) || (!context.waits(group) && !isToldUnderWay(group)))) return false;
  return isAircraft(group) ? isFighter(group) : isDefence(group);
}

/** What no level tells but `exact`: what is hidden on the F10 map, and the surprises. */
const isOpen = ({ surprises }, { id, hidden }) => !hidden && !surprises.has(id);

/**
 * The groups that come later, and those that a trigger brings in or wakes. What was placed with one of these last ones stands beside it and
 * would tell where it is, so it is a surprise too; but not what was placed with the objective, where the players are sent.
 */
function surprisesIn(state, all) {
  const called = surprisesOf(state),
    placedAs = ({ meta }) => meta?.site ?? meta?.set ?? null,
    objective = all.find((g) => g.id === state.meta.objective?.group);
  const together = new Set(all.filter((g) => called.has(g.id)).map(placedAs));
  for (const known of [null, objective && placedAs(objective)]) together.delete(known);
  return new Set(all.filter((g) => g.lateActivation || called.has(g.id) || together.has(placedAs(g))).map((g) => g.id));
}

/** What is under way is told when it can be met far from where it starts: armed ships, and missile batteries on the road. */
const isToldUnderWay = (group) => group.category === 'ship' || systemsOfGroup(group).some(({ kind }) => kind === 'site');

/** Does the group stand where it starts, whatever its route? Halted by a trigger, told to hold for ever, or leaving later. */
function waitingIn(state) {
  const held = heldOf(state),
    isForEver = ({ task, enabled, until }) => task === 'hold' && enabled && !Object.keys(until ?? {}).length;
  return ({ id, route }) => held.has(id) || route[0]?.etaS > 0 || tasksAt(state, id, 0).some(isForEver);
}
const isDefence = (group) => group.category !== 'static' && systemsOfGroup(group).length > 0;
const isFighter = ({ meta, task }) => meta?.role === 'fighters' || FIGHTER_TASKS.includes(task);

/** One entry per system for those that stand, with each place; one for each group under way, with its own place and course. */
function threatsOf(context, told) {
  const threats = new Map();
  for (const group of told) {
    const place = placeOf(context, group),
      course = moves(group) && !context.waits(group) ? courseOf(group) : null;
    for (const found of systemsOfGroup(group)) {
      const system = asTold(context, found),
        key = course ? `${system.id} ${group.id}` : system.id;
      const threat = threats.get(key) ?? { system, count: 0, places: [], course };
      threat.count += 1;
      if (!threat.places.some((p) => p.x === place.x && p.y === place.y)) threat.places.push({ x: place.x, y: place.y, mgrs: place.mgrs });
      threats.set(key, threat);
    }
  }
  return [...threats.values()].sort((a, b) => b.system.fireM - a.system.fireM || b.system.detectM - a.system.detectM);
}

/** Short of everything, a carrier is told as one: which hull it is, nobody knows. */
function asTold({ intel, tables }, system) {
  const isCarrier = system.kind === 'ship' && tables.ships.types[system.id.slice('ship-'.length)]?.family === 'aircraftCarrier';
  return intel === 'known' && isCarrier ? { ...system, names: CARRIER } : system;
}

/** A shorter leg is a manoeuvre to get out, not yet a course. */
const COURSE_LEG_M = 500;

/** The course and the speed of what is under way, on its first leg that is long enough to say them. */
function courseOf({ route }) {
  const i = route.findIndex((point, k) => k > 0 && distance(route[k - 1], point) >= COURSE_LEG_M),
    [from, to] = i > 0 ? [route[i - 1], route[i]] : [route[0], route.at(-1)];
  return { headingDeg: headingTo(from, to), speedKmh: to.speedKmh };
}

/** The aircraft of some flights, by their usual names. */
function modelsOf(flights, tables) {
  const models = flights.flatMap((g) => g.units.map((u) => modelOf(tables, u.type)));
  return [...new Set(models)].map((model) => ({ model, count: models.filter((m) => m === model).length }));
}

function seenAs({ tables, waits }, group, place) {
  return {
    thing: thingOf(group, tables),
    counts: countsOf([group], tables),
    models: isAircraft(group) ? modelsOf([group], tables) : [],
    place,
    moves: moves(group) && !waits?.(group),
    later: group.lateActivation,
    types: typesOf([group]),
  };
}

/** The hidden flag of DCS is often forgotten on a site that everybody knows: say that it is left out. */
function warnHidden(context, others, warnings) {
  const hidden = others.filter((g) => g.hidden && isTold(context, { ...g, hidden: false }));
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
/** Men whom somebody takes away are told with what takes them. */
const isCarried = ({ state, tables }, id) => carriageOf(state, tables, id) !== undefined;

function friendsOf(context, all, side, objective) {
  if (!objective) return [];
  return all
    .filter((g) => g.side === side && g.category === 'vehicle' && !g.lateActivation && distance(g, objective.place) < FRIENDS_M)
    .sort((a, b) => distance(a, objective.place) - distance(b, objective.place))
    .map((g) => ({ id: g.id, seen: seenAs(context, g, placeOfOurs(context, g)) }));
}
