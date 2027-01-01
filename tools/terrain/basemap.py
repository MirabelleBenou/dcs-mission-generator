"""Reading a vector basemap: a PMTiles file, version 3, of Mapbox vector tiles. Just what the names and the contour lines need."""
import gzip
import struct

import numpy as np

EXTENT = 4096               # of a tile, when it does not say


def varint(data, at):
    out = shift = 0
    while True:
        byte = data[at]
        at += 1
        out |= (byte & 127) << shift
        shift += 7
        if byte < 128:
            return out, at


def varints(data):
    out, at = [], 0
    while at < len(data):
        value, at = varint(data, at)
        out.append(value)
    return out


def fields(data):
    """The fields of a message of Protocol Buffers: (number, value)."""
    at = 0
    while at < len(data):
        key, at = varint(data, at)
        if key & 7 == 0:
            value, at = varint(data, at)
        else:
            size, at = varint(data, at) if key & 7 == 2 else (4 if key & 7 == 5 else 8, at)
            value, at = data[at:at + size], at + size
        yield key >> 3, value


def place_of(number):
    """Zoom, column, row of a tile from its number along the Hilbert curve."""
    zoom = 0
    while number >= 4**zoom:
        number -= 4**zoom
        zoom += 1
    x = y = 0
    side = 1
    while side < 2**zoom:
        right, down = 1 & number // 2, 1 & (number ^ number // 2)
        if not down:
            x, y = (side - 1 - y, side - 1 - x) if right else (y, x)
        x, y, number, side = x + side * right, y + side * down, number // 4, side * 2
    return zoom, x, y


class Basemap:
    """A PMTiles file whose directories and tiles are packed by gzip, or not at all."""

    def __init__(self, path):
        with open(path, 'rb') as f:
            self.data = f.read()
        if self.data[:8] != b'PMTiles\x03':
            raise SystemExit(f'{path}: not a PMTiles file of version 3')
        self.root, _, self.leaves, self.tiles = (struct.unpack_from('<QQ', self.data, 8 + 16 * i) for i in range(4))
        self.zoom = self.data[101]

    def part(self, start, size):
        data = self.data[start:start + size]
        return gzip.decompress(data) if data[:2] == b'\x1f\x8b' else data

    def finest(self, where=None):
        """The tiles of the finest zoom: (column, row, bytes)."""
        numbers = varints(self.part(*(where or self.root)))
        count = numbers[0]
        steps, runs, sizes, offsets = (numbers[1 + i * count:1 + (i + 1) * count] for i in range(4))
        number = start = 0
        for step, run, size, offset, before in zip(steps, runs, sizes, offsets, [0, *sizes]):
            number += step
            start = offset - 1 if offset else start + before
            if not run:
                yield from self.finest((self.leaves[0] + start, size))
                continue
            for there in range(number, number + run):
                zoom, column, row = place_of(there)
                if zoom == self.zoom:
                    yield column, row, self.part(self.tiles[0] + start, size)


def features(tile, wanted):
    """The features of a layer of a tile: what is said of each, and its lines, arrays (n, 2) from 0 to 1. A point is a line of one point."""
    for number, layer in fields(tile):
        if number != 3:
            continue
        parts = list(fields(layer))
        if next(v for k, v in parts if k == 1) != wanted.encode():
            continue
        extent = next((v for k, v in parts if k == 5), EXTENT)
        keys = [v.decode() for k, v in parts if k == 3]
        values = [value_of(v) for k, v in parts if k == 4]
        for number, feature in parts:
            if number == 2:
                said = dict(fields(feature))
                tags = varints(said.get(2, b''))
                yield ({keys[k]: values[v] for k, v in zip(tags[::2], tags[1::2])},
                       [np.array(line) / extent for line in drawn(varints(said.get(4, b'')))])


def value_of(data):
    """A text, or a whole number; None for what is neither."""
    for number, value in fields(data):
        if number == 1:
            return value.decode()
        if number in (4, 5):
            return value
        if number == 6:
            return value >> 1 ^ -(value & 1)
    return None


def drawn(orders):
    """The lines of a geometry, from its orders: 1 moves, 2 draws, 7 closes."""
    lines, x, y, at = [], 0, 0, 0
    while at < len(orders):
        order, count = orders[at] & 7, orders[at] >> 3
        at += 1
        for _ in range(count if order != 7 else 0):
            x += orders[at] >> 1 ^ -(orders[at] & 1)
            y += orders[at + 1] >> 1 ^ -(orders[at + 1] & 1)
            at += 2
            if order == 1:
                lines.append([])
            lines[-1].append((x, y))
    return lines
