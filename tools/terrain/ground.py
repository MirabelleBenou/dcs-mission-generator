"""The ground, one class per 100 m cell, or finer on the theatres that say so.

The layers are drawn on 25 m cells, strongest class last: forest, town, water, airfield; an edition may lack some. Inside the zones of the
F10 tiles, what was read there completes them. A 100 m cell is free when three quarters of it is; otherwise it takes the class that covers
most of it. A cell that holds a building or a taxiway is never free.

    python3 ground.py --layers <edition> --airfields <Syria.json> --taxiways <AirfieldsTaxiways> --buildings <buildings.npz> \\
        --cover <cover.npz>... --out <sections>
"""
import json

import cv2
import numpy as np

from layers import edges_of, edition_of, polygon_edges
from lines import distances, sample
from packing import pack_grid
from taxiways import read_taxiways
from theatres import CELL_M, grid_of, section_parser, write_section

CLASSES = ['free', 'water', 'forest', 'town', 'airfield']
FREE, WATER, FOREST, TOWN, AIRFIELD = range(5)
UNSEEN = 255                # in what is read on the tiles: no tile there
FINE = 4                    # fine cells along a side of a cell
FREE_SHARE = 0.75
AIRFIELD_SHARE = 0.25
RUNWAY_MARGIN_M = 150
STAND_RADIUS_M = 75
CENTRE_RADIUS_M = 100
TAXIWAY_MARGIN_M = 10
BAND = 400                  # rows of cells worked at a time
MANY = 10000                # buildings worked at a time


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


def cells_of(points, grid):
    """The cells of the ground that hold at least one of the points."""
    size, shape = CELL_M / grid.finer, (grid.rows * grid.finer, grid.columns * grid.finer)
    row = np.floor((grid.north - points[:, 0]) / size).astype(int)
    column = np.floor((points[:, 1] - grid.west) / size).astype(int)
    on_map = (row >= 0) & (row < shape[0]) & (column >= 0) & (column < shape[1])
    cells = np.zeros(shape, bool)
    cells[row[on_map], column[on_map]] = True
    return cells


def building_points(buildings):
    """Points 5 m apart or less over the footprint of the buildings."""
    x, y, length, width, heading = buildings.T.astype(float)
    heading = np.radians(heading)
    u, v = (g.ravel()[:, None] for g in np.meshgrid(np.linspace(-0.5, 0.5, 51), np.linspace(-0.5, 0.5, 51)))
    return np.stack([(x + u * length * np.cos(heading) - v * width * np.sin(heading)).ravel(),
                     (y + u * length * np.sin(heading) + v * width * np.cos(heading)).ravel()], 1)


def taxiway_points(taxiways):
    """Points 10 m apart or less over the taxiways and TAXIWAY_MARGIN_M on each side."""
    out = []
    for line, width in taxiways:
        points, along = sample(line, 10)
        marks = distances(line)
        side = np.clip(np.searchsorted(marks, along, 'right') - 1, 0, len(line) - 2)
        way = (line[side + 1] - line[side]) / np.maximum(marks[side + 1] - marks[side], 1e-9)[:, None]
        reach = width / 2 + TAXIWAY_MARGIN_M
        for offset in np.linspace(-reach, reach, int(np.ceil(reach / 5)) + 1):
            out.append(points + offset * np.stack([-way[:, 1], way[:, 0]], 1))
    return np.concatenate(out) if out else np.zeros((0, 2))


def add_cover(fine, grid, first_row, cover):
    """Where the layers say nothing, takes what was read on the tiles; `first_row` counts the fine rows above the band."""
    drawn, north, west = cover
    size = CELL_M // FINE
    top, left = (north - grid.north) // size + first_row, (grid.west - west) // size
    rows = slice(max(0, -top), min(fine.shape[0], drawn.shape[0] - top))
    columns = slice(max(0, -left), min(fine.shape[1], drawn.shape[1] - left))
    if rows.start >= rows.stop or columns.start >= columns.stop:
        return
    under = fine[rows, columns]
    seen = drawn[rows.start + top:rows.stop + top, columns.start + left:columns.stop + left]
    np.copyto(under, seen, where=(under == FREE) & (seen != FREE) & (seen != UNSEEN))


def classify(fine, free_share=FREE_SHARE, side=FINE):
    """The class of each cell from the classes of its fine cells, `side` along a side."""
    rows, columns = fine.shape[0] // side, fine.shape[1] // side
    whole = side * side
    shares = np.stack([(fine == c).reshape(rows, side, columns, side).sum((1, 3), dtype=np.uint8) for c in range(5)])
    taken = np.argmax(shares[1:], 0).astype(np.uint8) + 1
    out = np.where(shares[FREE] >= free_share * whole, FREE, taken).astype(np.uint8)
    out[shares[AIRFIELD] >= AIRFIELD_SHARE * whole] = AIRFIELD
    return out


def far_from(airfields, grid, metres):
    """The cells further than this from all the airfields: what has the colour of the concrete there is a rock, or a dry lake."""
    out = np.ones((grid.rows, grid.columns), bool)
    x = (grid.north - (np.arange(grid.rows) + 0.5) * CELL_M)[:, None]
    y = (grid.west + (np.arange(grid.columns) + 0.5) * CELL_M)[None]
    for a in airfields:
        out &= np.hypot(x - a['x'], y - a['z']) > metres
    return out


