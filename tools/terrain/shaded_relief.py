"""The altitude of the ground every 100 m, from the shade that a basemap draws under its map: for small islands whose F10 map draws no
contour line.

The shade of dcs-readyroom-basemaps (Copernicus) has one light, in the north-west: how bright a place is says how steep it is towards the
light, and hardly anything of the other direction. Followed from a shore to the other along that direction, the steps add up to the
altitude, which is known at both ends: it is 0. What is missing between the two is where the shade says the least, in the dark of the
cliffs and in the full light. The contour lines of the world, every 200 m, and a little of what is beside give the rest.

    python3 shaded_relief.py --theatre MarianaIslands --shade <relief.pmtiles> --basemap <fond.pmtiles> --sea sea.npz --out elevation.npy

It is the relief of the world, and not that of the game. The result is that of elevation.py.
"""
import argparse
import math

import cv2
import numpy as np

from basemap import Basemap, features
from ground import read_cover, sea_cells
from projection import from_pixels, to_pixels
from theatres import CELL_M, GRIDS
from tiles import TILE

SIZE = 512                  # pixels along a tile: twice those of a map tile of the same zoom
HEIGHT_DEG, STEEPER = 35, 2.6       # of the light, above the ground; how much the relief is exaggerated under it
INK, CURVE = 0.42, 0.85     # the strength of the ink where there is no light, and how it fades
STEEPEST = 1                # metres a metre
DARK, FULL = 0.02, 0.97     # below the one and above the other, a cliff is as bright as a slope
SAYS_LITTLE, FREE = 0.03, 1e-4      # what such a place is worth, when another is worth 1: when it is found less steep than it says, and not
CLIFF = 7                   # pixels: a cliff is thinner than what the shade can draw, and brightens or darkens what is beside it
BESIDE = 0.01               # what the next line is worth
SEA, LINE = 100, 0.3        # what the level of the sea is worth, and a contour line
AROUND = 8                  # pixels of sea that are kept around an island
TURNS, ROUNDS, ENOUGH_M = 5, 120, 0.05      # times that the other direction is looked at again; steps to the solution, and the last one
SMOOTH = 2.0                # pixels, for the other direction
LAYER, ALTITUDE = 'courbes', 'alt'
# the airfields that stand on a plateau above the cliffs, whose height no shade can say: x, y, metres, as the charts of today give them; that
# of North West Field, which is closed, to some ten metres
KNOWN = {theatre: ((-24, -78, 91), (10575, 14549, 187), (180035, 101856, 65), (166860, 89957, 83), (75885, 48590, 185),
                   (15471, 6727, 160))
         for theatre in ('MarianaIslands', 'MarianaIslandsWWII')}
RUNWAY = 15                 # pixels around the middle of an airfield that are as high


def brightness(alpha):
    """How bright the ground is, 0 to 1, from the strength of the ink."""
    return np.clip(1 - alpha.astype(np.float32) / 255 / INK, 0, 1) ** (1 / CURVE)


def towards_light(bright, across):
    """How much the ground rises towards the light, metres a metre, when it rises by `across` in the other direction."""
    up, flat = math.sin(math.radians(HEIGHT_DEG)), math.cos(math.radians(HEIGHT_DEG))
    # bright² (1 + r² + a²) = (up - flat r)², with r and a the two rises, exaggerated
    rest = bright**2 * (1 + (STEEPER * across) ** 2) - up**2
    inside = np.maximum((up * flat) ** 2 - (bright**2 - flat**2) * rest, 0)
    return np.clip(-rest / (up * flat + np.sqrt(inside)) / STEEPER, -STEEPEST, STEEPEST)


def lines_of(diagonal, after, wanted):
    """Solves each column for itself: diagonal[j] z[j] - after[j - 1] z[j - 1] - after[j] z[j + 1] = wanted[j]."""
    share, known = np.empty_like(diagonal), np.empty_like(diagonal)
    share[0], known[0] = after[0] / diagonal[0], wanted[0] / diagonal[0]
    for j in range(1, len(diagonal)):
        left = 1 / (diagonal[j] - after[j - 1] * share[j - 1])
        share[j], known[j] = after[j] * left, (wanted[j] + after[j - 1] * known[j - 1]) * left
    for j in range(len(diagonal) - 2, -1, -1):
        known[j] += share[j] * known[j + 1]
    return known


