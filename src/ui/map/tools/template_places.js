/**
 * How a ready-made group goes somewhere: the inputs of `place_template` to try at a place, the best first. For the tool of the map, and for
 * the assistant. No DOM, so that it runs in Node too.
 */
import { openLeg } from '../../../core/deck-wind.js';
import { normalDeg } from '../../../core/geo.js';
import { columnOf, unitsOnPath } from '../../../engine/column.js';
import { templateInput, workOut } from '../../../engine/templates.js';
import { roadSpots } from '../room.js';

const SAILS_M = 80000;                                     // two hours or so for a carrier, when the sea is open
const TURNS_DEG = [0, ...[15, 30, 45, 60, 90, 120, 150].flatMap(deg => [deg, -deg]), 180];
const ANYWHERE = { isClear: () => true };                 // what stands there already is looked at in room.js

/**
 * A group of the ground. A column takes a road when there is one, one vehicle behind the other.
 * @param {{ terrain: object | null, tables: object }} store
 * @param {object} template
 * @param {{ wanted: object, name: string, ahead: number }} how  `wanted`: what `workOut` takes; `ahead`: where it looks, in degrees
 * @returns {{ inputsAt: (spot: import('../room.js').Spot) => Iterable<object>, spotsFirst: Function }}
 */
export function groundPlaces({ terrain, tables }, template, { wanted, name, ahead }) {
  const resolvedAt = ({ x, y }, headingDeg) => workOut(template, { ...wanted, x, y, headingDeg }, tables);
  const inputOf = resolved => templateInput(resolved, { side: wanted.side, name }), column = resolvedAt({ x: 0, y: 0 }, 0);
  return {
    *inputsAt(spot) {
      if (spot.path) yield* onRoad(terrain, column, spot).map(inputOf);
      else for (const by of TURNS_DEG) yield inputOf(resolvedAt(spot, normalDeg(ahead + by)));
    },
    spotsFirst: (land, point) => (column.moving ? roadSpots(land, point, columnOf(column).lengthM, ahead) : []),
  };
}

/** The column with its vehicles one behind the other on the road; none when there is water there. */
function onRoad(terrain, column, { path, headM }) {
  const units = unitsOnPath({ terrain, ground: ANYWHERE }, column, path, headM);
  return units ? [{ ...column, units }] : [];
}

/** Ships leave at once, as far ahead as the water lets them: DCS leaves those that have no route where they are. */
export function seaPlaces({ terrain, tables }, template, { wanted, name, ahead }) {
  const { side } = wanted;
  return {
    *inputsAt({ x, y }) {
      const towards = headingDeg => workOut(template, { ...wanted, x, y, headingDeg }, tables);
      for (const by of TURNS_DEG) {
        const headingDeg = normalDeg(ahead + by), end = openLeg(terrain, { x, y }, headingDeg, SAILS_M);
        if (!end) continue;
        const resolved = towards(headingDeg);
        yield templateInput(resolved, { side, name, route: [{ pos: end, speedKmh: resolved.speedKmh }] });
      }
      // nowhere to go: it is for the operation to say why
      yield templateInput(towards(ahead), { side, name });
    },
  };
}
