"""The names of the places, from OpenStreetMap, for a map of DCS whose own names nobody can read.

They come from the layer `places` of a Protomaps basemap (PMTiles, version 3), or from the layer `lieux` of a basemap of
dcs-readyroom-basemaps, that has the cities and the towns alone. A place is kept when it has a name in Latin letters and when
DCS draws houses there: a village of the world that is not in the game has no name to give. Of two places that bear the same name, close to
each other, one is kept.

    python3 osm_names.py --theatre PersianGulf --basemap <region.pmtiles> --cover cover.npz --edition persiangulf-20261231 --out <directory>

It writes noms.csv (nom, lat, lon) and MANIFESTE.json, as an edition of the map layers has them. The names are ©
OpenStreetMap contributors, under the Open Database License 1.0, and so is the section `towns` made from them.
"""
import argparse
import csv
import json
import math
import os
import re

import numpy as np

from basemap import Basemap, features
from ground import FINE, TOWN, read_cover
from projection import to_metres
from theatres import CELL_M, GRIDS

SOURCE = 'Names of the places: © OpenStreetMap contributors (ODbL 1.0)'
KINDS = ('city', 'town', 'village', 'suburb', 'hamlet')     # from the most telling to the least
LATIN = re.compile(r"[A-Z][A-Za-zÀ-ɏ'’.\- ]*[a-zÀ-ɏ]")
NEAR_M = 500                # between the place and the houses of the game
SAME_M = 3000
APART_M = 400               # two names on one spot say nothing more than one
LAYERS = ('places', 'lieux')     # of a Protomaps basemap, of one of dcs-readyroom-basemaps


def places(tile):
    """The places of a tile: what is said of each, and where it is, from 0 to 1."""
    for layer in LAYERS:
        for said, (((x, y), *_), *_) in features(tile, layer):
            yield said, x, y


def names_of(path):
    """Every place with a name in Latin letters: rank of its kind, name, latitude, longitude."""
    basemap = Basemap(path)
    side = 2**basemap.zoom
    for column, row, tile in basemap.finest():
        for said, x, y in places(tile):
            kind = said.get('kind_detail') or said.get('kind') or said.get('place')
            names = [(said.get(key) or '').strip() for key in ('name:en', 'name', 'name2', 'nom')]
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
    p.add_argument('--basemap', required=True, help='a basemap that holds the theatre')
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