def altitude(bright, sea, lines, there, metres):
    """The altitude of a picture whose light comes from the end of its columns. `lines`: the altitude of what is known, `there`: where
    something is; `metres`: along a pixel."""
    anchor = np.where(sea, SEA, np.where(there, LINE, 0)).astype(np.float32)
    level = np.where(sea, 0, lines).astype(np.float32) * anchor
    # in the dark and in the full light, and close by, it may be a cliff, steeper than the shade can say
    cliff = cv2.dilate((~sea & ((bright < DARK) | (bright > FULL))).astype(np.uint8), np.ones((CLIFF, CLIFF), np.uint8)) > 0
    edge = np.full(bright.shape[1], 2 * BESIDE, np.float32)
    edge[[0, -1]] = BESIDE
    out, across, steep = np.zeros(bright.shape, np.float32), np.zeros(bright.shape, np.float32), np.zeros(bright.shape, np.float32)
    for turn in range(TURNS):
        rise = towards_light(bright, across)
        # the step onto the land, or off it, is that of the land
        step = np.zeros_like(rise)
        step[:-1] = (np.where(sea[:-1], rise[1:], rise[:-1]) + np.where(sea[1:], rise[:-1], rise[1:])) / 2 * ~(sea[:-1] & sea[1:])
        # a cliff is worth what it says as long as the ground found there is not steeper still
        sure = np.where(cliff, np.where(np.abs(steep) >= np.abs(rise), FREE, SAYS_LITTLE if turn else FREE), 1).astype(np.float32)
        after = np.zeros_like(rise)
        after[:-1] = np.minimum(sure[:-1], sure[1:])
        pull = step * metres * after
        wanted, diagonal = level - pull, after + anchor + edge
        wanted[1:] += pull[:-1]
        diagonal[1:] += after[:-1]
        out = solve(diagonal, after, wanted, out)
        across = np.clip(np.gradient(cv2.GaussianBlur(out, (0, 0), SMOOTH), metres, axis=1), -STEEPEST, STEEPEST)
        steep = np.gradient(out, metres, axis=0)
    return np.maximum(np.where(sea, 0, out), 0).astype(np.float32)


def solve(diagonal, after, wanted, out):
    """The altitudes where each column agrees with the steps along it and, a little, with the two columns beside it: conjugate gradients,
    on columns that are solved by themselves."""
    def apart(z):
        total = diagonal * z
        total[:-1] -= after[:-1] * z[1:]
        total[1:] -= after[:-1] * z[:-1]
        total[:, 1:] -= BESIDE * z[:, :-1]
        total[:, :-1] -= BESIDE * z[:, 1:]
        return total
    left = wanted - apart(out)
    way = lines_of(diagonal, after, left)
    size = np.vdot(left, way)
    for _ in range(ROUNDS):
        pushed = apart(way)
        share = np.float32(size / max(np.vdot(way, pushed), 1e-30))
        out += share * way
        left -= share * pushed
        if share * max(way.max(), -way.min()) < ENOUGH_M:
            break
        better = lines_of(diagonal, after, left)
        size, before = np.vdot(left, better), size
        way = better + np.float32(size / before) * way
    return out


def turned(shape):
    """The way from a picture, north up, to one whose columns go from the south-east to the north-west, where the light is; and its size."""
    rows, columns = shape
    half = math.sqrt(0.5)
    side = int(math.ceil((rows + columns) * half)) + 2
    middle = np.array([columns / 2, rows / 2])
    way = np.array([[half, -half], [-half, -half]])
    return np.column_stack([way, np.array([side / 2, side / 2]) - way @ middle]), (side, side)


