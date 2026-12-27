"""Map tiles kept in a directory as <zoom>_<column>_<row>.png, 256 pixels a side."""
import os
import re
from dataclasses import dataclass

import cv2
import numpy as np

from projection import from_pixels

TILE = 256


@dataclass(frozen=True)
class Frame:
    """The rectangle of tiles that holds a whole directory; pixels are counted from its north-west corner."""
    zoom: int
    left: int
    top: int
    across: int
    down: int

    @property
    def shape(self):
        return self.down * TILE, self.across * TILE

    def to_metres(self, theatre, pixels):
        """The centres of some pixels, an array (n, 2) of column, row, in DCS metres."""
        return from_pixels(theatre, self.left * TILE + pixels[:, 0] + 0.5, self.top * TILE + pixels[:, 1] + 0.5, self.zoom)

    def outline(self, theatre):
        """The edge of the rectangle in DCS metres, with points along the two long sides, which are not straight there."""
        columns = np.linspace(self.left, self.left + self.across, 9) * TILE
        top, bottom = np.full(9, self.top * TILE), np.full(9, (self.top + self.down) * TILE)
        return np.vstack([from_pixels(theatre, columns, top, self.zoom), from_pixels(theatre, columns[::-1], bottom, self.zoom)])


def open_tiles(directory, zoom):
    """The frame of the tiles of a zoom, and what yields each of them: (first row, first column, image as stored)."""
    names = [re.fullmatch(rf'{zoom}_(\d+)_(\d+)\.png', n) for n in os.listdir(directory)]
    places = sorted((int(m[1]), int(m[2]), m[0]) for m in names if m)
    left, top = min(p[0] for p in places), min(p[1] for p in places)
    frame = Frame(zoom, left, top, max(p[0] for p in places) - left + 1, max(p[1] for p in places) - top + 1)

    def images():
        for column, row, name in places:
            image = cv2.imread(os.path.join(directory, name), cv2.IMREAD_UNCHANGED)
            if image is not None:
                yield (row - top) * TILE, (column - left) * TILE, image

    return frame, images()
