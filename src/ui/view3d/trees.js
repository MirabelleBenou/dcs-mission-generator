/** The woods of the view: where they are is read on the map, how high and how close the trees stand is supposed. No DOM. */

const CLOSEST_M = 13;                          // from one tree to the next
const MOST_TREES = 7000, MOST_ON_PIECE = 1400;

/**
 * @typedef {{ x: number, z: number, radiusM: number, heightM: number, tint: number }} Tree  `tint`, 0 to 1, tells one tree from the next
 */

/**
 * Trees at uneven distances, always the same for the same woods.
 * @param {(x: number, z: number) => boolean} isWood
 * @param {number} sideM
 * @param {number} [apart]  from one tree to the next @param {number} [seed]
 * @returns {Tree[]}
 */
export function plantTrees(isWood, sideM, apart = apartIn(woodArea(isWood, sideM)), seed = 7) {
  const draw = numbers(seed), trees = [];
  for (let south = 0; south < sideM; south += apart) {
    for (let east = 0; east < sideM; east += apart) {
      const x = east + draw() * 0.7 * apart - sideM / 2, z = south + draw() * 0.7 * apart - sideM / 2;
      const size = 0.75 + 0.5 * draw(), tint = draw();
      if (Math.max(Math.abs(x), Math.abs(z)) >= sideM / 2 || !isWood(x, z)) continue;
      trees.push({ x, z, radiusM: apart * 0.6 * size, heightM: (5.5 + apart * 0.2) * size, tint });
    }
  }
  return trees;
}

/** How far the trees stand from one another when so much ground is wooded: a device draws only so many of them. */
export const apartIn = (areaM2, most = MOST_TREES) => Math.max(CLOSEST_M, Math.sqrt(areaM2 / most));

/** The trees of a piece of the ground, as far apart as on the first table unless it is all one wood. */
export function plantPiece({ isWood, woodM2, x, z, key }, sideM, apart) {
  return plantTrees(isWood, sideM, Math.max(apart, apartIn(woodM2, MOST_ON_PIECE)), 7 + key % 9973)
    .map(tree => ({ ...tree, x: tree.x + x, z: tree.z + z }));
}

export function woodArea(isWood, sideM) {
  const every = 20;
  let cells = 0;
  for (let z = every / 2; z < sideM; z += every) {
    for (let x = every / 2; x < sideM; x += every) cells += isWood(x - sideM / 2, z - sideM / 2) ? 1 : 0;
  }
  return cells * every * every;
}

/** The trees that leave room for the units: a vehicle in a wood stands in a clearing. */
export function clearTrees(trees, units) {
  if (!units.length) return trees;
  return trees.filter(tree => !units.some(unit => !unit.flying
    && Math.hypot(unit.x - tree.x, unit.z - tree.z) < tree.radiusM + unit.shape.radiusM * 1.2));
}

/** Is there a tree on the way? A line passes above it, or beside its crown. */
export function hitTree(trees, ground, from, direction, maxM) {
  const flat = direction[0] ** 2 + direction[2] ** 2;
  return trees.some(({ x, z, radiusM, heightM }) => {
    const metres = ((x - from[0]) * direction[0] + (z - from[2]) * direction[2]) / flat;
    if (!(metres > 0 && metres < maxM)) return false;
    const aside = Math.hypot(from[0] + direction[0] * metres - x, from[2] + direction[2] * metres - z);
    return aside < radiusM * 0.7 && from[1] + direction[1] * metres < ground.heightAt(x, z) + heightM * 0.85;
  });
}

/** Numbers from 0 to 1, always the same ones. */
function numbers(seed) {
  let last = seed;
  return () => {
    last = last * 16807 % 2147483647;
    return last / 2147483647;
  };
}