def sea_cells(cover, grid, finer=1):
    """The cells of the grid, or so many times finer ones, that a cover says wholly under water; it is that of zoom 11, not cut by
    --besides."""
    out, side = np.empty((grid.rows * finer, grid.columns * finer), bool), FINE // finer
    for row in range(0, grid.rows, BAND):
        rows = min(BAND, grid.rows - row)
        fine = np.zeros((rows * FINE, grid.columns * FINE), np.uint8)
        add_cover(fine, grid, row * FINE, cover)
        out[row * finer:(row + rows) * finer] = (fine == WATER).reshape(rows * finer, side, grid.columns * finer, side).all((1, 3))
    return out


def unseen_cells(cover, grid):
    """How many fine cells of the grid no tile of a cover shows: what nobody has read is not bare ground."""
    drawn, north, west = cover
    top, left = (north - grid.north) * FINE // CELL_M, (grid.west - west) * FINE // CELL_M
    rows = slice(max(0, top), max(0, top + grid.rows * FINE))
    columns = slice(max(0, left), max(0, left + grid.columns * FINE))
    seen = sum(np.count_nonzero(drawn[rows][first:first + BAND, columns] != UNSEEN) for first in range(0, grid.rows * FINE, BAND))
    return grid.rows * grid.columns * FINE ** 2 - seen


def ground(theatre, grid, layers, airfields, taxiways, buildings, covers, free_share=FREE_SHARE, sea=None, concrete_m=None):
    """The class of every cell of the grid; `sea`, the cells that are wholly under water, from sea_cells; `concrete_m`, how far from an
    airfield what has the colour of the concrete is some."""
    drawn = [(FOREST, polygon_edges(layers, 'forets', theatre)), (TOWN, polygon_edges(layers, 'agglomerations', theatre)),
             (WATER, polygon_edges(layers, 'eau', theatre))]
    fields = airfield_edges(airfields)
    far = far_from(airfields, grid, concrete_m) if concrete_m else None
    finer = grid.finer
    out = np.empty((grid.rows * finer, grid.columns * finer), np.uint8)
    for row in range(0, grid.rows, BAND):
        rows = min(BAND, grid.rows - row)
        fine = np.zeros((rows * FINE, grid.columns * FINE), np.uint8)
        for value, edges in drawn:
            fine[fill(edges, grid, row * FINE, rows * FINE)] = value
        for cover in covers:
            add_cover(fine, grid, row * FINE, cover)
        if far is not None:
            fine[(fine == AIRFIELD) & np.kron(far[row:row + rows], np.ones((FINE, FINE), bool))] = FREE
        fine[fill(fields, grid, row * FINE, rows * FINE)] = AIRFIELD
        out[row * finer:(row + rows) * finer] = classify(fine, free_share, FINE // finer)
    for first in range(0, len(buildings), MANY):
        out[cells_of(building_points(buildings[first:first + MANY]), grid) & (out == FREE)] = TOWN
    out[cells_of(taxiway_points(taxiways), grid)] = AIRFIELD
    if sea is not None:
        out[sea & (out == FREE)] = WATER
    return out


def without_words(drawn):
    """The names that the map writes on the sea have the colour of the concrete: with no land within 500 m, it is one of them."""
    far = 500 // (CELL_M // FINE)
    for first in range(0, len(drawn), 10 * BAND):
        top = max(0, first - far)
        part = drawn[top:first + 10 * BAND + far]
        concrete = part == AIRFIELD
        if concrete.any():
            land = np.uint8((part == FREE) | (part == FOREST) | (part == TOWN))
            part[concrete & (cv2.dilate(land, np.ones((2 * far + 1,) * 2, np.uint8)) == 0)] = WATER
    return drawn


def read_cover(path):
    with np.load(path) as f:
        return (without_words(f['cover']), int(f['north']), int(f['west'])), str(f['source'])


def main():
    p = section_parser(__doc__)
    p.add_argument('--layers', required=True, help='an edition of the map layers')
    p.add_argument('--airfields', required=True, help='the airfields read in the game, dcs-airfields-v1')
    p.add_argument('--taxiways', help='the directory of the .rn5 files of the theatre; without it, only the concrete drawn on the tiles')
    p.add_argument('--buildings', required=True, help='the buildings, from extract_buildings.py')
    p.add_argument('--cover', nargs='*', default=[], help='the woods and the villages of the tiles, one a zone, from extract_cover.py')
    p.add_argument('--sea', help='the cover of zoom 11, whole: no cell that it says wholly under water is left free')
    p.add_argument('--free-share', type=float, default=FREE_SHARE, help='share of a cell that must be bare for it to be free')
    p.add_argument('--concrete-within', type=int, metavar='METRES',
                   help='further from all the airfields, what has the colour of the concrete is bare ground')
    a = p.parse_args()
    with open(a.airfields, encoding='utf-8') as f:
        airfields = json.load(f)
    # the sea cover is as large as the theatre: only its cells are kept, before the other covers are read
    sea = sea_cells(read_cover(a.sea)[0], grid_of(a), grid_of(a).finer) if a.sea else None
    covers = [read_cover(path) for path in a.cover]
    cells = ground(a.theatre, grid_of(a), a.layers, airfields['airdromes'], read_taxiways(a.taxiways) if a.taxiways else [],
                   np.load(a.buildings)['buildings'], [cover for cover, _ in covers], a.free_share, sea, a.concrete_within)
    data, meta = pack_grid(cells, grid_of(a))
    sources = [edition_of(a.layers), airfields['source'], *(['DCS World taxiway files (.rn5)'] if a.taxiways else []),
               *dict.fromkeys(s for _, s in covers)]
    write_section(a.out, 'ground', data, {**meta, 'classes': CLASSES}, sources)


if __name__ == '__main__':
    main()
