import { byPieces } from './steps.js';

/** Columns of whole numbers, written as zigzag varints: seven bits a byte, low bits first. Each is read in steps (steps.js). */
export class ColumnReader {
  /** @param {Uint8Array} data */
  constructor(data) {
    this.data = data;
    this.at = 0;
  }

  /** The next `count` numbers, as they are written. @param {number} count @returns {Generator<void, Int32Array>} */
  *values(count) {
    const out = new Int32Array(count);
    yield* byPieces(count, (from, to) => this.#read(out, from, to));
    return out;
  }

  #read(out, from, to) {
    const { data } = this;
    let at = this.at;
    for (let i = from; i < to; i++) {
      let byte = data[at++];
      let value = byte & 127;
      for (let shift = 7; byte > 127; shift += 7) {
        byte = data[at++];
        value |= (byte & 127) << shift;
      }
      out[i] = (value >>> 1) ^ -(value & 1);
    }
    this.at = at;
  }

  /** The next `count` numbers, each written as its difference with the one before. @returns {Generator<void, Int32Array>} */
  *running(count) {
    const out = yield* this.values(count);
    for (let i = 1; i < count; i++) out[i] += out[i - 1];
    return out;
  }
}
