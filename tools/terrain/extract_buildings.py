"""Reads the buildings of the F10 map tiles: grey rectangles, with their size and heading.

    python3 extract_buildings.py --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" --out buildings.npz
"""
import argparse

import cv2
import numpy as np

import flat_map
from theatres import GRIDS
from tiles import TILE, Tiles

LEAST_M = (22, 11)          # length and width under which a grey spot is too small to be measured
FILLED = 0.55               # share of its rectangle that a building fills
SMALLEST, LARGEST, WIDEST = 5, 900, 40      # pixels: surface, surface, side
SIDE = 40                   # tiles along a side of the squares worked at a time


def grey(image):
    """The colour of the buildings, whatever the light of the relief."""
    s = image.astype(np.int16)
    blue, green, red = s[:, :, 0], s[:, :, 1], s[:, :, 2]
    return (abs(red - green) < 16) & (red > 55) & (red < 105) & (green - blue >= 0) & (green - blue < 28) & (red - blue < 40)


def grey_mask(square):
    mask = np.zeros(square.frame.shape, np.uint8)
    for y, x, image in square.images():
        mask[y:y + TILE, x:x + TILE] = grey(image)
    return mask


def rectangle(spot):
    """The smallest rectangle round a spot: centre, length, width in pixels, heading in degrees from north."""
    pixels = np.argwhere(spot)[:, ::-1].astype(np.float32)
    centre, (length, width), angle = cv2.minAreaRect(pixels)
    length, width = length + 1, width + 1
    if length < width:
        length, width, angle = width, length, angle + 90
    return centre, length, width, (angle + 90) % 180


def spots(square, finer=1):
    """The buildings whose north-west corner is in a square: centre, length, width in pixels of the whole, heading. `finer`: how
    many times smaller its pixels are than at zoom 14."""
    mask = flat_map.buildings(square) if square.tiles.flat else grey_mask(square)
    count, label, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    left, top = square.offset
    surface = stats[:, cv2.CC_STAT_AREA]
    kept = (surface >= SMALLEST) & (surface <= LARGEST * finer**2) & (stats[:, 2:4].max(1) <= WIDEST * finer) & square.owns(stats[:, :2])
    for i in np.flatnonzero(kept[1:]) + 1:
        x, y, w, h, _ = stats[i]
        centre, length, width, heading = rectangle(label[y:y + h, x:x + w] == i)
        if surface[i] >= FILLED * length * width:
            yield centre[0] + x + left, centre[1] + y + top, length, width, heading


def extract(theatre, tiles, zoom):
    """The buildings as whole numbers: x, y, length, width in metres, heading in degrees."""
    tiles = Tiles(tiles, zoom, flat_map.drawing_of(theatre))
    frame = tiles.frame
    found = np.array([spot for square in tiles.squares(SIDE) for spot in spots(square, 2 ** (zoom - 14))]).reshape(-1, 5)
    places = frame.to_metres(theatre, found[:, :2])
    metres = np.hypot(*(frame.to_metres(theatre, found[:, :2] + [0.5, 0]) - frame.to_metres(theatre, found[:, :2] - [0.5, 0])).T)
    out = np.column_stack([places, found[:, 2:4] * metres[:, None], found[:, 4]])
    out = out[(out[:, 2] >= LEAST_M[0]) & (out[:, 3] >= LEAST_M[1])].round().astype(np.int32)
    out[:, 4] %= 180
    return out[np.lexsort((out[:, 1], out[:, 0]))]


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', default='Syria', choices=GRIDS)
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--source', required=True, help='the name of the tiles, for the header')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    buildings = extract(a.theatre, a.tiles, a.zoom)
    print(f'{len(buildings)} buildings')
    np.savez_compressed(a.out, buildings=buildings, source=a.source)


if __name__ == '__main__':
    main()
