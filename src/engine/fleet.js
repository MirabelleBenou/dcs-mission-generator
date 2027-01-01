/**
 * The ship that the draw puts for the flights that are to leave from one, alone or with its group. It is looked for before anything else,
 * on the open sea, within reach of ground that the enemy may hold: the draw then finds it like any ship that the author would have put.
 */
import { distance, headingTo, normalDeg, offset, turn } from '../core/geo.js';
import { windAtSea } from '../core/deck-wind.js';
import { placesOnDeck } from '../core/deck-places.js';
import { BASE_MARGIN_M } from '../core/limits.js';
import { deckTakes, shipInfo } from '../core/hulls.js';
import { runOperation } from '../core/ops/registry.js';
import { rescueTypes } from '../core/rescue.js';
import { circleOf, covers } from '../core/threats.js';
import { deckId } from './decks.js';
import { coastOf } from './coast.js';
import { angleBetween, travel } from './geometry.js';
import { FAMILY_OF } from './kinds.js';
import { countryOfShip, isOfAnyone, isOfSide, loneShip, loneShips, shipsThatHeld } from './lone_ships.js';
import { CONTACT_M } from './line.js';
import { between } from './random.js';
import { isKnown, isOnEnemySide } from './search.js';
import { inUse, isFlotilla, templateInput, typeInYear, workOut } from './templates.js';

/** The slot of the ships of a draw, in the notes of their group. */
export const FLEET = 'fleet';
/** From the ship to the objective: helicopters decide when both sorts leave from it. */
const REACH_M = { helicopter: [20000, 80000], plane: [80000, 250000] };
/** What the search keeps of it: the objective is then drawn around, and the ship sails. */
const MARGIN_M = 5000;
/** Nothing but water that far around every ship of the group, all along its way. */
const OFF_SHORE_M = 15000;
/** A first look around a place, before the squares of the map are read one by one: `[distance, how many ways it is looked at]`. */
const LOOKS = [[OFF_SHORE_M, 24], [10000, 12], [5000, 8]];
const SEEN_FROM_M = 120000;
/** It sails to and fro along the coast, that far from where it was found; less where the sea has no room for it. */
const HALF_LEG_M = { helicopter: [10000, 6000, 3000], plane: [20000, 12000, 6000] };
/** It turns back in two corners to starboard, this far from each other: DCS was seen to turn a carrier by 90 degrees, in some 200 m. */
const BACK_M = 1000;
const PACE_KMH = { helicopter: 26, plane: 40 };
/** Off the way of the coast, when the sea is not open along it. */
const TURNS_DEG = [0, 20, -20, 40, -40, 70, -70];
/** Whoever comes home late still finds it on its way. */
const AFTER_SESSION_MIN = 45;
const FROM_AIRFIELD_M = 40000;
/** With a front line, the whole group stays on our side of it. */
const BEHIND_LINE_M = 7000;
const TRIES = 6000;
/** When no sea is near enough, planes are put on the nearest that is: looked for in rings around the objective, up to so far. */
const NEAREST = { stepM: 10000, mostM: 900000, ways: 72 };
/** So many places are given to the draw, one after the other, until one of them has an objective. */
const PLACES = 4;
const CELL_M = 20000;
const GUARD_NAME = { fr: 'Secours en mer', en: 'Plane guard' };

/**
 * What the draw can put for a side in a year: each group of the tables that has a deck, whole, and its first ship alone; and for a
 * helicopter, the other ships where one was seen to stand, alone.
 * @typedef {{ template: object, lead: string | null, why: { code: string, params: object } | null }} Fleet  `lead`: its ship with a deck in
 *   that year; `why`: it cannot serve this flight: NO_SHIP_THEN (`year`), SHIP_REFUSES (`ship`, `type`)
 * @param {{ side: string, year: number }} setting
 * @param {{ type: string, category: string } | null} flight  null: whatever flies
 * @returns {Fleet[]}
 */
export function fleetsOf({ side, year }, flight, tables) {
  const carriers = tables.flotillas.templates.filter((one) => isFlotilla(one) && one.rescue && one.family === FAMILY_OF[side]);
  const led = carriers.filter((one) => inUse(one, year)).map((one) => leadOf(one, year, tables));
  const alone = flight?.category !== 'helicopter' ? [] : loneShips({ side, year }, led, tables);
  return [...carriers, ...alone].map((template) => {
    const lead = inUse(template, year) ? leadOf(template, year, tables) : null;
    const refuses = lead && flight && !deckTakes(tables, lead, flight.category, flight.type);
    const why = lead ? refuses && { code: 'SHIP_REFUSES', params: { ship: lead, type: flight.type } }
      : { code: 'NO_SHIP_THEN', params: { year, from: template.years[0], until: template.years[1] } };
    return { template, lead, why: why || null };
  });
}

