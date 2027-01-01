"""Reads what covers the ground on the F10 map tiles: the green of the woods, the flat orange of the villages, the flat blue of the water.

The map layers of an edition come from coarser tiles, and miss part of both. The result is a grid of 25 m cells over the zone of the
tiles, each with the class of the pixel at its centre: 0 where there is none of these, UNSEEN where there is no tile.

    python3 extract_cover.py --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" --out cover.npz
"""
import argparse

import cv2
import numpy as np

import flat_map
from ground import AIRFIELD, FINE, FOREST, TOWN, UNSEEN, WATER, read_cover
from projection import to_pixels
from theatres import CELL_M, GRIDS
from tiles import TILE, Tiles, drawn

# Blue, green, red: these have no shade of relief. On Syria the water comes from the map layers.
FLAT = {
    'GermanyCW': {TOWN: (95, 187, 255), WATER: (138, 130, 36)},
    'Syria': {TOWN: (68, 166, 240)},
}
NEAR = 6
BAND = 200
CLASSES = {'wood': FOREST, 'town': TOWN, 'water': WATER, 'airfield': AIRFIELD}
SIDE = 40                   # tiles along a side of the squares worked at a time


def covered(image, flat):
    """The class of each pixel: FOREST, TOWN or 0. A wood is a hue of 51 to 120 degrees, bare ground is below 48."""
    s = image.astype(np.int16)
    blue, green, red = s[:, :, 0], s[:, :, 1], s[:, :, 2]
    most = np.maximum(red, green)
    wood = (blue <= red) & (100 * (green - blue) >= 85 * (red - blue)) & (100 * (most - blue) > 27 * most)
    out = np.where(wood, FOREST, 0).astype(np.uint8)
    for value, colour in flat.items():
        out[np.abs(s[:, :, :3] - colour).max(2) <= NEAR] = value
    # a contour, a road or a house drawn over a wood or a village does not cut it
    return np.where(drawn(image), cv2.medianBlur(out, 3), UNSEEN)


def extract(theatre, tiles, zoom):
    """The cover, and the part of the grid of the theatre it stands on."""
    tiles = Tiles(tiles, zoom, flat_map.drawing_of(theatre))
    grid = around(tiles.frame, theatre)

    def read(image):
        if tiles.flat:
            return np.where(drawn(image), flat_map.covered(image, CLASSES, tiles.flat), UNSEEN)
        return covered(image, FLAT[theatre])

    out = np.full((grid.rows * FINE, grid.columns * FINE), UNSEEN, np.uint8)
    for square in tiles.squares(SIDE):
        frame = square.frame if tiles.flat else square.own
        classes = np.full(frame.shape, UNSEEN, np.uint8)
        for y, x, image in tiles.images(frame):
            classes[y:y + TILE, x:x + TILE] = read(image)
        lay(flat_map.grown(classes, CLASSES, zoom) if tiles.flat else classes, frame, theatre, out, grid)
        if tiles.flat:
            for value, pixels in flat_map.small(square, classes, CLASSES):
                mark(frame.to_metres(theatre, pixels), value, out, grid)
    return out, grid


def around(frame, theatre):
    """The part of the grid of the theatre that holds a frame."""
    outline = frame.outline(theatre)
    (south, west), (north, east) = outline.min(0).astype(int), outline.max(0).astype(int)
    return GRIDS[theatre].window(south, north, west, east)


def lay(classes, frame, theatre, out, grid):
    """Copies the pixels of a frame on the fine cells whose centre they hold."""
    size = CELL_M // FINE
    part = around(frame, theatre)
    first_row, first_column = (grid.north - part.north) // size, (part.west - grid.west) // size
    # the margin of a square can stick out north or west of the whole: a negative start would count from the far end
    top, left = max(0, first_row), max(0, first_column)
    under = out[top:first_row + part.rows * FINE, left:first_column + part.columns * FINE]
    y = grid.west + (left + np.arange(under.shape[1]) + 0.5) * size
    for row in range(0, under.shape[0], BAND):
        x = grid.north - (top + np.arange(row, min(row + BAND, under.shape[0])) + 0.5) * size
        column, line = to_pixels(theatre, *np.meshgrid(x, y, indexing='ij'), frame.zoom)
        column = np.floor(column).astype(int) - frame.left * TILE
        line = np.floor(line).astype(int) - frame.top * TILE
        inside = (column >= 0) & (line >= 0) & (column < classes.shape[1]) & (line < classes.shape[0])
        under[row:row + len(x)][inside] = classes[line[inside], column[inside]]


def mark(places, value, out, grid):
    """Gives a class to the fine cells that hold one of the places and are bare ground so far."""
    size = CELL_M // FINE
    row, column = np.floor((grid.north - places[:, 0]) / size).astype(int), np.floor((places[:, 1] - grid.west) / size).astype(int)
    inside = (row >= 0) & (column >= 0) & (row < out.shape[0]) & (column < out.shape[1])
    row, column = row[inside], column[inside]
    bare = out[row, column] == 0
    out[row[bare], column[bare]] = value


def hide(cover, grid, path):
    """Forgets what another cover has read too."""
    (other, north, west), _ = read_cover(path)
    size = CELL_M // FINE
    top, left = (grid.north - north) // size, (west - grid.west) // size
    rows = slice(max(0, top), min(cover.shape[0], top + other.shape[0]))
    columns = slice(max(0, left), min(cover.shape[1], left + other.shape[1]))
    if rows.start < rows.stop and columns.start < columns.stop:
        there = other[rows.start - top:rows.stop - top, columns.start - left:columns.stop - left]
        np.copyto(cover[rows, columns], UNSEEN, where=there != UNSEEN)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', default='Syria', choices=GRIDS)
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--source', required=True, help='the name of the tiles, for the header')
    p.add_argument('--besides', help='another cover, from finer tiles: only what it has not seen is written')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    cover, grid = extract(a.theatre, a.tiles, a.zoom)
    if a.besides:
        hide(cover, grid, a.besides)
    for value, name in ((FOREST, 'woods'), (TOWN, 'villages'), (WATER, 'water'), (UNSEEN, 'no tile')):
        print(f'{name}: {np.count_nonzero(cover == value) * (CELL_M / FINE / 1000)**2:.0f} km2')
    np.savez_compressed(a.out, cover=cover, north=grid.north, west=grid.west, source=a.source)


if __name__ == '__main__':
    main()
