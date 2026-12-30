"""Makes the missing tiles of a zoom from those of the zoom below, each cut in four and drawn twice as large.

DCS Olympus has the tiles of zoom 14 only where something is built; elsewhere those of zoom 13 say the same.

    python3 fill_tiles.py --tiles <tiles of zoom 14> --below <tiles of zoom 13> --zoom 14
"""
import argparse
import os

import cv2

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


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--tiles', required=True, help='the tiles of the zoom, where the missing ones are written')
    p.add_argument('--below', required=True, help='the tiles of the zoom below')
    p.add_argument('--zoom', type=int, default=14)
    a = p.parse_args()
    print(f'{fill(a.tiles, a.below, a.zoom)} tiles made')


if __name__ == '__main__':
    main()
