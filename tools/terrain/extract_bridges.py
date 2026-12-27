"""Finds the bridges on the F10 map tiles: where a road or a railway has water close by on both sides.

    python3 extract_bridges.py --theatre GermanyCW --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" \\
        --roads roads.npz --rails rails.npz --out bridges.npz
"""
import argparse

import cv2
import numpy as np

from extract_cover import FLAT
from extract_roads import SIDE, metres_per_pixel
from ground import WATER
from lines import distances, sample
from projection import to_pixels
from theatres import GRIDS
from tiles import TILE, Tiles

# In pixels.
NEAR = 14                   # how far the water is looked for
STEP = 0.5                  # between two points of a road
BESIDE = range(3, 9)        # from the road to the water at its side
ALONG = range(-6, 7, 2)     # and ahead or behind: a river is seldom at a right angle
SHORTEST, HOLE = 4, 6       # points in a row, points that may miss
LONGEST_M = 3000
BANKS_M = 20
KINDS = ['road', 'rail']


def water_of(square, colour):
    """Where the water is drawn."""
    out = np.zeros(square.frame.shape, np.uint8)
    for y, x, image in square.images():
        out[y:y + TILE, x:x + TILE] = np.abs(image[:, :, :3].astype(np.int16) - colour).max(2) <= 24
    return out


def read(pixels, points):
    """The values of an image at some points, 0 outside."""
    column, row = np.round(points).astype(int).T
    inside = (column >= 0) & (row >= 0) & (column < pixels.shape[1]) & (row < pixels.shape[0])
    out = np.zeros(len(points), pixels.dtype)
    out[inside] = pixels[row[inside], column[inside]]
    return out


def between_waters(water, points, way):
    """Which points of a line have water on their left and on their right."""
    side = np.stack([-way[:, 1], way[:, 0]], 1)
    out = np.ones(len(points), bool)
    for sign in (1, -1):
        found = np.zeros(len(points), bool)
        for beside in BESIDE:
            for along in ALONG:
                found |= read(water, points + sign * beside * side + along * way) > 0
        out &= found
    return out


def crossings_of(line, water, close):
    """The bridges of a line of pixels: middle, direction, length in pixels."""
    points, marks = sample(line, STEP)
    near = read(close, points) > 0
    if not near.any():
        return
    along = distances(line)
    part = np.clip(np.searchsorted(along, marks, 'right') - 1, 0, len(line) - 2)
    way = np.diff(line, axis=0)[part] / np.maximum(np.diff(along)[part], 1e-9)[:, None]
    over = np.zeros(len(points), np.uint8)
    over[near] = between_waters(water, points[near], way[near])
    over = np.concatenate([[0], cv2.morphologyEx(over, cv2.MORPH_CLOSE, np.ones(HOLE + 1, np.uint8)).ravel(), [0]]).astype(np.int8)
    edge = np.flatnonzero(np.diff(over))
    for i, j in zip(edge[0::2], edge[1::2]):
        if j - i >= SHORTEST:
            middle = (i + j - 1) // 2
            yield points[middle], way[middle], max(0.0, marks[j - 1] - marks[i] - (ALONG[-1] - ALONG[0]))


def read_lines(path, theatre, frame):
    """The lines of a file of extract_roads.py or extract_railways.py, in pixels of a frame."""
    with np.load(path) as f:
        columns, rows = to_pixels(theatre, *f['points'].T, frame.zoom)
        points = np.stack([columns, rows], 1) - np.array([frame.left, frame.top]) * TILE - 0.5
        return np.split(points, np.cumsum(f['counts'])[:-1])


def extract(theatre, tiles, zoom, paths):
    """The bridges as rows of x, y, heading in degrees, length in metres, place in KINDS."""
    tiles = Tiles(tiles, zoom)
    lines = [(kind, line) for kind, path in enumerate(paths) for line in read_lines(path, theatre, tiles.frame)]
    low, high = np.array([line.min(0) for _, line in lines]), np.array([line.max(0) for _, line in lines])
    scale = metres_per_pixel(tiles.frame, theatre)
    found = []
    for square in tiles.squares(SIDE):
        water = water_of(square, FLAT[theatre][WATER])
        if not water.any():
            continue
        close = cv2.dilate(water, np.ones((2 * NEAR + 1, 2 * NEAR + 1), np.uint8))
        end = square.offset + square.frame.shape[::-1]
        for i in np.flatnonzero((low < end).all(1) & (high >= square.offset).all(1)):
            kind, line = lines[i]
            for middle, way, pixels in crossings_of(line - square.offset, water, close):
                if square.owns(middle[None])[0] and pixels * scale <= LONGEST_M:
                    found.append((*(middle + square.offset), *way, pixels * scale + BANKS_M, kind))
    found = np.array(found).reshape(-1, 6)
    here = tiles.frame.to_metres(theatre, found[:, :2])
    ahead = tiles.frame.to_metres(theatre, found[:, :2] + found[:, 2:4]) - here
    heading = np.degrees(np.arctan2(ahead[:, 1], ahead[:, 0])) % 180
    return np.column_stack([here.round(1), heading.round(1), found[:, 4].round(), found[:, 5]])


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', required=True, choices=[t for t in GRIDS if WATER in FLAT[t]])
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--source', required=True, help='the name of the tiles, for the header')
    p.add_argument('--roads', required=True, help='the roads, from extract_roads.py')
    p.add_argument('--rails', required=True, help='the railways, from extract_railways.py')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    bridges = extract(a.theatre, a.tiles, a.zoom, [a.roads, a.rails])
    print(', '.join(f'{(bridges[:, 4] == i).sum()} {kind} bridges' for i, kind in enumerate(KINDS)))
    np.savez_compressed(a.out, bridges=bridges, source=a.source)


if __name__ == '__main__':
    main()
