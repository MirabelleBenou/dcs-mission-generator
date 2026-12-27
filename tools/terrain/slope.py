"""The slope of the ground, one class per 100 m cell.

The slope is measured over 200 m, from the cells on either side. A class is named by its upper limit, so that the terrain never
says that the ground is flatter than it is. Where the relief is not known, the slope is in the steepest class.

    python3 slope.py --elevation elevation.npy --source <where the tiles come from> --out <sections>
"""
import numpy as np

from packing import pack_grid
from theatres import CELL_M, GRIDS, grid_of, section_parser, write_section

STEPS_DEG = [3, 6, 10, 15, 25]


def slope_deg(metres):
    """The steepest slope at each cell, in degrees."""
    north, east = np.zeros_like(metres), np.zeros_like(metres)
    north[1:-1] = (metres[:-2] - metres[2:]) / (2 * CELL_M)
    east[:, 1:-1] = (metres[:, 2:] - metres[:, :-2]) / (2 * CELL_M)
    return np.degrees(np.arctan(np.hypot(north, east)))


def main():
    p = section_parser(__doc__)
    p.add_argument('--elevation', required=True, help='the altitudes, from elevation.py')
    p.add_argument('--source', required=True, help='the name of the relief, for the header')
    a = p.parse_args()
    grid = grid_of(a)
    slopes = grid.part_of(GRIDS[a.theatre], slope_deg(np.load(a.elevation)))
    data, meta = pack_grid(np.digitize(slopes, STEPS_DEG).astype(np.uint8), grid)
    write_section(a.out, 'slope', data, {**meta, 'stepsDeg': STEPS_DEG}, [a.source])


if __name__ == '__main__':
    main()
