"""The F10 map as DCS Olympus draws it: flat colours without any shade of relief, sharp lines.

The ground goes from green to yellow, then white, with the altitude. The woods are of one green, darker than any ground. Roads are brown,
railways black, buildings and the decks of the bridges nearly black. Zoom 13 has the same colours, but dark streams and paler roads. A pixel
at the edge of two colours is a blend of both.
"""
import cv2
import numpy as np

from tiles import TILE, drawn

# Red, green, blue.
VILLAGE = np.array([198, 131, 0])
WATER = np.array([126, 186, 197])
CONCRETE = np.array([197, 195, 173])
NEAR = 8
# with the contours drawn on it; the lowest ground is (98, 153, 104)
WOOD_LOW, WOOD_HIGH = np.array([78, 126, 78]), np.array([102, 146, 100])
SURE, LIKELY, CORE = 1, 2, 4
NOT_RED = 46                # green less blue: a border between countries, drawn at zoom 13 only, is below 40
DARK = 78                   # half of a blend of a building and the ground
PALE = 104                  # the thinnest lines are nowhere pure
BUILDING = 7                # pixels: no railway is that wide, even that of a tile made from zoom 13
RAIL_LEAST = 60             # pixels from one end to the other: shorter, it is a bridge or a building
WIDEST_LINE = 13
COAST, COAST_LEAST = 3, 40    # pixels: across its pure colour, and from one end to the other
WIDTH_AROUND = 15           # side of the square in which the width of a road is measured
WIDE = 1.7                  # pixels of full colour across a main road


def channels(image):
    """Red, green, blue of a tile as stored."""
    s = image.astype(np.int16)
    return s[:, :, 2], s[:, :, 1], s[:, :, 0]


def near(image, colour, by=NEAR):
    return np.abs(image[:, :, 2::-1].astype(np.int16) - colour).max(2) <= by


def wet(image):
    """The water, and what is mostly water: a stream is two pixels wide."""
    red, green, blue = channels(image)
    # at zoom 13 the streams are dark blue
    return (blue >= 130) & (blue - red >= 30) & (green - blue <= 18) | (blue - red >= 40) & (blue >= green)


def dark(image, most=DARK):
    """The railways, the decks and the buildings."""
    red, _, blue = channels(image)
    return (image[:, :, :3].max(2) <= most) & (blue - red < 30) & drawn(image)


def is_enlarged(image):
    """A tile that fill_tiles.py made from zoom 13: its pixels go by four."""
    return bool((image[::2] == image[1::2]).all() and (image[:, ::2] == image[:, 1::2]).all())


def road_colours(image):
    """Marks the pure pixels of the roads, which are surely one, and those that are likely one: half of a blend with the ground."""
    red, green, blue = channels(image)
    brown = (green - blue >= NOT_RED) & drawn(image)
    core = (green <= 96) & (red >= 148) & (blue <= 34)
    pale = (red >= 120) & (100 * green < 64 * red) & (100 * blue < 34 * red)
    # the edge of a house or a power line, over a village, may have a pale colour; in an enlarged tile the roads are never pure
    sure = core | pale | (red >= 126) & (green <= 96) & (blue >= 20) & (blue <= 34) if is_enlarged(image) else core
    likely = pale | sure | (red >= 118) & (green <= 114) & (blue >= 22) & (100 * blue < 48 * red) & (100 * green < 92 * red)
    return (sure * np.uint8(SURE) | likely * np.uint8(LIKELY) | core * np.uint8(CORE)) * brown


def covered(image, classes):
    """The class of each pixel, 0 for the bare ground; `classes` gives the values of wood, town, water and airfield."""
    colours = image[:, :, 2::-1].astype(np.int16)
    out = np.where(((colours >= WOOD_LOW) & (colours <= WOOD_HIGH)).all(2), classes['wood'], 0).astype(np.uint8)
    for name, colour in (('town', VILLAGE), ('airfield', CONCRETE)):
        out[near(image, colour)] = classes[name]
    out[wet(image)] = classes['water']
    # what is drawn over a wood, a village or the water does not cut it
    over = (road_colours(image) > 0) | dark(image)
    for name in ('wood', 'town', 'water'):
        closed = cv2.morphologyEx((out == classes[name]).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
        out[over & (out == 0) & (closed > 0)] = classes[name]
    return out


def dark_mask(square):
    """What is dark on a square, and its railways: the long thin lines, where no building is that long."""
    every, lines = np.zeros(square.frame.shape, np.uint8), np.zeros(square.frame.shape, np.uint8)
    for y, x, image in square.images():
        every[y:y + TILE, x:x + TILE] = dark(image)
        lines[y:y + TILE, x:x + TILE] = dark(image, PALE)
    lines &= ~cv2.morphologyEx(lines, cv2.MORPH_OPEN, np.ones((BUILDING, BUILDING), np.uint8))
    count, label, stats, _ = cv2.connectedComponentsWithStats(lines, connectivity=8)
    long = stats[:, 2:4].max(1) >= RAIL_LEAST
    long[0] = False
    return every, long[label].astype(np.uint8)


def rail_mask(square):
    """The railways; the lines of a double track or of a yard run together."""
    return cv2.morphologyEx(dark_mask(square)[1], cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))


