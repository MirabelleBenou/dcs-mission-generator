"""The level ground around the stands of the airfields."""
import json

import numpy as np

from theatres import CELL_M

STAND_M = 150               # the cells of which the middle is so near a stand are level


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