/**
 * What else its author can choose, since DCS lets him: the ships and the groups of another time or of another side, wherever this aircraft
 * was seen to stand. The draw takes none of them by itself.
 * @returns {Fleet[]}  each with the `lead` that it has in the nearest year of its own
 */
export function othersOf({ side, year }, flight, tables) {
  const offered = fleetsOf({ side, year }, flight, tables).filter(({ lead }) => lead), leads = new Set(offered.map(({ lead }) => lead));
  const any = flight ?? { type: null, category: 'helicopter' }, isNew = ({ id }) => !offered.some(({ template }) => template.id === id);
  const isTheirs = ({ family }) => Number(family !== FAMILY_OF[side]);
  const groups = tables.flotillas.templates.filter((one) => isFlotilla(one) && one.rescue && isNew(one))
    .sort((a, b) => isTheirs(a) - isTheirs(b))
    .map((template) => ({ template, lead: leadOf(template, nearestYear(template, year), tables), why: null }))
    .filter(({ lead }) => deckTakes(tables, lead, any.category, any.type));
  const ships = shipsThatHeld(any, tables).filter((one) => isNew(one) && !leads.has(one.lone));
  return [...groups, ...ships.map((template) => ({ template, lead: template.lone, why: null }))];
}

/** The year in which a group or a ship is taken: that of the mission, or the nearest one of its own. */
const nearestYear = ({ years: [from, until] }, year) => Math.max(from, Math.min(year, until ?? year));

/** What a wish names, with its ship, whatever the year and the side; null when our tables do not have it. */
function wishedFleet({ template: id }, year, tables) {
  const template = tables.flotillas.templates.find((one) => one.id === id && isFlotilla(one) && one.rescue) ?? loneShip(tables, id);
  if (!template) return null;
  const shipYear = nearestYear(template, year);
  return { template, year: shipYear, lead: leadOf(template, shipYear, tables) };
}

/** What is said of a ship that is not of that year, or that no country of the side has: it is there because its author chose it. */
function strangeness({ template, lead }, { side, year }, tables) {
  return whyOther({ template, lead }, { side, year }, tables).map(({ code, from, until }) => (code === 'years'
    ? ['SHIP_OF_OTHER_YEARS', { ship: lead, from, until, year }]
    : ['SHIP_OF_OTHER_SIDE', { ship: lead, ...(code === 'nobody' && { what: 'nobody' }) }]));
}

/**
 * Why a ship is not of the mission, and only what is true of it: not of that year (`years`), no country of the side has it (`side`), no
 * country at all has it (`nobody`). Empty when it is of the year and of the side.
 * @returns {{ code: 'years' | 'side' | 'nobody', from?: number, until?: number | null }[]}
 */
export function whyOther({ template, lead }, { side, year }, tables) {
  const [from, until] = template.lone ? template.years : shipInfo(tables, lead).years;
  return [!inUse(template, year) && { code: 'years', from, until },
    !isOfSide(tables, side, lead) && { code: isOfAnyone(tables, lead) ? 'side' : 'nobody' }].filter(Boolean);
}

/** The ship that goes first, as that year has it. */
const leadOf = ({ layouts: [{ units: [[, first]] }], eras }, year, tables) => typeInYear(first, year, eras, tables);

/**
 * The ways to begin a draw, one after the other: with a ship at one place, at another one, and at last without any. When no flight wants a
 * ship, there is one way.
 * @param {object} order  a read order; the `ship` of a flight is `{ template, alone?, rescue? }`, the id of a flotilla
 * @param {ReturnType<typeof import('./clean.js').clearLastDraw>} cleared
 * @param {{ terrain: object, tables: object }} context
 * @param {{ random: () => number, worldOf: (order: object, cleared: object) => object }} tools
 * @returns {Iterable<{ order: object, cleared: object, operations: object[], refused: object[], place?: object }>}  `order`: where each
 *   flight that has the ship is told to leave from it; `cleared`: its mission, with the ship; `operations`: what puts it there
 */
export const beginnings = (order, cleared, context, tools) => begin(order, cleared, context, tools);

