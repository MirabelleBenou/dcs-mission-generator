/** The units of the mission in the view: which ones, where, how high, and what each looks like. No DOM. */
import { distance, headingTo } from '../../core/geo.js';
import { isAircraft } from '../../core/kinds.js';
import { groups } from '../../core/views.js';
import { TABLE_M, toView } from './ground.js';
import { AIR_MODELS } from './models-air.js';
import { GROUND_MODELS } from './models-ground.js';
import { Shape } from './shape.js';
import { RADIANS } from './vectors.js';

const MODELS = { ...GROUND_MODELS, ...AIR_MODELS };
const IN_THE_AIR = ['turningPoint', 'flyOver'];
const ALL_BARREL = ['gun', 'tube'];            // the box of a gun without a vehicle holds its barrel
const HEAVY_M = 28;                            // a plane as long as this has engines under its wings

/**
 * @typedef {Object} ViewUnit
 * @property {number} id
 * @property {import('../../core/views.js').GroupView} group
 * @property {import('../../core/views.js').UnitView} view
 * @property {number} x  @property {number} z
 * @property {number} y        where its wheels are, above the lowest point of the table
 * @property {number} groundY  the ground under it
 * @property {boolean} flying  it is in the air when the mission starts
 * @property {number} turn     its heading, radians
 * @property {{ key: string, kind: string, vertices: Float32Array, heightM: number, radiusM: number }} shape
 */

/**
 * The units of the mission that stand or fly over the table.
 * @param {import('../../core/state.js').State} state
 * @param {WeakMap<Object, ViewUnit[]>} [known]  those of the groups that were seen before on this table: a view of the core that is
 *   the same has the same units
 */
export function unitsOnTable(state, tables, centre, ground, known = new WeakMap()) {
  return groups(state).flatMap(group => {
    if (!known.has(group)) known.set(group, unitsOf([group], tables, centre, ground));
    return known.get(group);
  });
}

/**
 * The units of some groups, those that are over the table.
 * @param {import('../../core/views.js').GroupView[]} some @param {Object} tables
 * @param {{ x: number, y: number }} centre @param {import('./ground.js').Ground} ground
 * @returns {ViewUnit[]}
 */
export function unitsOf(some, tables, centre, ground) {
  return some.flatMap(group => group.units.flatMap(view => {
    const { x, z } = toView(centre, view);
    if (Math.max(Math.abs(x), Math.abs(z)) >= TABLE_M / 2) return [];
    const groundY = ground.heightAt(x, z), flying = startsInTheAir(group), y = flying ? heightInAir(group, groundY, ground.baseM) : groundY;
    return [{ id: view.id, group, view, x, z, y, groundY, flying, turn: headingOf(group, view, flying) * RADIANS,
      shape: shapeOf(tables, group.category, view) }];
  }));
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
