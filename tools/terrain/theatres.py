"""The grid of each theatre, and the arguments every section tool shares."""
import argparse
import json
import os
from dataclasses import dataclass

CELL_M = 100
BLOCK = 16                  # cells along a side of a block: a grid holds whole blocks


@dataclass(frozen=True)
class Grid:
    """Square cells of CELL_M metres; row 0 is the northern one, column 0 the western one. `finer`: how many cells of the ground there are
    along a side of one of them."""
    north: int
    west: int
    rows: int
    columns: int
    finer: int = 1

    @property
    def south(self):
        return self.north - self.rows * CELL_M

    @property
    def east(self):
        return self.west + self.columns * CELL_M

    def contains(self, x, y):
        """True on the map; takes numbers or arrays."""
        return (x > self.south) & (x <= self.north) & (y >= self.west) & (y < self.east)

    def window(self, south, north, west, east):
        """The part of the grid that covers a window, in whole blocks."""
        side = BLOCK * CELL_M
        top, bottom = max(0, (self.north - north) // side), min(self.rows // BLOCK, -(-(self.north - south) // side))
        left, right = max(0, (west - self.west) // side), min(self.columns // BLOCK, -(-(east - self.west) // side))
        return Grid(self.north - top * side, self.west + left * side, (bottom - top) * BLOCK, (right - left) * BLOCK,
                    self.finer)

    def part_of(self, whole, cells):
        """The cells of this grid, from an array over the whole theatre."""
        row, column = (whole.north - self.north) // CELL_M, (self.west - whole.west) // CELL_M
        return cells[row:row + self.rows, column:column + self.columns]


# The map without its margins. On Syria the relief climbs from sea level along the northern and southern edges: that skirt is left out.
# On Germany it is the part whose tiles go down to zoom 14; the rest of the rectangle is not known. On the Persian Gulf it holds every
# airfield, and the sea as far as the Gulf of Oman. On Nevada and Normandy it is the land within 120 km of an
# airfield. On the two Marianas, the islands that are built, from Guam to Pagan, and 100 km of sea around them: the clearings of a jungle are
# lost in cells of 100 m, and those of the ground have 25.
GRIDS = {
    'Caucasus': Grid(north=270400, west=-140800, rows=8400, columns=11568),
    'GermanyCW': Grid(north=212000, west=-1049600, rows=8544, columns=7984),
    'MarianaIslands': Grid(north=620800, west=-121600, rows=7360, columns=3216, finer=4),
    'MarianaIslandsWWII': Grid(north=620800, west=-121600, rows=7360, columns=3216, finer=4),
    'Nevada': Grid(north=-40000, west=-403200, rows=5952, columns=5952),
    'Normandy': Grid(north=268800, west=-190400, rows=4064, columns=4688),
    'PersianGulf': Grid(north=520000, west=-490000, rows=8512, columns=8320),
    'Syria': Grid(north=470000, west=-580000, rows=9504, columns=11984),
}


# the airfields that a map got after its tiles were made, by their DCS ids: the tiles show fields and houses there
UNSEEN = {'Normandy': range(83, 91)}
# Whose F10 tiles are drawn as flat_map.py says, and not as the shaded map of the game.
DRAWN_FLAT = {'Caucasus', 'MarianaIslands', 'MarianaIslandsWWII', 'Nevada', 'Normandy', 'PersianGulf'}


def section_parser(description):
    """The command line of a section tool: theatre, optional window, output directory."""
    p = argparse.ArgumentParser(description=description, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', default='Syria', choices=GRIDS)
    p.add_argument('--window', type=int, nargs=4, metavar=('SOUTH', 'NORTH', 'WEST', 'EAST'),
                   help='only a part of the theatre, in DCS metres (a test terrain)')
    p.add_argument('--out', required=True, help='the directory of the sections')
    return p


def grid_of(args):
    """The grid asked for on the command line."""
    grid = GRIDS[args.theatre]
    return grid.window(*args.window) if args.window else grid


def write_section(directory, name, data, meta, sources):
    """One section, as the assembler wants it: raw bytes, and what the header says of them."""
    os.makedirs(directory, exist_ok=True)
    with open(os.path.join(directory, name + '.raw'), 'wb') as f:
        f.write(data)
    with open(os.path.join(directory, name + '.json'), 'w', encoding='utf-8') as f:
        json.dump({'meta': meta, 'sources': sources}, f, ensure_ascii=False, indent=1, sort_keys=True)
    print(f'{name}: {len(data)} bytes')


def write_json_section(directory, name, value, sources):
    """A section small enough to be plain JSON."""
    write_section(directory, name, json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode(), {}, sources)