function* begin(order, cleared, context, { random, worldOf }) {
  const asked = order.players.flights, wanted = asked.filter(({ ship }) => ship);
  const plain = { order: withFlights(order, asked.map(withoutShip)), cleared, operations: [], refused: [] };
  if (!wanted.length) return yield plain;
  const world = worldOf(plain.order, cleared), { terrain, tables } = context, year = Number(order.date.slice(0, 4));
  const flightOf = (one) => one.type ? { type: one.type, count: one.count, category: tables.aircraft.types[one.type]?.helicopter
    ? 'helicopter' : 'plane' } : flightThere(world.mission, one.groupId);
  const refused = [], say = ({ type, count }, code, params) => refused.push({ role: 'flight', code, params: { type, count, ...params } });
  // one ship for all of them: the first flight says which
  const [{ ship: wish }] = wanted, first = flightOf(wanted[0]);
  const chosen = first && wishedFleet(wish, year, tables);
  if (!chosen) {
    if (first) say(first, 'NO_SHIP_THEN', { year });
    return yield { ...plain, refused };
  }
  const { template, lead } = chosen, aboard = new Set(), taken = { plane: 0, helicopter: 0 };
  const kept = world.mission.decks.find((deck) => deck.type === lead && deck.isDrawn && deck.side === order.side);
  for (const one of wanted) {
    const flight = flightOf(one);
    if (!flight) continue;
    const { category, type, count } = flight;
    if (!deckTakes(tables, lead, category, type)) say(flight, 'SHIP_REFUSES', { ship: lead });
    else if (taken[category] + count > placesOnDeck(tables, lead, category).most) say(flight, 'SHIP_FULL', { ship: lead });
    else {
      taken[category] += count;
      aboard.add(one);
    }
  }
  const from = (unitId, reach) => withFlights(order, asked.map((one) => (aboard.has(one)
    ? { ...withoutShip(one), airfieldId: deckId(unitId) } : withoutShip(one))), reach && { fleet: { unitId, reachM: reach } });
  if (!aboard.size) return yield { ...plain, refused };
  // without a sea there is nothing to look for, however far
  if (terrain.isLandlocked) {
    aboard.forEach((one) => say(flightOf(one), 'NO_SEA'));
    return yield { ...plain, refused };
  }
  strangeness(chosen, { side: order.side, year }, tables).forEach(([code, params]) => refused.push({ role: 'flight', code, params }));
  if (kept) return yield { ...plain, order: from(kept.unitId), refused };
  const sort = taken.helicopter ? 'helicopter' : 'plane', reachM = REACH_M[sort];
  const chosenOne = { template, wish, year: chosen.year };
  const run = (state, { op, input }) => runOperation({ state, terrain, tables }, op, input);
  const north = fleetInput(world, chosenOne, { x: 0, y: 0, headingDeg: 0, route: [] });
  const [{ pos: middle }, ...others] = north.groups.flatMap(({ units }) => units), around = others.map(({ pos }) => (
    { x: pos.x - middle.x, y: pos.y - middle.y }));
  const berth = (place, withinM, said) => {
    const operation = { op: 'place_template', input: fleetInput(world, chosenOne, place) };
    const put = attempt(() => run(cleared.state, operation));
    if (!put) return null;
    const [unitId] = put.unitIds, { country } = operation.input;
    const guard = wish.rescue && rescueTypes(tables, country, year).length > 0 && { op: 'set_rescue', input: { on: true,
      name: GUARD_NAME[order.lang], byDraw: true } };
    const guarded = guard && attempt(() => run(put.state, { ...guard, input: { ...guard.input, unitId } }));
    return { order: from(unitId, withinM), cleared: { ...cleared, state: (guarded || put).state }, refused: said, place,
      operations: [operation, ...(guarded ? [guard] : [])] };
  };
  for (const place of seaPlaces(world, random, sort, around)) {
    const one = berth(place, reachM, refused);
    if (one) yield one;
  }
  const [least, most] = reachM;
  const saying = (code, params) => [...aboard].map((one) => {
    const { type, count } = flightOf(one);
    return { role: 'flight', code, params: { type, count, ship: lead, ...params } };
  });
  const shipNear = (goal) => {
    const place = nearestPlace(world, goal, sort, around);
    if (!place) return null;
    const put = berth(place, [least, Math.max(most, Math.round(distance(place, goal)) + MARGIN_M)], refused);
    // told from the ship that leads, which is not quite the middle of its group
    const metresTo = (point) => Math.round(distance(put.operations[0].input.groups[0].units[0].pos, point));
    const toldFrom = (objective) => [...refused,
      ...(metresTo(objective) > most ? saying('SHIP_FAR', { distanceM: metresTo(objective), mostM: most }) : [])];
    return put && { ...put, toldFrom };
  };
  const shipReaches = seaWithin(world, sort, around, reachM);
  // helicopters are no use from far out: they start from land, as the planes do when no sea at all will hold the ship
  yield { ...plain, refused: [...refused, ...saying('NO_SEA_NEAR', { leastM: least, mostM: most })],
    ...(sort === 'plane' && { shipNear, shipReaches }) };
}

