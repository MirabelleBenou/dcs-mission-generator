"""The altitude of the ground every 100 m, from the contour lines that the F10 map draws: for a map whose relief was not read in the game.

The lines say how steep the ground is, and along what: 25 m from one to the next. They do not say their altitude, nor which side is the
higher. That comes from the contour lines of the real world, every 200 m, in a vector basemap of dcs-readyroom-basemaps (Copernicus), and
from the colour of the ground where the map has it change with the altitude (extract_contours.py). The altitude is the surface that fits
both best, worked out by squares that overlap.

    python3 drawn_relief.py --theatre Nevada --contours contours.npz --cover cover.npz --basemap <fond.pmtiles> \\
        [--sea sea.npz] [--airfields airfields.json] --out elevation.npy --steepness steepness.npy

The result is that of elevation.py. --steepness keeps what the number of lines alone says, in degrees: with slope.py --at-least, the ground
is never said flatter than that.

Against the relief of the game, on the Persian Gulf: 17 m off in the middle, 83 m for one place in ten.
"""
import argparse
import json

import cv2
import numpy as np

from basemap import Basemap, features
from ground import read_cover, sea_cells
from projection import from_pixels
from slope import unseen
from theatres import CELL_M, GRIDS

LAYER, ALTITUDE = 'courbes', 'alt'
BETWEEN_M = 25              # from a contour line to the next
SIDE, MARGIN = 2000, 250    # cells of a square, and of what it shares with the next
SCALES = (1.0, 2.0, 4.0, 8.0)   # cells: how far around the lines are counted, as far as it takes to have ENOUGH of them
ENOUGH = 2
STAND_M = 150               # around a stand: the cells of which the middle is so near are level
SEEN_M, LEAST_M = 400, 60   # metres of pixel rows in a cell, out of some 1,300: with fewer, the cell says nothing; the least that is
                            # counted around it, so that a line seen between two houses makes no mountain
REAL, OPEN_SEA, COLOUR, MOST = 1.5, 50, 2, 0.05     # what is worth a line of the real world, the sea, a change of colour; its most
AWAY = 4.0                  # cells: what was read on other tiles counts as far
TURNS = (3.0, 2.0, 1.5)     # cells: how smooth the surface is taken to tell which side is the higher, turn after turn
COARSEST, MANY, SOME = 24, 300, 40      # cells, and how many times the surface is worked at the coarsest scale and at each other


def blur(values, cells):
    return cv2.GaussianBlur(values, (0, 0), cells)


