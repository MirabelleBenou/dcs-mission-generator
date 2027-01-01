/**
 * Which stands have a roof over them: an aircraft that is parked there by us would stand in the wall of a hangar, or through its roof.
 *
 * It is a guess, from the buildings that were read on the tiles of the F10 map, where a painted apron may pass for a house; when in doubt,
 * nothing is put. Once the scenery of a map has been read in DCS, two things take the place of the guess: `covered`, true or false, on a
 * stand; or `isRead` on the buildings of the terrain, when they are those of the game: what they do not show is not there.
 */
import { discAt } from '../../core/gaps.js';

/** An airfield with a building that close to one of its stands is one whose buildings the map knows. */
const BUILT_M = 150;
/** The edge of a building, as the tiles give it. */
const EDGE_M = 1;

/**
 * Would a thing on this stand touch a building? `shape`: that of an aircraft, or else all that is around the middle of the thing.
 * @param {ReturnType<typeof import('./room.js').roomAround>} room
 */
export const isUnderRoof = (room, stand, { x, y, radiusM }, shape = discAt({ x, y }, radiusM)) => stand.covered !== false
  && room.isBuilt(shape, { x, y }, radiusM);

/**
 * The stands that no roof covers, as far as our data go. Those for planes alone may be in a hangar: the scenery of DCS has something within
 * 50 m of seven in ten of them in Germany, of two in ten of the others; of ten of the twelve of Incirlik. They are left alone where the
 * airfield has more of the others, and wherever the map knows no building beside the stands, unless the airfield has no other.
 */
export function underTheSky({ buildings }, { stands }) {
  const isGuessed = ({ covered }) => covered === undefined;
  const open = stands.filter((stand) => !stand.sheltered && !stand.covered
    && !(isGuessed(stand) && buildings.near(stand, EDGE_M).length));
  if (buildings.isRead) return open;
  const sure = open.filter((stand) => stand.helicopter || !isGuessed(stand));
  const isBlind = !stands.some((stand) => buildings.near(stand, BUILT_M).length);
  return sure.length > (isBlind ? 0 : open.length / 2) ? sure : open;
}
