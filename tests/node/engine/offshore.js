/**
 * How near to land the ships of a group come, measured without the generator: every square of 100 m around their way is read on the map.
 * Every square of land is coast; the specks, the smallest patches that stand alone, are told apart as well.
 */
const WET = ['water', 'outside'], CELL_M = 100, MARGIN_M = 3000, SPECK_CELLS = 6, ALONE_CELLS = 30;

/** Where the group goes, one way for each ship: the others keep their bearing from the first one, or turn with it on each leg. */
export function waysOfGroup({ units: [first, ...others], route }) {
  const headings = route.slice(1).map((p, i) => Math.atan2(p.y - route[i].y, p.x - route[i].x));
  return [route, ...others.flatMap((unit) => {
    const [dx, dy] = [unit.x - first.x, unit.y - first.y];
    const turned = headings.map((heading, i) => {
      const [cos, sin] = [Math.cos(heading - headings[0]), Math.sin(heading - headings[0])];
      return route.slice(i, i + 2).map(({ x, y }) => ({ x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos }));
    });
    return [route.map(({ x, y }) => ({ x: x + dx, y: y + dy })), ...turned];
  })];
}

function toLeg({ x, y }, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y], long = dx * dx + dy * dy;
  const share = long ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / long)) : 0;
  return Math.hypot(x - a.x - dx * share, y - a.y - dy * share);
}

/** The squares of land of a box: `[row, column]` each, and whether each is of a speck. */
function landIn(terrain, [minX, maxX], [minY, maxY]) {
  const rows = Math.ceil((maxX - minX) / CELL_M), columns = Math.ceil((maxY - minY) / CELL_M), land = new Uint8Array(rows * columns);
  const at = (r, c) => ({ x: minX + (r + 0.5) * CELL_M, y: minY + (c + 0.5) * CELL_M });
  const isLand = (p) => !WET.includes(terrain.ground(p)), { groundCellM: fineM } = terrain;
  // every cell of a finer ground is read, but where the sea is open
  const inside = Array.from({ length: CELL_M / fineM }, (_, n) => (n + 0.5) * fineM - CELL_M / 2);
  const holdsLand = (p) => !terrain.isAllWater(p) && inside.some((dx) => inside.some((dy) => isLand({ x: p.x + dx, y: p.y + dy })));
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    if (fineM < CELL_M ? holdsLand(at(r, c)) : isLand(at(r, c))) land[r * columns + c] = 1;
  }
  // 1: land, 2: of a small patch at the level of the sea, 3: of a larger one
  const patches = [];
  land.forEach((value, k) => {
    if (value !== 1) return;
    const patch = [k];
    land[k] = 3;
    for (let n = 0; n < patch.length; n++) {
      const [r, c] = [Math.floor(patch[n] / columns), patch[n] % columns];
      for (let i = Math.max(0, r - 1); i <= Math.min(rows - 1, r + 1); i++) {
        for (let j = Math.max(0, c - 1); j <= Math.min(columns - 1, c + 1); j++) {
          if (land[i * columns + j] !== 1) continue;
          land[i * columns + j] = 3;
          patch.push(i * columns + j);
        }
      }
    }
    if (patch.length > SPECK_CELLS || patch.some((n) => terrain.altitudeM(at(Math.floor(n / columns), n % columns)) > 0)) return;
    patch.forEach((n) => { land[n] = 2; });
    patches.push(patch);
  });
  const isAlone = ([k]) => {
    const [r, c] = [Math.floor(k / columns), k % columns];
    for (let i = Math.max(0, r - ALONE_CELLS); i <= Math.min(rows - 1, r + ALONE_CELLS); i++) {
      for (let j = Math.max(0, c - ALONE_CELLS); j <= Math.min(columns - 1, c + ALONE_CELLS); j++) {
        if (land[i * columns + j] === 3) return false;
      }
    }
    return true;
  };
  const specks = new Set(patches.filter(isAlone).flat());
  const found = [];
  land.forEach((value, k) => value && found.push({ ...at(Math.floor(k / columns), k % columns), isSpeck: specks.has(k) }));
  return found;
}

/**
 * @param {object} group  as `groups()` gives it, or one ship: `{ units: [place], route: [place] }`
 * @returns {{ coastM: number, speckM: number }}  the nearest coast, and the nearest speck, on the whole way of every ship; `mostM` when
 *   there is nothing within that
 */
export function offshoreOf(terrain, group, mostM = 20000) {
  const ways = waysOfGroup(group), all = ways.flat(), found = { coastM: mostM, speckM: mostM };
  const box = (key) => [Math.min(...all.map((p) => p[key])) - mostM - MARGIN_M, Math.max(...all.map((p) => p[key])) + mostM + MARGIN_M];
  for (const { x, y, isSpeck } of landIn(terrain, box('x'), box('y'))) {
    const keys = isSpeck ? ['speckM', 'coastM'] : ['coastM'];
    for (const way of ways) for (let i = Math.min(1, way.length - 1); i < way.length; i++) {
      const metres = toLeg({ x, y }, way[Math.max(0, i - 1)], way[i]);
      for (const key of keys) found[key] = Math.min(found[key], metres);
    }
  }
  return found;
}