def island(ink, lines, there, metres):
    """The altitude of one picture of the shade, north up, with sea all around."""
    sea = cv2.morphologyEx((ink == 0).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    way, size = turned(ink.shape)

    def turn(values, outside, how=cv2.INTER_NEAREST):
        return cv2.warpAffine(values, way, size, flags=how, borderValue=outside)
    wet = turn(sea, 1) > 0
    rows, columns = (np.flatnonzero((~wet).any(axis)) for axis in (1, 0))
    if not len(rows):
        return np.zeros(ink.shape, np.float32)
    part = np.s_[max(0, rows[0] - AROUND):rows[-1] + AROUND, max(0, columns[0] - AROUND):columns[-1] + AROUND]
    flat = math.sin(math.radians(HEIGHT_DEG))
    bright = turn(np.where(sea > 0, flat, brightness(ink)).astype(np.float32), flat, cv2.INTER_LINEAR)
    found = np.zeros(wet.shape, np.float32)
    found[part] = altitude(bright[part], wet[part], turn(lines, 0)[part], turn(there, 0)[part] > 0, metres)
    out = cv2.warpAffine(found, way, ink.shape[::-1], flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
    out[sea > 0] = 0
    return out


def groups(places):
    """The tiles that touch each other, by groups: an island is in one of them."""
    left, out = set(places), []
    while left:
        group, new = set(), {left.pop()}
        while new:
            group |= new
            new = {(c + i, r + j) for c, r in new for i in (-1, 0, 1) for j in (-1, 0, 1)} & left
            left -= new
        out.append(group)
    return out


def real_lines(basemap, zoom, frame):
    """The contour lines of the world on a picture: the altitude, and where there is one. `frame`: its left, top, width and height."""
    left, top, width, height = frame
    metres, there = np.zeros((height, width), np.float32), np.zeros((height, width), np.uint8)
    ratio = 2.0 ** (zoom - basemap.zoom) * SIZE
    for column, row, tile in basemap.finest():
        corner = np.array([column, row]) * ratio - [left, top]
        if (corner < -ratio).any() or (corner > [width, height]).any():
            continue
        for said, lines in features(tile, LAYER):
            for line in lines:
                points = [np.round((line * ratio + corner) * 16).astype(np.int32)]
                cv2.polylines(metres, points, False, float(said[ALTITUDE]), 1, shift=4)
                cv2.polylines(there, points, False, 1, 1, shift=4)
    return metres, there


def relief(theatre, tiles, zoom, basemap):
    """The altitude of the cells of a theatre, NaN where there is no shade. `tiles`: the strength of the ink, by column and row."""
    grid, finer = GRIDS[theatre], SIZE / TILE
    out = np.full((grid.rows, grid.columns), np.nan, np.float32)
    for group in groups(tiles):
        columns, rows = zip(*group)
        left, top = min(columns) * SIZE - AROUND, min(rows) * SIZE - AROUND
        width, height = (max(columns) + 1) * SIZE + AROUND - left, (max(rows) + 1) * SIZE + AROUND - top
        ink = np.zeros((height, width), np.uint8)
        for column, row in group:
            ink[row * SIZE - top:][:SIZE, column * SIZE - left:][:SIZE, :SIZE] = tiles[column, row]
        middle = from_pixels(theatre, np.array([0, 1.0]) + (left + width / 2) / finer, np.zeros(2) + (top + height / 2) / finer, zoom)
        metres = float(np.hypot(*(middle[1] - middle[0]))) / finer
        lines, there = real_lines(basemap, zoom, (left, top, width, height))
        for x, y, high in KNOWN.get(theatre, ()):
            column, row = (finer * float(v) for v in to_pixels(theatre, x, y, zoom))
            for picture, value in ((lines, high), (there, 1)):
                cv2.circle(picture, (round(column - left), round(row - top)), RUNWAY, value, -1)
        found = island(ink, lines, there, metres)
        found = cv2.blur(found, (round(CELL_M / metres),) * 2)
        corners = from_pixels(theatre, np.array([left, left + width]) / finer, np.array([top + height, top]) / finer, zoom)
        (low_x, low_y), (high_x, high_y) = corners.min(0), corners.max(0)
        first = max(0, int((grid.north - high_x) // CELL_M)), max(0, int((low_y - grid.west) // CELL_M))
        last = min(grid.rows, int((grid.north - low_x) // CELL_M) + 1), min(grid.columns, int((high_y - grid.west) // CELL_M) + 1)
        rows, columns = np.mgrid[first[0]:last[0], first[1]:last[1]]
        x, y = to_pixels(theatre, grid.north - (rows + 0.5) * CELL_M, grid.west + (columns + 0.5) * CELL_M, zoom)
        here = cv2.remap(found, np.float32(finer * np.asarray(x) - left - 0.5), np.float32(finer * np.asarray(y) - top - 0.5),
                         cv2.INTER_LINEAR, borderValue=np.nan)
        old = out[first[0]:last[0], first[1]:last[1]]
        old[...] = np.fmax(old, here)
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', required=True, choices=GRIDS)
    p.add_argument('--shade', required=True, help='relief.pmtiles of a basemap')
    p.add_argument('--basemap', required=True, help='fond.pmtiles of the same, for its contour lines')
    p.add_argument('--sea', required=True, help='the cover of zoom 11, whole: where it says all water the altitude is 0')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    shade, tiles = Basemap(a.shade), {}
    for column, row, data in shade.finest():
        image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_UNCHANGED)
        if image.ndim == 3 and image.shape[2] == 4 and image[:, :, 3].any():
            tiles[column, row] = image[:, :, 3]
    metres = relief(a.theatre, tiles, shade.zoom, Basemap(a.basemap))
    metres[sea_cells(read_cover(a.sea)[0], GRIDS[a.theatre]) & ~(metres > 0)] = 0
    np.save(a.out, metres)


if __name__ == '__main__':
    main()
