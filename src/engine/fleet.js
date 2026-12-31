/**
 * The ship that the draw puts for the flights that are to leave from one, alone or with its group. It is looked for before anything else,
 * on the open sea, within reach of ground that the enemy may hold: the draw then finds it like any ship that the author would have put.
 */
import { normalDeg, offset } from '../core/geo.js';
import { windAtSea } from '../core/deck-wind.js';
import { placesOnDeck } from '../core/deck-places.js';
import { BASE_MARGIN_M } from '../core/limits.js';
import { landOnLeg } from '../core/ground.js';
import { deckTakes, shipInfo } from '../core/hulls.js';
import { runOperation } from '../core/ops/registry.js';
import { rescueTypes } from '../core/rescue.js';
import { circleOf, covers } from '../core/threats.js';
import { deckId } from './decks.js';
import { angleBetween, travel } from './geometry.js';
import { FAMILY_OF } from './kinds.js';
import { countryOfShip, loneShips } from './lone_ships.js';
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
/** Nothing but water that far around it, wherever it sails: `[distance, how many ways it is looked at]`. */
const OFF_SHORE = [[15000, 24], [10000, 12], [5000, 8]];
const SEEN_FROM_M = 120000;
const COAST_STEP_M = 4000;
/** It sails to and fro along the coast, that far from where it was found. */
const HALF_LEG_M = { helicopter: 10000, plane: 20000 };
const PACE_KMH = { helicopter: 26, plane: 40 };
/** Off the way of the coast, when the sea is not open along it. */
const TURNS_DEG = [0, 20, -20, 40, -40, 70, -70];
/** Whoever comes home late still finds it on its way. */
const AFTER_SESSION_MIN = 45;
const FROM_AIRFIELD_M = 40000;
/** With a front line, the whole group stays on our side of it. */
const BEHIND_LINE_M = 7000;
const TRIES = 6000;
/** So many places are given to the draw, one after the other, until one of them has an objective. */
const PLACES = 4;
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
  // those that a helicopter may ask for hold all the others
  const any = { category: 'helicopter', type: null };
  const chosen = first && fleetsOf({ side: order.side, year }, any, tables).find(({ template }) => template.id === wish.template);
  if (!chosen || !chosen.lead) {
    if (first) say(first, 'NO_SHIP_THEN', chosen?.why.params ?? { year });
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
  if (kept) return yield { ...plain, order: from(kept.unitId), refused };
  const sort = taken.helicopter ? 'helicopter' : 'plane', reachM = REACH_M[sort];
  const run = (state, { op, input }) => runOperation({ state, terrain, tables }, op, input);
  for (const place of seaPlaces(world, random, sort)) {
    const operation = { op: 'place_template', input: fleetInput(world, { template, wish, year }, place) };
    const put = attempt(() => run(cleared.state, operation));
    if (!put) continue;
    const [unitId] = put.unitIds, { country } = operation.input;
    const guard = wish.rescue && rescueTypes(tables, country, year).length > 0 && { op: 'set_rescue', input: { on: true,
      name: GUARD_NAME[order.lang], byDraw: true } };
    const guarded = guard && attempt(() => run(put.state, { ...guard, input: { ...guard.input, unitId } }));
    yield { order: from(unitId, reachM), cleared: { ...cleared, state: (guarded || put).state }, refused, place,
      operations: [operation, ...(guarded ? [guard] : [])] };
  }
  const [least, most] = reachM;
  aboard.forEach((one) => say(flightOf(one), 'NO_SEA_NEAR', { ship: lead, leastM: least, mostM: most }));
  yield { ...plain, refused };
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

/** Is it all water around there? */
export const isOpenSea = (terrain, point) => terrain.ground(point) === 'water' && OFF_SHORE.every(([metres, ways]) => (
  Array.from({ length: ways }, (_, i) => terrain.ground(travel(point, i * 360 / ways, metres)))
    .every((ground) => ground === 'water' || ground === 'outside')));

/** The nearest land that is seen from there, by the way to it and how far it is; null when there is none. */
function coastFrom(terrain, point) {
  for (let metres = OFF_SHORE[0][0]; metres <= SEEN_FROM_M; metres += COAST_STEP_M) {
    for (let deg = 0; deg < 360; deg += 15) {
      const ground = terrain.ground(travel(point, deg, metres));
      if (ground !== 'water' && ground !== 'outside') return { headingDeg: deg, metres };
    }
  }
  return null;
}

/**
 * Places at sea, out of fire, from which there is ground of the enemy within reach, or what was asked; each with the way that its ship
 * sails, along the coast, against the wind first when it can.
 * @returns {Generator<{ x: number, y: number, headingDeg: number, route: object[], shoreM: number | null }>}
 */
function* seaPlaces(world, random, sort) {
  const { terrain, mission, line, players: { reach }, order } = world, [least, most] = REACH_M[sort], given = goalOf(world);
  const farM = Math.max(least + 2 * MARGIN_M, Math.min(most, reach.maxM)) - MARGIN_M;
  const isSafe = (p) => !mission.threats.some((t) => t.rangeM > 0 && covers(circleOf(t), p, BASE_MARGIN_M));
  const isGoal = (goal, from) => terrain.ground(goal) !== 'water' && isKnown(world, goal) && isOnEnemySide(world, goal, from);
  // a fight is on the line; anything else may be around any airfield
  const isFight = Boolean(line) && order.genre === 'support';
  const around = isFight ? line.fightsFrom(terrain.airfields[0]) : terrain.airfields, withinM = isFight ? CONTACT_M[1] : FROM_AIRFIELD_M;
  let found = 0;
  for (let i = 0; i < TRIES && found < PLACES; i++) {
    const goal = given ?? travel(around[Math.floor(random() * around.length)], random() * 360, random() * withinM);
    const at = travel(goal, random() * 360, between(random, least + MARGIN_M, farM));
    if (terrain.ground(at) !== 'water' || !isOurs(line, at, order.side) || !(given || isGoal(goal, at))) continue;
    if (!isSafe(at) || !isOpenSea(terrain, at)) continue;
    const coast = coastFrom(terrain, at), way = sailingFrom(world, at, coast, sort);
    if (!way) continue;
    found += 1;
    yield { ...at, ...way, shoreM: coast && coast.metres, sessionMin: order.sessionMin };
  }
}

/** The place that the order gives, or null when the draw is free. */
function goalOf({ state, mission, order: { objective: { near, groupId, targetId } } }) {
  return near ?? (groupId !== undefined ? mission.group(groupId) : state.meta.targets.find(({ id }) => id === targetId)) ?? null;
}

/** To and fro along the coast for the whole session. */
function sailingFrom({ terrain, state, line, order }, at, coast, sort) {
  const halfM = HALF_LEG_M[sort], speedKmh = PACE_KMH[sort], wind = windAtSea(state);
  const along = coast ? coast.headingDeg + 90 : (wind?.fromDeg ?? 0), byWind = (deg) => (wind ? angleBetween(deg, wind.fromDeg) : 0);
  const isClear = (end) => isOurs(line, end, order.side) && isOpenSea(terrain, end) && !landOnLeg(terrain, at, end);
  for (const turn of TURNS_DEG) {
    const [first, other] = [along + turn, along + turn + 180].map(normalDeg).sort((a, b) => byWind(a) - byWind(b));
    const [ahead, back] = [offset(at, first, halfM), offset(at, other, halfM)];
    if (!isClear(ahead) || !isClear(back)) continue;
    const wayM = (order.sessionMin + AFTER_SESSION_MIN) / 60 * speedKmh * 1000;
    const legs = 1 + Math.ceil(Math.max(0, wayM - halfM) / (2 * halfM));
    const route = Array.from({ length: legs }, (_, i) => ({ pos: rounded(i % 2 ? back : ahead), speedKmh }));
    return { headingDeg: first, route };
  }
  return null;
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
