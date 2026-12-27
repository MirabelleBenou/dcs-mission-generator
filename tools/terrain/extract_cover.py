"""Reads what covers the ground on the F10 map tiles: the green of the woods, the flat orange of the villages.

The map layers of an edition come from coarser tiles, and miss part of both. The result is a grid of 25 m cells over the zone of the
tiles, each with the class of the pixel at its centre: 0 where there is neither.

    python3 extract_cover.py --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" --out cover.npz
"""
import argparse

import cv2
import numpy as np

from ground import FINE, FOREST, TOWN
from projection import to_pixels
from theatres import CELL_M, GRIDS
from tiles import TILE, open_tiles

ORANGE = (68, 166, 240)     # blue, green, red: the villages have no shade of relief
NEAR = 6
BAND = 200


def covered(image):
    """The class of each pixel: FOREST, TOWN or 0. A wood is a hue of 51 to 120 degrees, bare ground is below 48."""
    s = image.astype(np.int16)
    blue, green, red = s[:, :, 0], s[:, :, 1], s[:, :, 2]
    most = np.maximum(red, green)
    wood = (blue <= red) & (100 * (green - blue) >= 85 * (red - blue)) & (100 * (most - blue) > 27 * most)
    village = np.abs(s[:, :, :3] - ORANGE).max(2) <= NEAR
    # a contour, a road or a house drawn over a wood or a village does not cut it
    return cv2.medianBlur(np.where(village, TOWN, np.where(wood, FOREST, 0)).astype(np.uint8), 3)


def extract(theatre, tiles, zoom):
    """The cover, and the part of the grid of the theatre it stands on."""
    frame, images = open_tiles(tiles, zoom)
    drawn = np.zeros(frame.shape, np.uint8)
    for y, x, image in images:
        drawn[y:y + TILE, x:x + TILE] = covered(image)
    south, west = frame.outline(theatre).min(0).astype(int)
    north, east = frame.outline(theatre).max(0).astype(int)
    grid = GRIDS[theatre].window(south, north, west, east)
    size = CELL_M / FINE
    out = np.zeros((grid.rows * FINE, grid.columns * FINE), np.uint8)
    y = grid.west + (np.arange(out.shape[1]) + 0.5) * size
    for row in range(0, out.shape[0], BAND):
        x = grid.north - (np.arange(row, min(row + BAND, out.shape[0])) + 0.5) * size
        column, line = to_pixels(theatre, *np.meshgrid(x, y, indexing='ij'), zoom)
        column = np.floor(column).astype(int) - frame.left * TILE
        line = np.floor(line).astype(int) - frame.top * TILE
        inside = (column >= 0) & (line >= 0) & (column < drawn.shape[1]) & (line < drawn.shape[0])
        out[row:row + len(x)][inside] = drawn[line[inside], column[inside]]
    return out, grid


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', default='Syria', choices=GRIDS)
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--source', required=True, help='the name of the tiles, for the header')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    cover, grid = extract(a.theatre, a.tiles, a.zoom)
    size = (CELL_M / FINE / 1000)**2
    print(f'{(cover == FOREST).sum() * size:.0f} km2 of woods, {(cover == TOWN).sum() * size:.0f} km2 of villages')
    np.savez_compressed(a.out, cover=cover, north=grid.north, west=grid.west, source=a.source)


if __name__ == '__main__':
    main()
