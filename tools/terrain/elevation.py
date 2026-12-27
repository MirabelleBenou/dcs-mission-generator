"""The altitude of the ground every 100 m, from relief tiles.

A pixel of the tiles holds (altitude + 10,000 m) / 0.1 m in its red, green and blue bytes, and is transparent where the relief is
not known. Altitudes are read between pixels, at the centre of each cell; the sea is at 0, the unknown is NaN.

    python3 elevation.py --tiles <directory> --zoom 10 --out elevation.npy
"""
import argparse

import cv2
import numpy as np

from projection import to_pixels
from theatres import CELL_M, GRIDS
from tiles import TILE, open_tiles

BAND = 200


def mosaic(directory, zoom):
    """The tiles side by side, in metres, and their frame."""
    frame, images = open_tiles(directory, zoom)
    out = np.full(frame.shape, np.nan, np.float32)
    for y, x, image in images:
        blue, green, red, alpha = cv2.split(image.astype(np.int64))
        metres = np.where(alpha > 0, (red * 65536 + green * 256 + blue) * 0.1 - 10000, np.nan)
        out[y:y + TILE, x:x + TILE] = np.maximum(metres, 0)
    return out, frame


def elevation(theatre, tiles, zoom):
    """The altitude at the centre of every cell of the theatre."""
    grid = GRIDS[theatre]
    image, frame = mosaic(tiles, zoom)
    out = np.empty((grid.rows, grid.columns), np.float32)
    y = grid.west + (np.arange(grid.columns) + 0.5) * CELL_M
    for row in range(0, grid.rows, BAND):
        x = grid.north - (np.arange(row, min(row + BAND, grid.rows)) + 0.5) * CELL_M
        column, line = to_pixels(theatre, *np.meshgrid(x, y, indexing='ij'), zoom)
        out[row:row + len(x)] = between(image, line - frame.top * TILE - 0.5, column - frame.left * TILE - 0.5)
    return out


def between(image, row, column):
    """Bilinear reading of an image."""
    row = np.clip(row, 0, image.shape[0] - 1.001)
    column = np.clip(column, 0, image.shape[1] - 1.001)
    r, c = np.floor(row).astype(int), np.floor(column).astype(int)
    u, v = row - r, column - c
    return (image[r, c] * (1 - v) + image[r, c + 1] * v) * (1 - u) + (image[r + 1, c] * (1 - v) + image[r + 1, c + 1] * v) * u


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', default='Syria', choices=GRIDS)
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=10)
    p.add_argument('--out', required=True)
    a = p.parse_args()
    np.save(a.out, elevation(a.theatre, a.tiles, a.zoom))


if __name__ == '__main__':
    main()
