"""Makes the missing tiles of a zoom from those of the zoom below, each cut in four and drawn twice as large.

DCS Olympus has the tiles of zoom 14 only where something is built; elsewhere those of zoom 13 say the same.

    python3 fill_tiles.py --tiles <tiles of zoom 14> --below <tiles of zoom 13> --zoom 14

Where only the land was fetched, the open sea comes from a much lower zoom: each missing tile that it says wholly under water, between the
others. The islands and the two sides of a gulf are then one piece of the map.

    python3 fill_tiles.py --theatre PersianGulf --tiles <tiles of zoom 14> --sea <tiles of zoom 11> --sea-zoom 11 --zoom 14
"""
import argparse
import os

import cv2
import numpy as np

import flat_map
from theatres import DRAWN_FLAT
from tiles import TILE, Tiles


def fill(directory, below, zoom):
    """Writes next to the tiles of a zoom those that are missing; gives how many."""
    have = Tiles(directory, zoom).names
    made = 0
    for (column, row), name in sorted(Tiles(below, zoom - 1).names.items()):
        wanted = [(i, j) for i in (0, 1) for j in (0, 1) if (2 * column + i, 2 * row + j) not in have]
        image = cv2.imread(os.path.join(below, name), cv2.IMREAD_UNCHANGED) if wanted else None
        if image is None:
            continue
        large = cv2.resize(image, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST)
        for i, j in wanted:
            part = large[j * TILE:(j + 1) * TILE, i * TILE:(i + 1) * TILE]
            cv2.imwrite(os.path.join(directory, f'{zoom}_{2 * column + i}_{2 * row + j}.png'), part)
            made += 1
    return made


def fill_sea(directory, coarse, coarse_zoom, zoom, drawing):
    """Writes the missing tiles that are wholly sea on a lower zoom, inside the frame of those that are there; gives how many."""
    fine, low = Tiles(directory, zoom), Tiles(coarse, coarse_zoom)
    ratio = 2 ** (zoom - coarse_zoom)
    side = TILE // ratio
    sea = np.full((TILE, TILE, 4), (*drawing.water[::-1], 255), np.uint8)
    frame, made = fine.frame, 0
    for (column, row), name in sorted(low.names.items()):
        inside = [(i, j) for i in range(ratio) for j in range(ratio)
                  if frame.left <= ratio * column + i < frame.left + frame.across and frame.top <= ratio * row + j < frame.top + frame.down
                  and (ratio * column + i, ratio * row + j) not in fine.names]
        image = cv2.imread(os.path.join(coarse, name), cv2.IMREAD_UNCHANGED) if inside else None
        if image is None:
            continue
        water = flat_map.near(image, drawing.water)
        for i, j in inside:
            if water[j * side:(j + 1) * side, i * side:(i + 1) * side].all():
                cv2.imwrite(os.path.join(directory, f'{zoom}_{ratio * column + i}_{ratio * row + j}.png'), sea)
                made += 1
    return made


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--tiles', required=True, help='the tiles of the zoom, where the missing ones are written')
    p.add_argument('--below', help='the tiles of the zoom below')
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--sea', help='the tiles of a lower zoom, for the open sea alone')
    p.add_argument('--sea-zoom', type=int, default=11)
    p.add_argument('--theatre', choices=sorted(DRAWN_FLAT), help='with --sea: whose colours they have')
    a = p.parse_args()
    if bool(a.below) == bool(a.sea and a.theatre):
        p.error('give either --below, or --sea and --theatre')
    made = fill(a.tiles, a.below, a.zoom) if a.below else fill_sea(a.tiles, a.sea, a.sea_zoom, a.zoom, flat_map.drawing_of(a.theatre))
    print(f'{made} tiles made')


if __name__ == '__main__':
    main()
