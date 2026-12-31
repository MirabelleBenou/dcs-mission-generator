/** The units of the mission in the view: which ones, where, how high, and what each looks like. No DOM. */
import { planOfDeck } from '../../core/deck-places.js';
import { distance, headingTo, offset } from '../../core/geo.js';
import { isAircraft } from '../../core/kinds.js';
import { groups } from '../../core/views.js';
import { toDcs, toView } from './ground.js';
import { AIR_MODELS } from './models-air.js';
import { GROUND_MODELS } from './models-ground.js';
import { Shape } from './shape.js';
import { RADIANS } from './vectors.js';

const MODELS = { ...GROUND_MODELS, ...AIR_MODELS };
const IN_THE_AIR = ['turningPoint', 'flyOver'];
const ALL_BARREL = ['gun', 'tube'];            // the box of a gun without a vehicle holds its barrel
const HEAVY_M = 28;                            // a plane as long as this has engines under its wings
const DECK = { flatTop: 0.34 * 1.08, ship: 0.32 }; // of the height of the model (models-ground.js)
const APART_M = 22, ASIDE_M = 12;              // between the aircraft that are shown on a deck, and from its middle line
const PAD_AFT = 0.36;                          // of the length, behind the middle: the pad of a ship that is no flat top
const FLAT = { aft: 0.42, ahead: 0.4 };        // of its length: where aircraft are shown on a flat top, from its middle
const STERN_M = 4;                             // what is left behind the last helicopter of a pad

/**
 * @typedef {Object} ViewUnit
 * @property {number} id
 * @property {import('../../core/views.js').GroupView} group
 * @property {import('../../core/views.js').UnitView} view
 * @property {number} x  @property {number} z
 * @property {number} y        where its wheels are, above the lowest point of the first table
 * @property {number} groundY  the ground under it
 * @property {number} deckM    how far above it the deck is where it stands, 0 on the ground: a relief that is stretched leaves it as it is
 * @property {boolean} flying  it is in the air when the mission starts
 * @property {number} turn     its heading, radians
 * @property {{ key: string, kind: string, vertices: Float32Array, heightM: number, radiusM: number }} shape
 */

/**
 * The units of the mission that stand or fly over the pieces of ground that have come.
 * @param {import('../../core/state.js').State} state
 * @param {WeakMap<Object, ViewUnit[]>} [known]  those of the groups that were seen before on this ground: a view of the core that is
 *   the same has the same units
 */
export function unitsOnTable(state, tables, centre, ground, known = new WeakMap()) {
  const all = groups(state), ships = new Map(all.filter(({ category }) => category === 'ship')
    .flatMap(group => group.units.map(unit => [unit.id, unit])));
  const ranks = ranksAboard(all, ships, tables);
  return all.flatMap(group => {
    // a flight or a thing on a deck goes by its ship too: another type of ship has another deck, and other flights take other places
    const under = group.units.map(({ id, linkedTo }) => `${ships.get(linkedTo)?.type ?? ''} ${JSON.stringify(ranks.get(id)) ?? ''}`)
      .join();
    if (known.get(group)?.under !== under)
      known.set(group, Object.assign(unitsOf([group], tables, centre, ground, ships, ranks), { under }));
    return known.get(group);
  });
}

/**
 * The units of some groups, those that are over a piece of the ground.
 * @param {import('../../core/views.js').GroupView[]} some @param {Object} tables
 * @param {{ x: number, y: number }} centre @param {import('./ground.js').Ground} ground
 * @param {Map<number, Object>} [ships]  the ships of the mission by the id of their unit, for what stands on them
 * @param {Map<number, number | Array>} [ranks]  from ranksAboard
 * @returns {ViewUnit[]}
 */
export function unitsOf(some, tables, centre, ground, ships = new Map(), ranks = new Map()) {
  return some.flatMap(group => group.units.flatMap((view, rank) => {
    const { x, z } = toView(centre, view);
    if (!ground.pieceAt(x, z)) return [];
    const groundY = ground.heightAt(x, z), flying = startsInTheAir(group), ship = flying ? undefined : ships.get(view.linkedTo);
    const deckM = ship ? deckOf(tables, ship) : 0, y = flying ? heightInAir(group, groundY, ground.baseM) : groundY + deckM;
    const aboard = ranks.get(view.id), place = Array.isArray(aboard) ? aboard : null;
    const turn = headingOf(group, view, flying) * RADIANS, shape = shapeOf(tables, group.category, view);
    const spot = !ship ? { x, z } : place ? toView(centre, offset(ship, ship.headingDeg, place[0], place[1]))
      : clearOfTheBridge(tables, centre, ship, { x, z }, aboard ?? rank);
    return [{ id: view.id, group, view, ...spot, y, groundY, deckM, flying, turn, shape }];
  }));
}

