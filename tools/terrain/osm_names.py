"""The names of the places, from OpenStreetMap, for a map of DCS whose own names nobody can read.

They come from the layer `places` of a Protomaps basemap (PMTiles, version 3). A place is kept when it has a name in Latin letters and when
DCS draws houses there: a village of the world that is not in the game has no name to give. Of two places that bear the same name, close to
each other, one is kept.

    python3 osm_names.py --theatre PersianGulf --basemap <region.pmtiles> --cover cover.npz --edition persiangulf-20261231 --out <directory>

It writes noms.csv (nom, lat, lon) and MANIFESTE.json, as an edition of the map layers has them. The names are ©
OpenStreetMap contributors, under the Open Database License 1.0, and so is the section `towns` made from them.
"""
import argparse
import csv
import gzip
import json
import math
import os
import re
import struct

import numpy as np

from ground import FINE, TOWN, read_cover
from projection import to_metres
from theatres import CELL_M, GRIDS

SOURCE = 'Names of the places: © OpenStreetMap contributors (ODbL 1.0)'
KINDS = ('city', 'town', 'village', 'suburb', 'hamlet')     # from the most telling to the least
LATIN = re.compile(r"[A-Z][A-Za-zÀ-ɏ'’\- ]*[a-zÀ-ɏ]")
NEAR_M = 500                # between the place and the houses of the game
SAME_M = 3000
APART_M = 400               # two names on one spot say nothing more than one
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


def places(tile):
    """The places of a tile: what is said of each, and where it is, from 0 to 1."""
    for number, layer in fields(tile):
        if number != 3:
            continue
        parts = list(fields(layer))
        if next(v for k, v in parts if k == 1) != b'places':
            continue
        extent = next((v for k, v in parts if k == 5), EXTENT)
        keys = [v.decode() for k, v in parts if k == 3]
        values = [next((v.decode() for k, v in fields(value) if k == 1), None) for number, value in parts if number == 4]
        for number, feature in parts:
            if number == 2:
                said = dict(fields(feature))
                tags, shape = varints(said.get(2, b'')), varints(said.get(4, b''))
                x, y = ((v >> 1 ^ -(v & 1)) / extent for v in shape[1:3])
                yield {keys[k]: values[v] for k, v in zip(tags[::2], tags[1::2])}, x, y


def names_of(path):
    """Every place with a name in Latin letters: rank of its kind, name, latitude, longitude."""
    basemap = Basemap(path)
    side = 2**basemap.zoom
    for column, row, tile in basemap.finest():
        for said, x, y in places(tile):
            kind = said.get('kind_detail') or said.get('kind')
            names = [(said.get(key) or '').strip() for key in ('name:en', 'name', 'name2')]
            name = next((n for n in names if LATIN.fullmatch(n)), None)
            if name and kind in KINDS and 0 <= x < 1 and 0 <= y < 1:
                lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (row + y) / side))))
                yield KINDS.index(kind), name, lat, (column + x) / side * 360 - 180


def drawn_houses(cover, theatre):
    """Tells whether the tiles have a village within NEAR_M of a point."""
    (cells, north, west), _ = read_cover(cover)
    size = CELL_M // FINE
    reach = NEAR_M // size

    def there(x, y):
        row, column = int((north - x) // size), int((y - west) // size)
        if not GRIDS[theatre].contains(x, y) or row < 0 or column < 0:
            return False
        return bool((cells[max(0, row - reach):row + reach + 1, max(0, column - reach):column + reach + 1] == TOWN).any())
    return there


def kept(found, theatre, there):
    """The places that are in the game, the most telling first, none on another nor twice under one name in the same parts."""
    out = []
    for rank, name, lat, lon in sorted(found):
        x, y = to_metres(theatre, lat, lon).tolist()
        near = [other for other, u, v, *_ in out if abs(x - u) < SAME_M and abs(y - v) < SAME_M and
                math.hypot(x - u, y - v) < (SAME_M if other == name else APART_M)]
        if not near and there(x, y):
            out.append((name, x, y, lat, lon))
    return sorted((name, round(lat, 6), round(lon, 6)) for name, _, _, lat, lon in out)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', required=True, choices=GRIDS)
    p.add_argument('--basemap', required=True, help='a Protomaps basemap that holds the theatre')
    p.add_argument('--cover', required=True, help='what covers the ground, from extract_cover.py')
    p.add_argument('--edition', required=True, help='the name of these names, for the header of the terrain')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    found = list(names_of(a.basemap))
    names = kept(found, a.theatre, drawn_houses(a.cover, a.theatre))
    print(f'{len(names)} names kept, of {len(found)} in Latin letters')
    os.makedirs(a.out, exist_ok=True)
    with open(os.path.join(a.out, 'noms.csv'), 'w', encoding='utf-8', newline='') as f:
        csv.writer(f, lineterminator='\n').writerows([('nom', 'lat', 'lon'), *names])
    with open(os.path.join(a.out, 'MANIFESTE.json'), 'w', encoding='utf-8') as f:
        json.dump({'edition': a.edition, 'names': SOURCE}, f, ensure_ascii=False)


if __name__ == '__main__':
    main()
