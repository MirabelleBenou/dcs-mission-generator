/** Columns of whole numbers, written as zigzag varints: seven bits a byte, low bits first. */
export class ColumnReader {
  /** @param {Uint8Array} data */
  constructor(data) {
    this.data = data;
    this.at = 0;
  }

  /** The next `count` numbers, as they are written. @param {number} count @returns {Int32Array} */
  values(count) {
    const { data } = this;
    const out = new Int32Array(count);
    let at = this.at;
    for (let i = 0; i < count; i++) {
      let byte = data[at++];
      let value = byte & 127;
      for (let shift = 7; byte > 127; shift += 7) {
        byte = data[at++];
        value |= (byte & 127) << shift;
      }
      out[i] = (value >>> 1) ^ -(value & 1);
    }
    this.at = at;
    return out;
  }

  /** The next `count` numbers, each written as its difference with the one before. @param {number} count @returns {Int32Array} */
  running(count) {
    const out = this.values(count);
    for (let i = 1; i < count; i++) out[i] += out[i - 1];
    return out;
  }
}
