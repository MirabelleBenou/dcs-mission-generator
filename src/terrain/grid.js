/** Cells along a side of a block. */
const BLOCK = 16;
const BLOCK_BYTES = (BLOCK * BLOCK) / 2;
const MIXED = 255;

/** A grid of small values (0 to 15) over the map, stored by blocks: one byte for an even block, half a byte a cell for the others. */
export class BlockGrid {
  /** @param {{ meta: object, data: Uint8Array }} section */
  constructor({ meta, data }) {
    this.north = meta.north;
    this.west = meta.west;
    this.cellM = meta.cellM;
    this.rows = meta.rows;
    this.columns = meta.columns;
    this.data = data;
    this.blocksAcross = meta.columns / BLOCK;
    const count = (meta.rows / BLOCK) * this.blocksAcross;
    /** Where the cells of a block start in `data`; for an even block, its value as -1 - value. */
    this.place = new Int32Array(count);
    for (let i = 0, next = count; i < count; i++) {
      const even = data[i] !== MIXED;
      this.place[i] = even ? -1 - data[i] : next;
      if (!even) next += BLOCK_BYTES;
    }
  }

  /** The value at a point; -1 off the grid. @param {{ x: number, y: number }} point */
  at(point) {
    return this.cell(Math.floor((this.north - point.x) / this.cellM), Math.floor((point.y - this.west) / this.cellM));
  }

  /** The value of a cell; -1 off the grid. @param {number} row @param {number} column */
  cell(row, column) {
    if (!(row >= 0 && row < this.rows && column >= 0 && column < this.columns)) return -1;
    const place = this.place[(row >> 4) * this.blocksAcross + (column >> 4)];
    if (place < 0) return -1 - place;
    const pair = this.data[place + ((row & 15) << 3) + ((column & 15) >> 1)];
    return column & 1 ? pair >> 4 : pair & 15;
  }

  /** Does the whole block of a point hold this value? One look for 256 cells. */
  isEven(point, value) {
    const row = Math.floor((this.north - point.x) / this.cellM), column = Math.floor((point.y - this.west) / this.cellM);
    if (!(row >= 0 && row < this.rows && column >= 0 && column < this.columns)) return false;
    return this.place[(row >> 4) * this.blocksAcross + (column >> 4)] === -1 - value;
  }

  /** The side of a block, in metres, and the middles of the blocks that do not hold this value and nothing else. */
  blocksBesides(value) {
    const sideM = this.cellM * BLOCK, middles = [];
    for (let i = 0; i < this.place.length; i++) {
      if (this.place[i] === -1 - value) continue;
      const row = Math.floor(i / this.blocksAcross), column = i - row * this.blocksAcross;
      middles.push({ x: this.north - (row + 0.5) * sideM, y: this.west + (column + 0.5) * sideM });
    }
    return { sideM, middles };
  }

  /** The share of the cells centred within a radius (the point's own cell at least) that hold a value. */
  share(point, radiusM, value) {
    const { cellM } = this;
    const row = (this.north - point.x) / cellM - 0.5;
    const column = (point.y - this.west) / cellM - 0.5;
    const radius = radiusM / cellM;
    let cells = 0;
    let found = 0;
    for (let r = Math.ceil(row - radius); r <= row + radius; r++) {
      const half = Math.sqrt(radius * radius - (r - row) * (r - row));
      for (let c = Math.ceil(column - half); c <= column + half; c++) {
        cells++;
        if (this.cell(r, c) === value) found++;
      }
    }
    if (!cells) return this.at(point) === value ? 1 : 0;
    return found / cells;
  }
}
