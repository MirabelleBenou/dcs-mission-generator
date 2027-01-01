"""The two compact forms of a terrain file: grids cut in blocks, and columns of variable-length integers."""
import numpy as np

from theatres import BLOCK, CELL_M

MIXED = 255


def pack_grid(cells, grid):
    """A grid of values 0 to 15, by blocks.

    First one byte a block, row by row: its value when all its cells share one, else 255. Then the cells of each mixed
    block, two a byte, the western one in the low bits.
    """
    rows, columns = cells.shape
    blocks = cells.reshape(rows // BLOCK, BLOCK, columns // BLOCK, BLOCK).transpose(0, 2, 1, 3).reshape(-1, BLOCK * BLOCK)
    uniform = (blocks == blocks[:, :1]).all(1)
    index = np.where(uniform, blocks[:, 0], MIXED).astype(np.uint8)
    mixed = blocks[~uniform]
    pairs = (mixed[:, 0::2] | mixed[:, 1::2] << 4).astype(np.uint8)
    meta = {'north': grid.north, 'west': grid.west, 'cellM': CELL_M * grid.rows // rows, 'rows': rows, 'columns': columns}
    return index.tobytes() + pairs.tobytes(), meta


def unpack_grid(data, meta):
    """The grid that pack_grid wrote."""
    rows, columns = meta['rows'], meta['columns']
    across, down = columns // BLOCK, rows // BLOCK
    raw = np.frombuffer(data, np.uint8)
    index, pairs = raw[:across * down], raw[across * down:]
    blocks = np.repeat(index[:, None], BLOCK * BLOCK, 1)
    blocks[index == MIXED] = np.stack([pairs & 15, pairs >> 4], 1).reshape(-1, BLOCK * BLOCK)
    return blocks.reshape(down, across, BLOCK, BLOCK).transpose(0, 2, 1, 3).reshape(rows, columns)


def varints(values):
    """Signed integers as zigzag varints: seven bits a byte, low bits first."""
    v = np.asarray(values, np.int64).ravel()
    v = ((v << 1) ^ (v >> 63)).astype(np.uint64)
    width = np.ones(len(v), np.int64)
    for k in range(1, 9):
        width += v >= np.uint64(1 << 7 * k)
    start = np.cumsum(width) - width
    out = np.zeros(int(width.sum()), np.uint8)
    for k in range(int(width.max(initial=0))):
        here = width > k
        more = (width[here] > k + 1).astype(np.uint8) << 7
        out[start[here] + k] = (v[here] >> np.uint64(7 * k) & np.uint64(127)).astype(np.uint8) | more
    return out.tobytes()


def unvarints(data):
    """The integers that varints wrote."""
    raw = np.frombuffer(data, np.uint8)
    last = np.flatnonzero(raw < 128)
    first = np.concatenate([[0], last[:-1] + 1])
    place = np.arange(len(raw)) - np.repeat(first, last - first + 1)
    values = np.add.reduceat((raw & 127).astype(np.uint64) << (7 * place).astype(np.uint64), first)
    return (values >> np.uint64(1)).astype(np.int64) ^ -(values & np.uint64(1)).astype(np.int64)


def deltas(values):
    """Each value less the one before; the first is kept."""
    return np.diff(np.asarray(values, np.int64), prepend=0)