/** How high the deck of a ship is above the sea, as its model draws it. */
function deckOf(tables, ship) {
  const { kind, heightM } = shapeOf(tables, 'ship', ship);
  return heightM * DECK[kind === 'flatTop' ? 'flatTop' : 'ship'];
}

/** How high the foot of a unit is drawn when the heights are stretched: no ship grows with them, and what is on its deck stays there. */
export const footOf = ({ y, deckM = 0 }, stretch) => y * stretch - deckM * (stretch - 1);

const isAmidships = (unit, ship) => distance(unit, ship) < 1;

/**
 * Which place of the deck each unit takes, of all those that DCS writes at the middle of one ship: two flights share no place. On a ship
 * whose deck has a plan, a helicopter takes the place of its number, else the next free one, in the order of the plan: `[ahead, right]`.
 * The others take a rank, or a place that no helicopter of the plan stands near. Planes are not put on their places of the plan, which
 * are closer to one another than the models can be told apart.
 */
function ranksAboard(all, ships, tables) {
  const ranks = new Map(), aboard = new Map();
  for (const group of all.filter(one => !startsInTheAir(one))) {
    for (const unit of group.units) {
      const ship = ships.get(unit.linkedTo);
      if (!ship || !isAmidships(unit, ship)) continue;
      if (!aboard.has(ship.id)) aboard.set(ship.id, []);
      aboard.get(ship.id).push({ unit, category: group.category });
    }
  }
  for (const [shipId, there] of aboard) {
    const ship = ships.get(shipId), left = [...planOfDeck(tables, ship.type)?.helicopter ?? []], numbered = new Map(), spots = [];
    const rotors = there.filter(one => one.category === 'helicopter');
    for (const { unit } of rotors.filter(one => one.unit.stand !== null)) {
      const i = left.findIndex(([, , , number]) => number !== null && String(number) === unit.stand);
      if (i >= 0) numbered.set(unit.id, left.splice(i, 1)[0]);
    }
    for (const { unit } of rotors) {
      const place = numbered.get(unit.id) ?? left.shift();
      if (!place) continue;
      spots.push([place[1], place[2]]);
      ranks.set(unit.id, spots.at(-1));
    }
    const isClear = ([ahead, right]) => spots.every(([x, y]) => Math.hypot(ahead - x, right - y) > APART_M - 2);
    const open = spots.length ? deckPlaces(tables, ship).filter(isClear) : [];
    there.filter(one => !ranks.has(one.unit.id)).forEach(({ unit }, i) => ranks.set(unit.id, open.length ? open[i % open.length] : i));
  }
  return ranks;
}

/**
 * DCS writes the aircraft of a deck at the middle of the ship: they are shown one behind the other, on the side that has no island, then
 * ahead of the first, then beside them; or on the pad, aft, where the ship has its bridge amidships. What has a place of its own stays
 * on it.
 */
function clearOfTheBridge(tables, centre, ship, at, rank) {
  if (!isAmidships(toDcs(centre, at), ship)) return at;
  const places = deckPlaces(tables, ship);
  return toView(centre, offset(ship, ship.headingDeg, ...places[rank % places.length]));
}

const deckPlaces = (tables, ship) => (
  placesOnDeck(shapeOf(tables, 'ship', ship).kind === 'flatTop', tables.ships.types[ship.type]?.sizeM[0] ?? 0));

