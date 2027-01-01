"""The altitude of the ground every 500 m, to the nearest 10 m: enough to tell a height from a hollow, and to look far.

A number is the altitude in steps plus one, 0 where the relief is not known. Row by row, each is written as its difference with the
average of its western and northern neighbours, rounded down. --within says how good the altitudes are, when they were not read in the game
but on its map (drawn_relief.py): the page then says so.

    python3 altitude.py --elevation elevation.npy --source <where the tiles come from> [--within METRES] --out <sections>
"""
import numpy as np

from packing import varints
from theatres import CELL_M, GRIDS, grid_of, section_parser, write_section

EVERY = 5                   # cells of the elevation from one point to the next; the points are the middle ones
STEP_M = 10


def coarse(metres):
    """The altitudes kept, in steps plus one."""
    kept = metres[EVERY // 2::EVERY, EVERY // 2::EVERY]
    return np.where(np.isnan(kept), 0, np.round(np.nan_to_num(kept) / STEP_M) + 1).astype(np.int64)


def differences(steps):
    """What is written: each number less the average of its two neighbours."""
    west, north = np.zeros_like(steps), np.zeros_like(steps)
    west[:, 1:] = steps[:, :-1]
    north[1:] = steps[:-1]
    return steps - (west + north >> 1)


def main():
    p = section_parser(__doc__)
    p.add_argument('--elevation', required=True, help='the altitudes, from elevation.py')
    p.add_argument('--source', required=True, nargs='+', help='the name of the relief, for the header')
    p.add_argument('--within', type=int, metavar='METRES', help='how far off they usually are, when they come from the lines of the map')
    a = p.parse_args()
    grid = grid_of(a)
    steps = coarse(grid.part_of(GRIDS[a.theatre], np.load(a.elevation, mmap_mode='r')))
    meta = {'north': grid.north, 'west': grid.west, 'cellM': EVERY * CELL_M, 'rows': steps.shape[0], 'columns': steps.shape[1],
            'stepM': STEP_M, **({'withinM': a.within} if a.within else {})}
    write_section(a.out, 'altitude', varints(differences(steps)), meta, a.source)


if __name__ == '__main__':
    main()