def half(values):
    return cv2.resize(values, ((values.shape[1] + 1) // 2, (values.shape[0] + 1) // 2), interpolation=cv2.INTER_AREA)


def surface(wanted, weight, east, south):
    """The surface nearest to some altitudes, each with its weight, and to the differences wanted from a cell to its neighbours."""
    rows, columns = wanted.shape
    if min(rows, columns) <= COARSEST:
        out = np.full(wanted.shape, np.float32((wanted * weight).sum() / max(float(weight.sum()), 1e-6)))
        turns = MANY
    else:
        less = half(weight)
        mean = np.where(less > 0, half(wanted * weight) / np.maximum(less, 1e-9), 0).astype(np.float32)
        out = cv2.resize(surface(mean, less * 4, half(east) * 2, half(south) * 2), (columns, rows), interpolation=cv2.INTER_LINEAR)
        turns = SOME
    for _ in range(turns):
        total = np.empty_like(out)
        total[:, :-1] = out[:, 1:] - east[:, :-1]
        total[:, -1] = out[:, -1]
        total[:, 1:] += out[:, :-1] + east[:, :-1]
        total[:, 0] += out[:, 0]
        total[:-1] += out[1:] - south[:-1]
        total[-1] += out[-1]
        total[1:] += out[:-1] + south[:-1]
        total[0] += out[0]
        out = (total + weight * wanted) / (4 + weight)
    return out


def rises(read):
    """How much the ground rises or falls from a cell to the next, east and south, without its sign; and its slope in degrees."""
    metres = read['metres']
    east, south = (read[name].astype(np.float32) for name in ('east', 'south'))
    out, steep = None, None
    left = np.ones(metres.shape, bool)
    for cells in SCALES:
        seen = np.maximum(blur(metres, cells), LEAST_M)
        by_east, by_south = blur(east, cells), blur(south, cells)
        now = [by_east / seen * BETWEEN_M * CELL_M, by_south / seen * BETWEEN_M * CELL_M]
        if out is None:
            out, steep = now, np.degrees(np.arctan(np.hypot(*now) / CELL_M))
        else:
            for kept, value in zip(out, now):
                kept[left] = value[left]
        # the lines met on the way across what is looked at
        left &= np.hypot(by_east, by_south) / seen * (3.5 * cells * CELL_M) < ENOUGH
    return out, np.where(metres > SEEN_M, steep, 0).astype(np.float32)


def relief(read, real, is_real, sea, lake):
    """The altitude of a square, from what was read on it and the contour lines of the real world. A lake is level."""
    (east, south), steep = rises(read)
    colour = np.minimum(read['weight'] / np.maximum(read['metres'], 1) * COLOUR, MOST).astype(np.float32)
    colour[read['metres'] < SEEN_M] = 0
    told = read['height'] / np.maximum(read['weight'], 1e-6)
    line = np.where(sea, OPEN_SEA, np.where(is_real, REAL, 0)).astype(np.float32)
    weight = line + colour
    wanted = np.where(weight > 0, (line * np.where(sea, 0, real) + colour * told) / np.maximum(weight, 1e-9), 0).astype(np.float32)
    nothing = np.zeros_like(wanted)
    out = surface(wanted, weight, nothing, nothing)
    for level in (sea, lake):
        east[level] = south[level] = steep[level] = 0
    for cells in TURNS:
        smooth = blur(out, cells)
        to_east, to_south = np.zeros_like(smooth), np.zeros_like(smooth)
        to_east[:, 1:-1] = (smooth[:, 2:] - smooth[:, :-2]) / 2
        to_south[1:-1] = (smooth[2:] - smooth[:-2]) / 2
        usual = 0.3 * np.hypot(to_east, to_south) + 0.3
        out = surface(wanted, weight, *(rise * np.tanh(3 * way / (rise / 2 + usual)) for rise, way in ((east, to_east), (south, to_south))))
    out[sea] = 0
    return np.maximum(out, 0), steep


def stand_cells(path, grid):
    """The cells around the stands of the airfields. What is drawn there has the colour of a line and is none: the numbers of the stands,
    the edges of the taxiways, the pads beside them."""
    with open(path, encoding='utf-8') as f:
        stands = [(s['x'], s['z']) for a in json.load(f)['airdromes'] for s in a['stands']]
    out, reach = np.zeros((grid.rows, grid.columns), bool), int(np.ceil(STAND_M / CELL_M)) + 1
    for x, y in stands:
        row, column = (grid.north - x) / CELL_M - 0.5, (y - grid.west) / CELL_M - 0.5
        rows, columns = np.ogrid[max(0, int(row) - reach):int(row) + reach + 2, max(0, int(column) - reach):int(column) + reach + 2]
        rows, columns = rows[rows[:, 0] < grid.rows], columns[:, columns[0] < grid.columns]
        out[rows, columns] |= np.hypot(rows - row, columns - column) * CELL_M <= STAND_M
    return out


def real_lines(path, theatre):
    """The contour lines of a basemap on the cells of a theatre: the altitude, and where there is one."""
    grid, basemap = GRIDS[theatre], Basemap(path)
    metres, there = np.zeros((grid.rows, grid.columns), np.float32), np.zeros((grid.rows, grid.columns), bool)
    for column, row, tile in basemap.finest():
        for said, lines in features(tile, LAYER):
            for line in lines:
                x, y = from_pixels(theatre, (column + line[:, 0]) * 256, (row + line[:, 1]) * 256, basemap.zoom).T
                places = np.stack([(y - grid.west) / CELL_M, (grid.north - x) / CELL_M], 1)
                low, high = np.floor(places.min(0)).astype(int) - 1, np.ceil(places.max(0)).astype(int) + 2
                low, high = np.maximum(low, 0), np.minimum(high, (grid.columns, grid.rows))
                if (low >= high).any():
                    continue
                on = np.zeros((high - low)[::-1], np.uint8)
                cv2.polylines(on, [np.round((places - low) * 16 - 8).astype(np.int32)], False, 1, 1, shift=4)
                part = np.s_[low[1]:high[1], low[0]:high[0]]
                metres[part][on > 0] = said[ALTITUDE]
                there[part] |= on > 0
    return metres, there


def whole(theatre, read, real, there, sea, lake, unknown):
    """The altitude of a theatre, NaN where there is no tile (`unknown`), and what the lines alone say of its slopes."""
    grid = GRIDS[theatre]
    out, steep = np.full((grid.rows, grid.columns), np.nan, np.float32), np.zeros((grid.rows, grid.columns), np.float32)
    for top in range(0, grid.rows, SIDE):
        for left in range(0, grid.columns, SIDE):
            first = max(0, top - MARGIN), max(0, left - MARGIN)
            part = np.s_[first[0]:top + SIDE + MARGIN, first[1]:left + SIDE + MARGIN]
            square = {name: values[part] for name, values in read.items()}
            if not square['metres'].any():
                continue
            metres, slopes = relief(square, real[part], there[part], sea[part], lake[part])
            metres[unknown[part] & ~sea[part]] = np.nan
            own = np.s_[top - first[0]:top - first[0] + SIDE, left - first[1]:left - first[1] + SIDE]
            out[top:top + SIDE, left:left + SIDE] = metres[own]
            steep[top:top + SIDE, left:left + SIDE] = slopes[own]
    return out, steep


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', required=True, choices=GRIDS)
    p.add_argument('--contours', required=True, help='what was read on the tiles, from extract_contours.py')
    p.add_argument('--cover', required=True, help='what was read on the same tiles, from extract_cover.py')
    p.add_argument('--basemap', required=True, help='a basemap with the contour lines of the real world')
    p.add_argument('--sea', help='the cover of zoom 11, whole: where it says all water the altitude is 0')
    p.add_argument('--airfields', help='the airfields, from extract_runways.py: their stands are on level ground')
    p.add_argument('--out', required=True)
    p.add_argument('--steepness', required=True)
    a = p.parse_args()
    grid = GRIDS[a.theatre]
    sea = sea_cells(read_cover(a.sea)[0], grid) if a.sea else np.zeros((grid.rows, grid.columns), bool)
    with np.load(a.contours) as f:
        read = {name: f[name] for name in f.files}
    lake, unknown = sea_cells(read_cover(a.cover)[0], grid), unseen(a.cover, grid) & (blur(read['metres'], AWAY) < 1)
    if a.airfields:
        level = stand_cells(a.airfields, grid)
        lake |= level
        read['east'][level] = read['south'][level] = 0
    metres, steep = whole(a.theatre, read, *real_lines(a.basemap, a.theatre), sea, lake, unknown)
    np.save(a.out, metres)
    np.save(a.steepness, steep)


if __name__ == '__main__':
    main()
