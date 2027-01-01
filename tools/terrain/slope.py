"""The slope of the ground, one class per 100 m cell.

The slope is measured over 200 m, from the cells on either side. A class is named by its upper limit, so that the terrain never
says that the ground is flatter than it is. Where the relief is not known, the slope is in the steepest class; with --cover, so it is
where the ground was not seen, and nothing is placed there. With --sea, the sea is flat, with or without relief. With --at-least, the
ground is never flatter than another measure says, that of drawn_relief.py.

    python3 slope.py --elevation elevation.npy --source <where the tiles come from> [--cover <cover.npz>] [--sea <cover.npz>] \
        [--at-least <steepness.npy>] --out <sections>
"""
import numpy as np

from ground import FINE, UNSEEN, read_cover, sea_cells
from packing import pack_grid
from stands import stand_cells
from theatres import CELL_M, GRIDS, grid_of, section_parser, write_section

STEPS_DEG = [3, 6, 10, 15, 25]


def slope_deg(metres):
    """The steepest slope at each cell, in degrees; NaN where the relief is not known."""
    slopes = np.degrees(np.arctan(np.hypot(*np.gradient(metres, CELL_M))))
    slopes[np.isnan(metres)] = np.nan
    return slopes


def unseen(path, grid):
    """The cells of the grid without any tile, from a cover."""
    (cover, north, west), _ = read_cover(path)
    seen = (cover != UNSEEN).reshape(cover.shape[0] // FINE, FINE, cover.shape[1] // FINE, FINE).any((1, 3))
    out = np.ones((grid.rows, grid.columns), bool)
    top, left = (grid.north - north) // CELL_M, (west - grid.west) // CELL_M
    rows, columns = slice(max(0, top), top + seen.shape[0]), slice(max(0, left), left + seen.shape[1])
    part = seen[max(0, -top):, max(0, -left):][:grid.rows - rows.start, :grid.columns - columns.start]
    out[rows, columns] = ~part
    return out


def main():
    p = section_parser(__doc__)
    p.add_argument('--elevation', required=True, help='the altitudes, from elevation.py')
    p.add_argument('--source', required=True, nargs='+', help='the name of the relief, for the header')
    p.add_argument('--cover', nargs='*', help='what was read on the tiles of the map, from extract_cover.py')
    p.add_argument('--sea', help='the cover of zoom 11, whole: a cell that it says wholly under water has no slope')
    p.add_argument('--airfields', help='the airfields, from extract_runways.py: their stands are on level ground')
    p.add_argument('--at-least', help='the slopes in degrees by another measure, for the whole theatre')
    a = p.parse_args()
    grid = grid_of(a)
    slopes = grid.part_of(GRIDS[a.theatre], slope_deg(np.load(a.elevation)))
    if a.at_least:
        slopes = np.maximum(slopes, grid.part_of(GRIDS[a.theatre], np.load(a.at_least)))
    if a.cover:
        slopes = np.where(np.logical_and.reduce([unseen(path, grid) for path in a.cover]), np.nan, slopes)
    if a.sea:
        slopes = np.where(sea_cells(read_cover(a.sea)[0], grid), 0, slopes)
    if a.airfields:
        slopes[stand_cells(a.airfields, grid)] = 0
    data, meta = pack_grid(np.digitize(slopes, STEPS_DEG).astype(np.uint8), grid)
    write_section(a.out, 'slope', data, {**meta, 'stepsDeg': STEPS_DEG}, a.source)


if __name__ == '__main__':
    main()
