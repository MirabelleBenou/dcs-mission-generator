"""The map file of the game (Mods/terrains/<theatre>/map/<theatre>.sup5): what its F10 map draws from afar, as triangles and lines.

After `layers/sup5.py` of DCS Airfield Charts (MIT), where the format was worked out. A file is a header, then layers, one for each range
of zoom; a layer is groups, each with its place in the world; a group is blocks, each with its name (Road, River, ELT…). The points are in a
pool at the end. A block of the kind « Land », that Nevada has, comes without points of its own.
"""
import struct

import numpy as np

SIGNATURE = b'landscape5::sup5File'
RECORD = 48
IN_THE_POOL = '<QIH'        # how many bytes, and where they are in the pool, on six bytes


class _Reader:
    def __init__(self, data, name):
        self.data, self.name, self.at = data, name, 0

    def numbers(self, form):
        size = struct.calcsize(form)
        if self.at + size > len(self.data):
            self.stop('the file is cut')
        out = struct.unpack_from(form, self.data, self.at)
        self.at += size
        return out

    def number(self):
        return self.numbers('<I')[0]

    def expect(self, *wanted):
        found = self.numbers(f'<{len(wanted)}I')
        if found != wanted:
            self.stop(f'{found} where {wanted} was expected')

    def text(self):
        length = self.number()
        if length > 256:
            self.stop(f'a text of {length} letters')
        return self.numbers(f'{length}s')[0]

    def place(self):
        size, low, high = self.numbers(IN_THE_POOL)
        return size, low | high << 32

    def stop(self, why):
        raise ValueError(f'{self.name}: byte {self.at}: {why}')


def read_lines(path, name):
    """The lines of the blocks of one name, by layer: {layer: [(places (n, 2) in DCS metres, altitudes, pairs of places)]}."""
    with open(path, 'rb') as f:
        data = f.read()
    r, found = _Reader(data, path), {}
    r.expect(2, RECORD)
    pool, = r.numbers('<I20x')
    if r.text() != SIGNATURE:
        r.stop('not a map file of the game')
    r.numbers('<I6f')
    layers, _ = r.numbers('<2I')
    for layer in range(layers):
        r.expect(layer)
        groups, _ = r.numbers('<2I')
        for _ in range(groups):
            matrix = r.numbers('<16f')
            r.numbers('<6f')
            blocks, _ = r.numbers('<2I')
            for _ in range(blocks):
                block = _read_block(r)
                if block[0] == name.encode() and block[1] == b'LINELIST':
                    found.setdefault(layer, []).append(_lines_of(data, pool, matrix, *block[2:]))
        for _ in range(3):
            r.place()
        r.expect(0)
    if not 0 <= pool - r.at < 8:
        r.stop(f'the points were expected at {pool}')
    return found


def _read_block(r):
    """The name of a block, what it is made of, and where its points and its indices are in the pool."""
    r.expect(2)
    _, parts = r.numbers('<2I')
    points = None
    if parts == 2:
        r.expect(1, 1)
        r.numbers('<9x')
        points = r.place()
    elif parts != 1:
        r.stop(f'a block of {parts} parts')
    r.expect(1)
    shape = r.text()
    r.numbers('<4x')
    r.expect(1)
    indices = r.place()
    r.number()
    r.expect(2)
    _, name = r.text(), r.text()
    for _ in range(r.number()):
        r.text()
        r.expect(0, 1)
        r.text()
    r.expect(0xffffffff, 0)
    return name, shape, points, indices


def _lines_of(data, pool, matrix, points, indices):
    (size, at), (long, first) = points, indices
    local = np.frombuffer(data, '<f4', size // 4, pool + at).reshape(-1, 3).astype(float)
    return local[:, [0, 2]] + [matrix[12], matrix[14]], local[:, 1], np.frombuffer(data, '<u4', long // 4, pool + first).reshape(-1, 2)