/** The places of a deck, in the order in which they are taken: metres ahead of the middle of the ship, and to the right of it. */
function placesOnDeck(isFlat, lengthM) {
  if (!isFlat) {
    const pad = -PAD_AFT * lengthM;
    return [[pad, 0], [Math.max(pad - APART_M, STERN_M - lengthM / 2), 0]];
  }
  const aft = Array.from({ length: 1 + Math.floor(FLAT.aft * lengthM / APART_M) }, (_, i) => -i * APART_M);
  const ahead = Array.from({ length: Math.floor(FLAT.ahead * lengthM / APART_M) }, (_, i) => (i + 1) * APART_M);
  return [-ASIDE_M, ASIDE_M].flatMap(side => [...aft, ...ahead].map(along => [along, side]));
}

const startsInTheAir = ({ category, route }) => isAircraft(category) && IN_THE_AIR.includes(route[0]?.type);

const heightInAir = ({ route: [{ altM, altRef }] }, groundY, baseM) => (
  altRef === 'AGL' ? groundY + altM : Math.max(groundY, altM - baseM));

/** In the air, a flight goes to its next point, whatever the file says of its heading. */
function headingOf({ route }, { headingDeg }, flying) {
  const next = flying && route.find(point => distance(route[0], point) > 1);
  return next ? headingTo(route[0], next) : headingDeg;
}

const shapes = new Map();

/** The model of a type, drawn once. */
export function shapeOf(tables, category, { type, kind }) {
  const key = `${category} ${kind ?? ''} ${type}`;
  if (!shapes.has(key)) {
    const { shape: name, boxM, gunInBox, ...size } = sizeOf(tables, category, { type, kind }), shape = new Shape();
    MODELS[name](shape, size);
    if (boxM) shape.fit(boxM, gunInBox || ALL_BARREL.includes(name));
    shapes.set(key, Object.freeze({ key, kind: name, vertices: new Float32Array(shape.vertices), heightM: shape.heightM,
      radiusM: shape.radiusM }));
  }
  return shapes.get(key);
}

const own = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);

/**
 * What unit_sizes.json says of a type: its shape, from its own line or that of its family, and the box that DCS gives it, when there is
 * one. Aircraft have their size in their own table.
 */
export function sizeOf({ unitSizes: sizes, vehicles, aircraft, statics, ships }, category, { type, kind }) {
  const floats = category === 'ship' ? own(ships.types, type) : undefined;
  if (floats && !own(sizes.boxesM, type)) return afloat(floats);
  const line = own(sizes.types, type), flies = own(aircraft.types, type), rolls = own(vehicles.types, type);
  const stands = category === 'static' ? own(statics.types, type) : undefined;
  if (flies && !stands) return flyer(sizes, flies, line);
  const boxM = own(sizes.boxesM, type), usual = stands ? building(sizes, stands) : family(sizes, rolls?.family ?? category, kind);
  // a line with a shape of its own takes nothing from the family but its size
  const size = line ? { sizeM: usual.sizeM, ...line } : usual;
  if (!boxM) return size;
  const [ahead, behind, right, left, up] = boxM;
  return { ...size, sizeM: line?.sizeM ?? [ahead + behind, right + left, up], boxM };
}

/** A ship at the size of its hull; its height goes by what it is. */
function afloat({ family: kind, sizeM: [length, width] }) {
  const isFlat = FLAT_DECKS.includes(kind);
  return { shape: isFlat ? 'flatTop' : 'ship', sizeM: [length, width, length * (isFlat ? 0.18 : 0.22)] };
}
const FLAT_DECKS = ['aircraftCarrier'];

const family = ({ families, roles, heightsM }, name, kind) => (
  kind === 'Heliports' ? { ...roles.helipad, sizeM: [20, 20, heightsM.helipad] } : families[name] ?? families.truck);

function building({ families, roles, heightsM }, { role, sizeM }) {
  const usual = families.static, [length, width] = sizeM ?? usual.sizeM;
  return { ...usual, ...roles[role], sizeM: [length, width, heightsM[role] ?? usual.sizeM[2]] };
}

/** The length that DCS gives to a helicopter goes from one end of the rotors to the other: its body is shorter. */
function flyer({ families }, { helicopter, sizeM }, line) {
  const usual = families[helicopter ? 'helicopter' : 'plane'], size = { ...usual, ...line, sizeM: sizeM ?? usual.sizeM };
  if (helicopter) return { bodyM: size.sizeM[0] * 0.8, ...size };
  return size.sizeM[0] > HEAVY_M && !line ? { ...size, engines: 4, sweepDeg: 25 } : size;
}
