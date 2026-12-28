"""Takes the borders between countries out of the roads read on the F10 map tiles, where they are drawn almost as a road is.

The map file has the borders apart: DCS Airfield Charts exports them as `autres_Undef.geojson.gz`. What was read along them goes, but
where the darker red of a road shows: a road may follow a border for a while, or cross it so slowly that both were read as one line.

    python3 borders.py --borders <autres_Undef.geojson.gz> --tiles <F10 tiles> --zoom 14 --roads read.npz --out roads_fine.npz
"""
import argparse
import os
from collections import Counter

import cv2
import numpy as np
from scipy.spatial import cKDTree

from extract_roads import ISLAND_M, STUB_M
from graph import build, components
from layers import lines as layer_lines
from lines import cut, length, sample
from projection import to_pixels
from theatres import GRIDS
from tiles import TILE, open_tiles

STEP_M = 10
SAME_M = 15                 # a border and the same line read on the tiles are this close
SHORTEST = 5                # points in a row
HOLE = 15                   # points of a road where its red may not be seen: under a name, in the shade
AROUND = np.ones((5, 5), np.uint8)
CLOSE_M = 500               # to a border: there the shade of the relief may have been read as a road that leaves it
SEEN = 0.5                  # share of such a road on which some red must show
ALONG = 0.8                 # share of a line that follows a border
ISLAND_SHARE = 0.3
ROUNDS = 6
RED, ROAD = 1, 2


def reds(directory, zoom):
    """Where a RED is seen, at two pixels or less, and where that of a ROAD is: a border is lighter. And the frame of the tiles."""
    frame, images = open_tiles(directory, zoom)
    out = np.zeros(frame.shape, np.uint8)
    for y, x, image in images:
        blue, green, red = (image[:, :, k].astype(np.int16) for k in range(3))
        road = (red >= 50) & (red <= 165) & (green * 100 <= red * 24) & (blue * 100 <= red * 9)
        out[y:y + TILE, x:x + TILE] = ((red >= 50) & (green * 100 <= red * 42)) * np.uint8(RED) | road * np.uint8(ROAD)
    for value in (RED, ROAD):
        out |= cv2.dilate(out & value, AROUND)
    return out, frame


def runs(flags, shortest, hole):
    """The flags less the runs shorter than `shortest`, then less the holes shorter than `hole`."""
    row = np.pad(flags.astype(np.uint8), HOLE, mode='edge')
    row = cv2.morphologyEx(row, cv2.MORPH_OPEN, np.ones(shortest, np.uint8))
    return cv2.morphologyEx(row, cv2.MORPH_CLOSE, np.ones(hole, np.uint8)).ravel()[HOLE:-HOLE] > 0


def split(line, tree, seen):
    """The parts of a line that are not a border."""
    points, marks = sample(line, STEP_M)
    along = tree.query(points)[0] < SAME_M
    if not along.any():
        return [line]
    on_border = runs(along & ~runs(seen(points) & ROAD > 0, SHORTEST, HOLE), SHORTEST, SHORTEST)
    edge = np.flatnonzero(np.diff(on_border.astype(np.int8))) + 1
    pieces = cut(line, marks[edge])
    kinds = on_border[[0, *edge]]
    return [piece for piece, is_border in zip(pieces, kinds) if not is_border]


def without_borders(lines, borders, seen):
    """The lines less the borders, and less what was only read because it touched one."""
    tree = cKDTree(np.concatenate([sample(border, STEP_M)[0] for border in borders]))
    kept = [part for line in lines for part in split(line, tree, seen)]
    close = [tree.query(line)[0].min() < CLOSE_M for line in kept]
    shown = [line for line, near in zip(kept, close) if near and (seen(sample(line, STEP_M)[0]) & RED > 0).mean() >= SEEN]
    return tidy(shown, [line for line, near in zip(kept, close) if not near], tree)


def tidy(near, far, borders):
    """Both sets of lines, less the scraps among the first: dead ends that are short or follow a border, then small islands and those that
    are a border for a good part, for in the shade its red is that of a road."""
    def along(line):
        return (borders.query(sample(line, STEP_M)[0])[0] < SAME_M).mean()

    for _ in range(ROUNDS):
        edges = build(near + far, [True] * len(near) + [False] * len(far))[1]
        degree = Counter(n for e in edges for n in e[:2])
        near = [e[2] for e in edges if e[3] and (
            min(degree[e[0]], degree[e[1]]) > 1 or length(e[2]) >= STUB_M and along(e[2]) < ALONG)]
    nodes, edges = build(near + far, [True] * len(near) + [False] * len(far))
    label, size = components(len(nodes), edges)
    border = np.zeros(len(size))
    for e in edges:
        border[label[e[0]]] += along(e[2]) * length(e[2]) if e[3] else 0
    good = (size > ISLAND_M) & (border < ISLAND_SHARE * size)
    return [e[2] for e in edges if e[3] and good[label[e[0]]]] + far


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', default='Syria', choices=GRIDS)
    p.add_argument('--borders', required=True, help='the borders of the map file, autres_Undef.geojson.gz')
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--roads', required=True, help='the roads, from extract_roads.py')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    red, frame = reds(a.tiles, a.zoom)

    def seen(points):
        column, row = to_pixels(a.theatre, points[:, 0], points[:, 1], a.zoom)
        column = np.clip(column.astype(int) - frame.left * TILE, 0, red.shape[1] - 1)
        return red[np.clip(row.astype(int) - frame.top * TILE, 0, red.shape[0] - 1), column]

    folder, name = os.path.split(a.borders)
    with np.load(a.roads) as f:
        lines, zone, source = np.split(f['points'], np.cumsum(f['counts'])[:-1]), f['zone'], str(f['source'])
    kept = without_borders(lines, layer_lines(folder, name.removesuffix('.geojson.gz'), a.theatre), seen)
    print(f'{sum(map(length, lines)) / 1000:.0f} km read, {sum(map(length, kept)) / 1000:.0f} without the borders')
    np.savez_compressed(a.out, points=np.concatenate(kept), counts=[len(line) for line in kept], zone=zone, source=source)


if __name__ == '__main__':
    main()