def deck_mask(square, rails=False):
    """The thin dark ribbons. A road never goes along a railway to its other end."""
    every, lines = dark_mask(square)
    found = every if rails else every & ~lines
    return found & ~cv2.morphologyEx(found, cv2.MORPH_OPEN, np.ones((WIDEST_LINE, WIDEST_LINE), np.uint8)) & 1


def houses_and_decks(square):
    """What is dark and is no railway: the buildings, and apart from them what is beside the water, the decks of the bridges."""
    every, rails = dark_mask(square)
    every &= ~cv2.dilate(rails, np.ones((3, 3), np.uint8))
    water = np.zeros(square.frame.shape, np.uint8)
    for y, x, image in square.images():
        water[y:y + TILE, x:x + TILE] = wet(image)
    count, label = cv2.connectedComponents(every, connectivity=8)
    wetted = np.zeros(count, np.uint8)
    wetted[label[cv2.dilate(water, np.ones((3, 3), np.uint8)) > 0]] = 1
    wetted[0] = 0
    decks = wetted[label]
    return every & ~decks & 1, decks


def buildings(square):
    return houses_and_decks(square)[0]


def decks(square):
    return houses_and_decks(square)[1]


def road_mask(marks, decks):
    """The sure pixels and the likely ones that touch them through others, with the bridges and without the coast."""
    every = (marks & LIKELY > 0).astype(np.uint8)
    every &= ~cv2.dilate(coast(marks), np.ones((5, 5), np.uint8))
    every |= decks
    count, label = cv2.connectedComponents(every, connectivity=8)
    kept = np.zeros(count, bool)
    kept[np.unique(label[(marks & SURE > 0) & (every > 0)])] = True
    kept[0] = False
    return cv2.morphologyEx(kept[label].astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))


def coast(marks):
    """The line that the map draws along the sea, in the colour of the roads: twice as wide as a main road, and long."""
    broad = cv2.morphologyEx((marks & CORE > 0).astype(np.uint8), cv2.MORPH_OPEN, np.ones((COAST, COAST), np.uint8))
    count, label, stats, _ = cv2.connectedComponentsWithStats(broad, connectivity=8)
    long = stats[:, 2:4].max(1) >= COAST_LEAST
    long[0] = False
    return long[label].astype(np.uint8)


def grown(out, classes):
    """The woods, the villages and the water two pixels wider: a cell of 25 m has the class of its centre, and its corners count too."""
    bare = out == 0
    for name in ('wood', 'town', 'water'):
        wider = cv2.dilate((out == classes[name]).astype(np.uint8), np.ones((5, 5), np.uint8))
        out = np.where(bare & (wider > 0), classes[name], out).astype(np.uint8)
        bare &= wider == 0
    return out


def small(square, out, classes):
    """What a grid of 25 m may miss of a square: the houses and the streams, as (class, pixels of its frame)."""
    houses = buildings(square) & (out == 0)
    water = (out == classes['water']).astype(np.uint8)
    streams = water & ~cv2.morphologyEx(water, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    return [(classes[name], np.argwhere(found)[:, ::-1]) for name, found in (('town', houses), ('water', streams & 1))]


def wide(marks, thin):
    """Which pixels of a skeleton are in the middle of a main road, drawn wider than the others."""
    size = (WIDTH_AROUND, WIDTH_AROUND)
    surface = cv2.boxFilter((marks & CORE > 0).astype(np.float32), -1, size, normalize=False)
    straight = cv2.filter2D(thin, cv2.CV_8U, np.array([[0, 1, 0], [1, 0, 1], [0, 1, 0]], np.uint8)) > 0
    steps = np.where(straight, 1, np.float32(np.sqrt(2))) * (thin > 0)
    along = cv2.boxFilter(steps, -1, size, normalize=False)
    return (thin > 0) & (surface > WIDE * along)
