"""The roads and the railways of the F10 map tiles as one-pixel lines."""
import cv2
import numpy as np
from skimage.morphology import skeletonize

from tiles import TILE, drawn

BLOCK = 2048
MARGIN = 24
AROUND = 11                 # side of the square in which a road covers little
SURE, LIKELY = 1, 2
SYMBOL_EDGE = np.ones((5, 5), np.uint8)
# Blue, green, red: the long bridges and the viaducts. The first is also the concrete of the airfields, the last the grey of the buildings.
DECKS = [(126, 150, 150), (106, 149, 169), (51, 75, 77)]
WIDEST_DECK = 13


def read(pixels, points):
    """The values of an image at some points, 0 outside."""
    column, row = np.round(points).astype(int).T
    inside = (column >= 0) & (row >= 0) & (column < pixels.shape[1]) & (row < pixels.shape[0])
    out = np.zeros(len(points), pixels.dtype)
    out[inside] = pixels[row[inside], column[inside]]
    return out


def road_colours(image):
    """Marks the pixels that are surely a road (red, or red darkened by the relief), and those that are likely one."""
    s = image.astype(np.int16)
    blue, green, red = s[:, :, 0], s[:, :, 1], s[:, :, 2]
    sure = ((red > 85) & (green * 100 < red * 60) & (blue * 100 < red * 32)
            | (red >= 44) & (blue * 100 <= green * 19) & (red * 100 >= green * 113))
    likely = ((red >= 36) & (blue * 100 <= green * 25) & (red * 100 >= green * 108)
              | (red > 85) & (green * 100 < red * 63) & (blue * 100 < red * 33))
    # the red cross in a ring that marks a hospital is of a purer red
    symbol = cv2.dilate(((red > 215) & (green < 60) & (blue < 60)).astype(np.uint8), SYMBOL_EDGE)
    return (sure * np.uint8(SURE) | likely * np.uint8(LIKELY)) * (symbol == 0)


def deck_mask(square):
    """The ribbons of the colour of the bridges; the aprons and the runways are too wide."""
    found = np.zeros(square.frame.shape, np.uint8)
    for y, x, image in square.images():
        colours = image[:, :, :3].astype(np.int16)
        found[y:y + TILE, x:x + TILE] = np.any([np.abs(colours - deck).max(2) <= 12 for deck in DECKS], 0)
    found = cv2.morphologyEx(found, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    return found & ~cv2.morphologyEx(found, cv2.MORPH_OPEN, np.ones((WIDEST_DECK, WIDEST_DECK), np.uint8)) & 1


def brightness(image):
    s = image.astype(np.uint16)
    return (2 * s[:, :, 1] + s[:, :, 2] + s[:, :, 0] >> 2).astype(np.uint8)


def rail_mask(square):
    """The black lines, those of a double track or of a yard run together."""
    black = np.zeros(square.frame.shape, np.uint8)
    for y, x, image in square.images():
        black[y:y + TILE, x:x + TILE] = (image[:, :, :3].max(2) < 45) & drawn(image)
    return cv2.morphologyEx(black, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))


def read_roads(frame, images, colours=road_colours):
    """The marks and the brightness of the whole frame."""
    marks, light = np.zeros(frame.shape, np.uint8), np.zeros(frame.shape, np.uint8)
    for y, x, image in images:
        marks[y:y + TILE, x:x + TILE] = colours(image)
        light[y:y + TILE, x:x + TILE] = brightness(image)
    return marks, light


def thin_only(mask, most):
    """Leaves out what covers more than `most` pixels of the square around: a road is a line, not a surface."""
    mask[cv2.boxFilter(mask, cv2.CV_16U, (AROUND, AROUND), normalize=False) > most] = 0
    return mask


def road_mask(marks):
    """The sure pixels, and the likely ones that touch them through others."""
    sure = thin_only((marks & SURE > 0).astype(np.uint8), 66)
    either = thin_only((marks & LIKELY > 0).astype(np.uint8), 42) | sure
    count, label = cv2.connectedComponents(either, connectivity=8)
    kept = np.zeros(count, bool)
    kept[np.unique(label[sure > 0])] = True
    kept[0] = False
    return cv2.morphologyEx(kept[label].astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))


def skeleton(mask):
    """The middle line of the roads, one pixel wide, worked by blocks that overlap."""
    height, width = mask.shape
    out = np.zeros_like(mask)
    for y in range(0, height, BLOCK):
        for x in range(0, width, BLOCK):
            top, left = max(0, y - MARGIN), max(0, x - MARGIN)
            part = mask[top:min(height, y + BLOCK + MARGIN), left:min(width, x + BLOCK + MARGIN)]
            if part.any():
                h, w = min(BLOCK, height - y), min(BLOCK, width - x)
                out[y:y + h, x:x + w] = skeletonize(part > 0)[y - top:y - top + h, x - left:x - left + w]
    return out


# Neighbours of a pixel, the straight ones first; the opposite of direction k is OPPOSITE[k].
STEPS = [(1, 0), (0, 1), (-1, 0), (0, -1), (1, 1), (-1, 1), (1, -1), (-1, -1)]
OPPOSITE = [2, 3, 0, 1, 7, 6, 5, 4]


def _links(thin):
    """The directions in which each pixel goes on, as bits. A diagonal does not count when a straight neighbour already joins."""
    p = np.pad(thin, 1)
    height, width = thin.shape

    def shifted(dx, dy):
        return p[1 + dy:1 + dy + height, 1 + dx:1 + dx + width]

    out = np.zeros_like(thin)
    for k, (dx, dy) in enumerate(STEPS):
        joined = shifted(dx, dy) > 0
        if k >= 4:
            joined = joined & (shifted(dx, 0) == 0) & (shifted(0, dy) == 0)
        out |= joined.astype(np.uint8) << k
    return out * (thin > 0)


def trace(thin):
    """The lines of a skeleton, from one end or crossing to the next: arrays (n, 2) of column, row."""
    width = thin.shape[1]
    links = _links(thin).ravel()
    pixels = np.flatnonzero(links)
    count = np.bitwise_count(links[pixels])
    ends, middles = pixels[count != 2].tolist(), pixels[count == 2].tolist()
    ways = [[k for k in range(8) if bits >> k & 1] for bits in range(256)]
    links = memoryview(links)
    offsets = [dx + dy * width for dx, dy in STEPS]
    done = set()
    out = []

    def follow(pixel, k):
        line = [pixel]
        while True:
            done.add(8 * pixel + k)
            pixel += offsets[k]
            done.add(8 * pixel + OPPOSITE[k])
            line.append(pixel)
            on = ways[links[pixel]]
            if len(on) != 2:
                return line
            k = on[1] if on[0] == OPPOSITE[k] else on[0]
            if 8 * pixel + k in done:
                return line

    for pixel in ends + middles:
        for k in ways[links[pixel]]:
            if 8 * pixel + k not in done:
                line = np.array(follow(pixel, k))
                out.append(np.stack([line % width, line // width], 1))
    return out