/**
 * Does the sea hold a ship near enough to a point? Told from one place in each cell of a grid, looked at once: it is asked of every point
 * that an objective could be.
 */
function seaWithin(world, sort, around, [leastM, mostM]) {
  const { line, order } = world, cells = new Map(), span = Math.ceil(mostM / CELL_M);
  const steps = Array.from({ length: 2 * span + 1 }, (_, i) => i - span);
  const ring = steps.flatMap((i) => steps.map((j) => [i, j, Math.hypot(i, j) * CELL_M]))
    .filter(([, , metres]) => metres >= leastM && metres <= mostM - CELL_M).toSorted((a, b) => a[2] - b[2]);
  const holds = (i, j) => {
    const key = `${i} ${j}`;
    if (!cells.has(key)) {
      const at = { x: i * CELL_M, y: j * CELL_M };
      cells.set(key, Boolean(isOurs(line, at, order.side) && isOutOfFire(world, at) && looksOpen(world.terrain, at)
        && berthAt(world, at, { sort, around })));
    }
    return cells.get(key);
  };
  return ({ x, y }) => ring.some(([i, j]) => holds(Math.round(x / CELL_M) + i, Math.round(y / CELL_M) + j));
}

/** The place at sea that is the nearest to an objective, out of fire, with room for the way of the ship; or null. */
function nearestPlace(world, goal, sort, around) {
  const { line, order } = world;
  for (let metres = REACH_M[sort][0]; metres <= NEAREST.mostM; metres += NEAREST.stepM) {
    for (let i = 0; i < NEAREST.ways; i++) {
      const at = travel(goal, i * 360 / NEAREST.ways, metres);
      const place = isOurs(line, at, order.side) && isOutOfFire(world, at) && looksOpen(world.terrain, at)
        && berthAt(world, at, { sort, around });
      if (place) return place;
    }
  }
  return null;
}

const isOutOfFire = ({ mission }, p) => !mission.threats.some((t) => t.rangeM > 0 && covers(circleOf(t), p, BASE_MARGIN_M));

/** A place at sea with the way that a ship sails from it, or null when the sea has no room for any. */
function berthAt(world, at, { sort, around }) {
  const coast = coastOf(world.terrain).nearest(at, SEEN_FROM_M), way = sailingFrom(world, at, coast, { sort, around });
  return way && { ...at, ...way, shoreM: coast && coast.metres, sessionMin: world.order.sessionMin };
}

const withFlights = (order, flights, more) => ({ ...order, ...more, players: { ...order.players, flights } });
const withoutShip = ({ ship: _, ...flight }) => flight;
const flightThere = (mission, groupId) => {
  const group = mission.group(groupId);
  return group?.units.length ? { type: group.units[0].type, count: group.units.length, category: group.category } : null;
};

/** What the core refuses is not a place. */
function attempt(put) {
  try {
    return put();
  } catch (error) {
    if (error.code === undefined) throw error;
    return null;
  }
}

/** Does it look like the open sea around there? */
const looksOpen = (terrain, point) => terrain.ground(point) === 'water' && LOOKS.every(([metres, ways]) => (
  Array.from({ length: ways }, (_, i) => terrain.ground(travel(point, i * 360 / ways, metres)))
    .every((ground) => ground === 'water' || ground === 'outside')));

/**
 * Places at sea, out of fire, from which there is ground of the enemy within reach, or what was asked; each with the way that its ship
 * sails, along the coast, against the wind first when it can.
 * @param {{ x: number, y: number }[]} around  where the other ships of the group are, from the first one, as it heads north
 * @returns {Generator<{ x: number, y: number, headingDeg: number, route: object[], shoreM: number | null }>}
 */
