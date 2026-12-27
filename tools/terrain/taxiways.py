"""The taxiways of the airfields, from the .rn5 files of the game (Mods/terrains/<theatre>/AirfieldsTaxiways).

After `capture/rn5.py` of DCS Airfield Charts (MIT), where the format was worked out; only the middle lines are read here. A file is a
header, two tables of names (widths, kinds of nodes), then the stretches: identifiers, the width by its place in the table, the points
of the middle line, and a curve that is skipped.
"""
import os
import re
import struct

import numpy as np

SIGNATURE = b't5::rn5file'


class _Reader:
    def __init__(self, data, name):
        self.data, self.name, self.at = data, name, 0

    def numbers(self, count, kind='I'):
        size = struct.calcsize(kind) * count
        if self.at + size > len(self.data):
            raise ValueError(f'{self.name}: the file stops at byte {len(self.data)}, more was expected')
        out = struct.unpack_from(f'<{count}{kind}', self.data, self.at)
        self.at += size
        return out

    def number(self):
        return self.numbers(1)[0]

    def text(self):
        return b''.join(self.numbers(self.number(), 'c'))


def read_file(data, name):
    """The taxiways of one airfield: [(middle line, width in metres)]; the runways are left out."""
    r = _Reader(data, name)
    r.numbers(32, 'B')
    if r.text() != SIGNATURE:
        raise ValueError(f'{name}: not a .rn5 file')
    r.number()
    widths = [r.text().decode('latin-1') for _ in range(r.number())]
    for _ in range(r.number()):
        r.text()
    out = []
    for _ in range(r.number()):
        kind = widths[r.numbers(8)[2]]
        points = np.array(r.numbers(3 * r.number(), 'd')).reshape(-1, 3)[:, [0, 2]]
        r.numbers(64 * r.number(), 'B')
        r.number()
        r.numbers(20 * r.number() + 12, 'B')
        if kind.startswith('taxiway') and len(points) > 1:
            out.append((points, _metres(kind)))
    return out


def _metres(kind):
    """The width in a name: taxiway_15m, taxiway_12_5m."""
    return float(re.search(r'_([\d_]+)m', kind)[1].replace('_', '.'))


def read_taxiways(directory):
    """The taxiways of every airfield of a theatre."""
    out = []
    for name in sorted(n for n in os.listdir(directory) if n.endswith('.rn5')):
        with open(os.path.join(directory, name), 'rb') as f:
            out += read_file(f.read(), name)
    return out
