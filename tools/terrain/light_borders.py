"""Takes the borders between countries out of the roads read on the F10 map tiles: thin lines of a lighter red, often along a river.

    python3 light_borders.py --theatre GermanyCW --tiles <F10 tiles> --zoom 14 --roads read.npz --out roads.npz
"""
import argparse

import cv2
import numpy as np
from scipy.spatial import cKDTree

from extract_cover import FLAT, NEAR
from extract_roads import SIDE, prune, write_lines
from graph import build, groups
from ground import TOWN
from lines import cut, length, sample
from projection import to_pixels
from skeleton import read
from tiles import TILE, Tiles

GREEN_FIELDS = ['GermanyCW']           # over the ochre of Syria, the red of a road is as light as that of a border
STEP_PX = 2
SHORTEST = 9                # points in a row: 100 m
LONG_M = 1500               # a border goes on and on: less than that, with its neighbours within REACH_M, is a road in an odd light
REACH_M = 1000
AROUND = np.ones((3, 3), np.uint8)
ROUND_TOWN = np.ones((9, 9), np.uint8)


def border_mask(square, town):
    """Where a border is drawn, and no road over it.

    The red of a border is lighter than that of a road: over a field, a wood or water, no blend of a road gives it. The orange of a
    town does, so nothing is said there.
    """
    border, road, near = (np.zeros(square.frame.shape, np.uint8) for _ in range(3))
    for y, x, image in square.images():
        colours = image[:, :, :3].astype(np.int16)
        blue, green, red = colours[:, :, 0], colours[:, :, 1], colours[:, :, 2]
        here = slice(y, y + TILE), slice(x, x + TILE)
        border[here] = (red >= 146) & (green * 100 <= red * 45) & (green >= 34) & (blue >= 22)
        road[here] = (red >= 110) & (red < 146) & (green <= 32) & (blue <= 14)
        near[here] = np.abs(colours - town).max(2) <= 4 * NEAR
    border[cv2.dilate(near, ROUND_TOWN) > 0] = 0
    return cv2.dilate(border, AROUND) & (cv2.dilate(road, AROUND) == 0)


def on_border(tiles, lines, theatre):
    """For each line that touches a border: its points every STEP_PX pixels that are on it, by the number of the line."""
    corner = np.array([tiles.frame.left, tiles.frame.top]) * TILE + 0.5
    low, high = np.array([line.min(0) for line in lines]), np.array([line.max(0) for line in lines])
    found = {}
    for square in tiles.squares(SIDE):
        mask = border_mask(square, FLAT[theatre][TOWN])
        if not mask.any():
            continue
        ends = square.offset, square.offset + square.frame.shape[::-1]
        for i in np.flatnonzero((low - corner < ends[1]).all(1) & (high - corner >= ends[0]).all(1)):
            points = sample(lines[i], STEP_PX)[0] - corner - square.offset
            flags = (read(mask, points) > 0) & square.owns(points)
            if flags.any():
                found[i] = found.get(i, False) | flags
    return found


def without_borders(lines, theatre, tiles):
    """The lines in DCS metres, less what follows a border."""
    lines = [line for line in lines if length(line) > 0]
    counts = np.cumsum([len(line) for line in lines])[:-1]
    pixels = np.split(np.stack(to_pixels(theatre, *np.concatenate(lines).T, tiles.frame.zoom), 1), counts)
    found = on_border(tiles, pixels, theatre)
    kernel = np.ones(SHORTEST, np.uint8)
    out, taken = [line for i, line in enumerate(lines) if i not in found], []
    for i, flags in found.items():
        row = np.pad(flags.astype(np.uint8), SHORTEST, mode='edge')
        row = cv2.morphologyEx(cv2.morphologyEx(row, cv2.MORPH_CLOSE, kernel), cv2.MORPH_OPEN, kernel).ravel()[SHORTEST:-SHORTEST]
        edge = np.flatnonzero(np.diff(row.astype(np.int8))) + 1
        marks = sample(pixels[i], STEP_PX)[1]
        pieces = cut(lines[i], marks[edge] * length(lines[i]) / marks[-1])
        for piece, first in zip(pieces, [0, *edge]):
            (taken if row[first] else out).append(piece)
    return out + short_ones(taken)


def short_ones(pieces):
    """The pieces that make no long line with those around them."""
    if not pieces:
        return []
    ends = np.array([end for piece in pieces for end in (piece[0], piece[-1])])
    group = groups(len(pieces), cKDTree(ends).query_pairs(REACH_M, output_type='ndarray') // 2)
    long = np.bincount(group, [length(piece) for piece in pieces])
    return [piece for piece, g in zip(pieces, group) if long[g] < LONG_M]


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', required=True, choices=GREEN_FIELDS)
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--roads', required=True, help='the roads, from extract_roads.py')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    with np.load(a.roads) as f:
        lines, zone, source = np.split(f['points'], np.cumsum(f['counts'])[:-1]), f['zone'], str(f['source'])
    lines = without_borders(lines, a.theatre, Tiles(a.tiles, a.zoom))
    edges = prune(build(lines, [True] * len(lines))[1], 1)
    write_lines(a.out, [e[2] for e in edges], [zone], source)


if __name__ == '__main__':
    main()