function* seaPlaces(world, random, sort, around) {
  const { terrain, mission, line, players: { reach }, order } = world, [least, most] = REACH_M[sort], given = goalOf(world);
  const farM = Math.max(least + 2 * MARGIN_M, Math.min(most, reach.maxM)) - MARGIN_M;
  const isGoal = (goal, from) => terrain.ground(goal) !== 'water' && isKnown(world, goal) && isOnEnemySide(world, goal, from);
  // a fight is on the line; anything else may be around any airfield
  const isFight = Boolean(line) && order.genre === 'support';
  const near = isFight ? line.fightsFrom(terrain.airfields[0]) : terrain.airfields, withinM = isFight ? CONTACT_M[1] : FROM_AIRFIELD_M;
  let found = 0;
  for (let i = 0; i < TRIES && found < PLACES; i++) {
    const goal = given ?? travel(near[Math.floor(random() * near.length)], random() * 360, random() * withinM);
    const at = travel(goal, random() * 360, between(random, least + MARGIN_M, farM));
    if (terrain.ground(at) !== 'water' || !isOurs(line, at, order.side) || !(given || isGoal(goal, at))) continue;
    const place = isOutOfFire(world, at) && looksOpen(terrain, at) && berthAt(world, at, { sort, around });
    if (!place) continue;
    found += 1;
    yield place;
  }
}

/** The place that the order gives, or null when the draw is free. */
function goalOf({ state, mission, order: { objective: { near, groupId, targetId } } }) {
  return near ?? (groupId !== undefined ? mission.group(groupId) : state.meta.targets.find(({ id }) => id === targetId)) ?? null;
}

/** To and fro along the coast for the whole session: the longest way for which there is room, whichever way it turns. */
function sailingFrom({ terrain, state, line, order }, at, coast, { sort, around }) {
  const speedKmh = PACE_KMH[sort], wind = windAtSea(state), wayM = (order.sessionMin + AFTER_SESSION_MIN) / 60 * speedKmh * 1000;
  const along = coast ? headingTo(at, coast) + 90 : (wind?.fromDeg ?? 0), byWind = (deg) => (wind ? angleBetween(deg, wind.fromDeg) : 0);
  const isRoom = (lap, headingDeg) => lap.every((place) => isOurs(line, place, order.side) && terrain.ground(place) === 'water')
    && waysOf(lap, around, headingDeg).every((way) => coastOf(terrain).isClear(way, OFF_SHORE_M));
  for (const halfM of HALF_LEG_M[sort]) for (const off of TURNS_DEG) {
    const [first] = [along + off, along + off + 180].map(normalDeg).sort((a, b) => byWind(a) - byWind(b));
    const [ahead, back] = [halfM, -halfM].map((metres) => offset(at, first, metres));
    const lap = [ahead, offset(ahead, first, 0, BACK_M), offset(back, first, 0, BACK_M), back];
    if (!isRoom(lap, first)) continue;
    const route = [];
    for (let sailedM = 0, from = at; sailedM < wayM; from = route.at(-1).pos) {
      route.push({ pos: rounded(lap[route.length % 4]), speedKmh });
      sailedM += distance(from, route.at(-1).pos);
    }
    return { headingDeg: first, route };
  }
  return null;
}
/**
 * The ways of the ships of a group along a lap. In DCS the others turn with the first one: ten minutes after its turn, they were back in
 * their places around it, to 2 m. The way that they would take on their own bearing is kept clear all the same.
 */
function waysOf(lap, around, headingDeg) {
  const round = [...lap, lap[0]], at = (deg, { x, y }) => turn({ x, y }, { x: 0, y: 0 }, deg);
  const shifted = (places, by) => places.map(({ x, y }) => ({ x: x + by.x, y: y + by.y }));
  return [round, ...around.flatMap((place) => [shifted(round, at(headingDeg, place)),
    ...lap.map((_, i) => shifted(round.slice(i, i + 2), at(headingTo(round[i], round[i + 1]), place)))])];
}
const isOurs = (line, p, side) => !line || line.depthM(p, side) >= BEHIND_LINE_M;
const rounded = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });

/** The ship, alone or with its group, as `place_template` takes it. */
function fleetInput({ mission, tables, order: { side, lang } }, { template, wish, year }, { x, y, headingDeg, route }) {
  const usual = mission.countryOf(side);
  const country = template.lone ? countryOfShip(tables, side, template.lone, usual) : usual;
  const whole = workOut(template, { level: 'normal', year, side, country, headingDeg, x, y }, tables);
  const resolved = wish.alone ? { ...whole, units: whole.units.slice(0, 1) } : whole;
  const said = wish.alone ? shipInfo(tables, whole.units[0].type).name[lang] : template.name[lang];
  const name = freeOf(said, mission.names);
  return templateInput(resolved, { side, name, route, meta: { source: 'generated', role: 'friendly', slot: FLEET, site: name } });
}

function freeOf(name, names) {
  for (let n = 1; ; n++) {
    const one = n > 1 ? `${name} ${n}` : name;
    if (!names.includes(one)) return one;
  }
}
