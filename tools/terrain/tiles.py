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
    """A rectangle of tiles; pixels are counted from its north-west corner."""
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


@dataclass(frozen=True)
class Square:
    """Some tiles worked together: `frame` holds one tile more than its own on each side, so that nothing is cut at the edge."""
    tiles: 'Tiles'
    frame: Frame
    own: Frame

    @property
    def offset(self):
        """Where its frame starts in that of the whole, in pixels: column, row."""
        return np.array([self.frame.left - self.tiles.frame.left, self.frame.top - self.tiles.frame.top]) * TILE

    def images(self):
        """Yields (first row, first column, image as stored) for each tile of the frame."""
        return self.tiles.images(self.frame)

    def owns(self, pixels):
        """Which pixels, columns and rows of the frame, are its own."""
        low = np.array([self.own.left - self.frame.left, self.own.top - self.frame.top]) * TILE
        return ((pixels >= low) & (pixels < low + np.array(self.own.shape[::-1]))).all(1)


class Tiles:
    """All the tiles of a zoom in a directory; `flat`, the drawing of flat_map.py that they follow, if they do."""

    def __init__(self, directory, zoom, flat=None):
        names = [re.fullmatch(rf'{zoom}_(\d+)_(\d+)\.png', n) for n in os.listdir(directory)]
        self.names = {(int(m[1]), int(m[2])): m[0] for m in names if m}
        self.directory, self.flat = directory, flat
        columns, rows = np.array(sorted(self.names)).T
        self.frame = Frame(zoom, int(columns.min()), int(rows.min()), int(np.ptp(columns)) + 1, int(np.ptp(rows)) + 1)

    def images(self, frame):
        """Yields (first row, first column, image as stored) for each tile that is there."""
        for column in range(frame.left, frame.left + frame.across):
            for row in range(frame.top, frame.top + frame.down):
                name = self.names.get((column, row))
                image = cv2.imread(os.path.join(self.directory, name), cv2.IMREAD_UNCHANGED) if name else None
                if image is not None:
                    yield (row - frame.top) * TILE, (column - frame.left) * TILE, image

    def squares(self, side):
        """Cuts the whole in squares of `side` tiles, those that hold none left out. When one is enough, it has no margin."""
        whole = self.frame
        margin = int(max(whole.across, whole.down) > side)
        for left in range(whole.left, whole.left + whole.across, side):
            for top in range(whole.top, whole.top + whole.down, side):
                own = Frame(whole.zoom, left, top, min(side, whole.left + whole.across - left), min(side, whole.top + whole.down - top))
                if any((c, r) in self.names for c in range(left, left + own.across) for r in range(top, top + own.down)):
                    yield Square(self, Frame(own.zoom, left - margin, top - margin, own.across + 2 * margin, own.down + 2 * margin), own)

    def outline(self, theatre):
        """The edge of the part of the map that has tiles, in DCS metres. Its largest piece, when there are several."""
        return self.outlines(theatre)[0]

    def outlines(self, theatre, least=None):
        """The edge of each piece of the map that has at least so many tiles, the largest first; without a number, only the largest."""
        there = np.zeros((self.frame.down + 2, self.frame.across + 2), np.uint8)
        for column, row in self.names:
            there[row - self.frame.top + 1, column - self.frame.left + 1] = 1
        if there.sum() == self.frame.down * self.frame.across:
            return [self.frame.outline(theatre)]
        # four pixels a tile, so that the line that goes through the middle of the pixels falls next to the corners of the tiles
        found, _ = cv2.findContours(np.kron(there, np.ones((4, 4), np.uint8)), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        found = sorted(found, key=cv2.contourArea, reverse=True)
        found = found[:1] + [ring for ring in found[1:] if least and pixels_in(ring) >= least * 16]
        return [self._corners(theatre, ring[:, 0]) for ring in found]

    def _corners(self, theatre, ring):
        """A ring of quarters of tiles, in DCS metres."""
        corners = np.round(ring / 4).astype(int) - 1 + [self.frame.left, self.frame.top]
        kept = np.any(corners != np.roll(corners, 1, 0), 1)
        return from_pixels(theatre, *(corners[kept].T * TILE), self.frame.zoom)


def pixels_in(ring):
    """How many pixels a contour holds, its own among them."""
    return cv2.contourArea(ring) + cv2.arcLength(ring, True) / 2 + 1


def drawn(image):
    """Which pixels of a tile are on the map: beyond its edge they are transparent."""
    return image[:, :, 3] > 0 if image.shape[2] == 4 else np.ones(image.shape[:2], bool)


def open_tiles(directory, zoom):
    """The frame of the tiles of a zoom, and what yields each of them: (first row, first column, image as stored)."""
    tiles = Tiles(directory, zoom)
    return tiles.frame, tiles.images(tiles.frame)
