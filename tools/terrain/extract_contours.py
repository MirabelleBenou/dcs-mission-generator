"""Reads the contour lines of the F10 map tiles, which the game draws every 25 m from its own relief, and the altitude that the colour of
the bare ground tells.

For each cell of 100 m: how many times one crosses a line on the way east, and on the way south, along all the rows and the columns of
pixels; how many metres one goes, where a line would be seen; the altitude by the colour, and what it is worth. The roads, the houses, the
water and the villages hide the lines.

    python3 extract_contours.py --theatre Nevada --tiles <F10 tiles> [--below <tiles of zoom 13>] --out contours.npz

With --below, the tiles of the zoom below are read where the others are not: they have the same lines.
"""
import argparse
import os
import time

import cv2
import numpy as np

import flat_map
from projection import from_pixels
from theatres import CELL_M, DRAWN_FLAT, GRIDS
from tiles import TILE, Tiles, drawn

STEP_M = 5                  # between two altitudes of the scale of colours
FAR = 7                     # a colour this far from all those of the scale is none of them
TOP = 8                     # the last steps of the scale, where the colour hardly changes any more
LAYERS = ('east', 'south', 'metres', 'height', 'weight')


class Scale:
    """The altitude that a colour tells, and how much it changes for a metre: nothing where it is not that of the bare ground."""

    def __init__(self, heights):
        known = np.array(heights, float).reshape(-1, 4)
        self.metres = np.arange(0, known[-1, 0] + 1, STEP_M) if len(known) else np.zeros(0)
        self.colours = np.stack([np.interp(self.metres, known[:, 0], known[:, k]) for k in (1, 2, 3)], 1) if len(known) else None
        self.known = {}

    def read(self, image):
        """Two images: the altitude, and its weight. A tile has few colours: each is looked for once."""
        if not len(self.metres):
            return (np.zeros(image.shape[:2], np.float32),) * 2
        blue, green, red = (c.astype(np.int32) for c in cv2.split(cv2.medianBlur(image[:, :, :3], 5)))
        colours, place = np.unique(red << 16 | green << 8 | blue, return_inverse=True)
        said = np.array([self.of(int(c)) for c in colours], np.float32)[place.reshape(red.shape)]
        return said[:, :, 0], said[:, :, 1]

    def of(self, colour):
        if colour not in self.known:
            away = np.abs(self.colours - [colour >> 16, colour >> 8 & 255, colour & 255]).max(1)
            k = int(away.argmin())
            change = np.linalg.norm(np.gradient(self.colours, STEP_M, axis=0)[k])
            self.known[colour] = (self.metres[k], change if away[k] <= FAR and k < len(self.metres) - TOP else 0)
        return self.known[colour]


def hidden(image, drawing):
    """Where a line would not be seen."""
    over = (drawing.roads(image) & flat_map.SURE > 0) | drawing.dark(image) | drawing.track(image) | drawing.wet(image)
    over |= drawing.ink(image) | ~drawn(image)
    over |= flat_map.near(image, drawing.village, 10) | flat_map.near(image, drawing.concrete, 10)
    return cv2.dilate(over.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0


def starts(lines, axis):
    """Where one enters a line on the way along an axis."""
    before = np.roll(lines, 1, axis)
    before[(0, slice(None)) if axis == 0 else (slice(None), 0)] = True
    return lines & ~before


def cells_of(theatre, grid, zoom, column, row):
    """The cell of each pixel of a tile: rows and columns of the grid, straight between the corners."""
    across, down = np.meshgrid([0, 1], [0, 1])
    corners = from_pixels(theatre, (column + across) * TILE, (row + down) * TILE, zoom)
    u = (np.arange(TILE) + 0.5) / TILE
    v = u[:, None, None]
    u = u[None, :, None]
    place = (1 - v) * ((1 - u) * corners[0, 0] + u * corners[0, 1]) + v * ((1 - u) * corners[1, 0] + u * corners[1, 1])
    metres = float(np.hypot(*(corners[0, 1] - corners[0, 0]))) / TILE
    rows, columns = (grid.north - place[..., 0]) / CELL_M, (place[..., 1] - grid.west) / CELL_M
    return np.floor(rows).astype(np.int32), np.floor(columns).astype(np.int32), metres


def extract(theatre, sets):
    """What each cell of the theatre gets from the sets of tiles: one that an earlier set has is not read again."""
    grid, drawing = GRIDS[theatre], flat_map.drawing_of(theatre)
    out = {name: np.zeros((grid.rows, grid.columns), np.uint16 if name in ('east', 'south') else np.float32) for name in LAYERS}
    scale, done, began = Scale(drawing.heights), set(), time.time()
    first = sets[0].frame.zoom
    for tiles in sets:
        ratio = 2 ** (first - tiles.frame.zoom)
        for (column, row), name in sorted(tiles.names.items()):
            parts = [(i, j) for i in range(ratio) for j in range(ratio) if (ratio * column + i, ratio * row + j) not in done]
            image = cv2.imread(os.path.join(tiles.directory, name), cv2.IMREAD_UNCHANGED) if parts else None
            if image is None:
                continue
            seen = ~hidden(image, drawing)
            if len(parts) < ratio * ratio:
                size = TILE // ratio
                wanted = np.zeros((ratio, ratio), bool)
                wanted[tuple(np.array(parts).T[::-1])] = True
                seen &= np.kron(wanted, np.ones((size, size), bool))
            if ratio == 1:
                done.add((column, row))
            add(out, grid, cells_of(theatre, grid, tiles.frame.zoom, column, row), image, seen, drawing, scale)
        print(f'zoom {tiles.frame.zoom}: {len(tiles.names)} tiles, {time.time() - began:.0f} s')
    return out


def add(out, grid, where, image, seen, drawing, scale):
    """Adds a tile to the cells that it touches."""
    rows, columns, metres = where
    lines = drawing.contours(image) & seen
    height, weight = scale.read(image)
    top, left = max(0, int(rows.min())), max(0, int(columns.min()))
    bottom, right = min(grid.rows, int(rows.max()) + 1), min(grid.columns, int(columns.max()) + 1)
    if top >= bottom or left >= right:
        return
    shape = (bottom - top, right - left)
    there = (rows >= top) & (rows < bottom) & (columns >= left) & (columns < right)
    cell = np.where(there, (rows - top) * shape[1] + columns - left, shape[0] * shape[1]).ravel()
    weight = weight * seen
    for name, values in (('east', starts(lines, 1)), ('south', starts(lines, 0)), ('metres', seen * metres), ('height', height * weight),
                         ('weight', weight)):
        out[name][top:bottom, left:right] += np.bincount(cell, values.ravel(), shape[0] * shape[1] + 1)[:-1].reshape(shape).astype(
            out[name].dtype)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', required=True, choices=sorted(DRAWN_FLAT))
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--below', help='the tiles of the zoom below')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    sets = [Tiles(a.tiles, a.zoom), *([Tiles(a.below, a.zoom - 1)] if a.below else [])]
    np.savez_compressed(a.out, **extract(a.theatre, sets))


if __name__ == '__main__':
    main()
