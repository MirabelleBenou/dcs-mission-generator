"""The ground, one class per 100 m cell.

The layers are drawn on 25 m cells, strongest class last: forest, town, water, airfield. A 100 m cell is free when three
quarters of it is; otherwise it takes the class that covers most of it. A cell that holds a building is never free: the
layers miss many villages that the map draws, and the buildings read on the map tiles say where they are. Where the relief is not
known, only water is kept: the rest is outside.

    python3 ground.py --layers <edition> --airfields <Syria.json> --buildings <buildings.npz> \
        --elevation elevation.npy --out <sections>
"""
import json

import numpy as np

from layers import edges_of, edition_of, polygon_edges
from packing import pack_grid
from theatres import CELL_M, GRIDS, grid_of, section_parser, write_section

CLASSES = ['free', 'water', 'forest', 'town', 'airfield', 'outside']
FREE, WATER, FOREST, TOWN, AIRFIELD, OUTSIDE = range(6)
FINE = 4                    # fine cells along a side of a cell
FREE_SHARE = 0.75
AIRFIELD_SHARE = 0.25
RUNWAY_MARGIN_M = 150
STAND_RADIUS_M = 75
CENTRE_RADIUS_M = 100
BAND = 400                  # rows of cells worked at a time


def fill(edges, grid, first_row, rows):
    """The fine cells whose centre lies in a polygon (even-odd rule, polygon by polygon), for a band of fine rows."""
    size = CELL_M / FINE
    columns = grid.columns * FINE
    ra = (grid.north - edges.x0) / size - first_row
    rb = (grid.north - edges.x1) / size - first_row
    ca = (edges.y0 - grid.west) / size
    cb = (edges.y1 - grid.west) / size
    low = np.maximum(np.ceil(np.minimum(ra, rb) - 0.5), 0).astype(np.int64)
    high = np.minimum(np.ceil(np.maximum(ra, rb) - 0.5) - 1, rows - 1).astype(np.int64)
    kept = np.flatnonzero(high >= low)
    if not len(kept):
        return np.zeros((rows, columns), bool)
    count = high[kept] - low[kept] + 1
    side = np.repeat(kept, count)
    row = np.repeat(low[kept] - np.cumsum(count) + count, count) + np.arange(count.sum())
    at = ca[side] + (row + 0.5 - ra[side]) / (rb[side] - ra[side]) * (cb[side] - ca[side])
    order = np.lexsort((at, row, edges.polygon[side]))
    row = row[order]
    at = np.clip(np.ceil(at[order] - 0.5), 0, columns).astype(np.int64)
    marks = np.zeros(rows * (columns + 1), np.int16)
    np.add.at(marks, row[0::2] * (columns + 1) + at[0::2], 1)
    np.add.at(marks, row[1::2] * (columns + 1) + at[1::2], -1)
    return np.cumsum(marks.reshape(rows, columns + 1), 1, dtype=np.int16)[:, :columns] > 0


def disc(x, y, radius):
    """A circle as a closed ring."""
    a = np.linspace(0, 2 * np.pi, 33)
    a[-1] = 0
    return np.stack([x + radius * np.cos(a), y + radius * np.sin(a)], 1)


def rectangle(x, y, heading, length, width):
    """A rectangle as a closed ring; the heading is in radians, clockwise from north."""
    along = np.array([np.cos(heading), np.sin(heading)]) * length / 2
    across = np.array([-np.sin(heading), np.cos(heading)]) * width / 2
    return np.array([x, y]) + np.array([along + across, along - across, -along - across, -along + across, along + across])


def airfield_edges(airfields):
    """The ground of the airfields: runways with a margin, a circle round each stand and round the reference point."""
    rings = []
    for a in airfields:
        rings.append(disc(a['x'], a['z'], CENTRE_RADIUS_M))
        rings += [disc(s['x'], s['z'], STAND_RADIUS_M) for s in a['stands']]
        rings += [rectangle(r['x'], r['z'], -r['course'], r['length'] + 2 * RUNWAY_MARGIN_M, r['width'] + 2 * RUNWAY_MARGIN_M)
                  for r in a['runway_geometry']]
    return edges_of(rings, range(len(rings)))


def building_cells(buildings, grid):
    """The cells a building stands on, sampled every 5 m or less over its footprint."""
    cells = np.zeros((grid.rows, grid.columns), bool)
    x, y, length, width, heading = buildings.T.astype(float)
    heading = np.radians(heading)
    for u in np.linspace(-0.5, 0.5, 51):
        for v in np.linspace(-0.5, 0.5, 51):
            px = x + u * length * np.cos(heading) - v * width * np.sin(heading)
            py = y + u * length * np.sin(heading) + v * width * np.cos(heading)
            row = np.floor((grid.north - px) / CELL_M).astype(int)
            column = np.floor((py - grid.west) / CELL_M).astype(int)
            inside = (row >= 0) & (row < grid.rows) & (column >= 0) & (column < grid.columns)
            cells[row[inside], column[inside]] = True
    return cells


def classify(fine):
    """The class of each cell from the classes of its fine cells."""
    rows, columns = fine.shape[0] // FINE, fine.shape[1] // FINE
    whole = FINE * FINE
    shares = np.stack([(fine == c).reshape(rows, FINE, columns, FINE).sum((1, 3), dtype=np.uint8) for c in range(5)])
    taken = np.argmax(shares[1:], 0).astype(np.uint8) + 1
    out = np.where(shares[FREE] >= FREE_SHARE * whole, FREE, taken).astype(np.uint8)
    out[shares[AIRFIELD] >= AIRFIELD_SHARE * whole] = AIRFIELD
    return out


def ground(theatre, grid, layers, airfields, buildings, known):
    """The class of every cell of the grid; `known` says where the relief is known."""
    drawn = [(FOREST, polygon_edges(layers, 'forets', theatre)), (TOWN, polygon_edges(layers, 'agglomerations', theatre)),
             (WATER, polygon_edges(layers, 'eau', theatre)), (AIRFIELD, airfield_edges(airfields))]
    out = np.empty((grid.rows, grid.columns), np.uint8)
    for row in range(0, grid.rows, BAND):
        rows = min(BAND, grid.rows - row)
        fine = np.zeros((rows * FINE, grid.columns * FINE), np.uint8)
        for value, edges in drawn:
            fine[fill(edges, grid, row * FINE, rows * FINE)] = value
        out[row:row + rows] = classify(fine)
    out[building_cells(buildings, grid) & (out == FREE)] = TOWN
    out[~known & (out != WATER)] = OUTSIDE
    return out


def main():
    p = section_parser(__doc__)
    p.add_argument('--layers', required=True, help='an edition of the map layers')
    p.add_argument('--airfields', required=True, help='the airfields read in the game, dcs-airfields-v1')
    p.add_argument('--buildings', required=True, help='the buildings, from extract_buildings.py')
    p.add_argument('--elevation', required=True, help='the altitudes, from elevation.py')
    a = p.parse_args()
    grid = grid_of(a)
    known = ~np.isnan(grid.part_of(GRIDS[a.theatre], np.load(a.elevation, mmap_mode='r')))
    with open(a.airfields, encoding='utf-8') as f:
        airfields = json.load(f)
    cells = ground(a.theatre, grid, a.layers, airfields['airdromes'], np.load(a.buildings)['buildings'], known)
    data, meta = pack_grid(cells, grid)
    write_section(a.out, 'ground', data, {**meta, 'classes': CLASSES}, [edition_of(a.layers), airfields['source']])


if __name__ == '__main__':
    main()
