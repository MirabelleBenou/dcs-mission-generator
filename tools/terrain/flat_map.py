"""The F10 map drawn flat, without any shade of relief, in sharp lines: that of the tiles of DCS Olympus, in one of two drawings.

GREEN, the Caucasus: the ground goes from green to yellow, then white, with the altitude. The woods are of one green, darker than any
ground. Roads are brown, railways black, buildings and the decks of the bridges nearly black. Zoom 13 has the same colours, but dark
streams and paler roads.

SAND, the Persian Gulf: the colours of the game's own map, that of Syria. The ground goes from sand to brown, then white. There is no wood.
Roads are red, railways black, buildings and decks of one grey, power lines of the same grey but thinner than a pixel.

MEADOW, Normandy: that of GREEN, with small roads of one pixel, paler than the others, and no line along the coast.

DESERT, Nevada: that of SAND, with patches of shade on the slopes. Its woods are trees drawn one by one, as green dots, and its railways
are a little less dark.

A pixel at the edge of two colours is a blend of both.
"""
from collections.abc import Callable
from dataclasses import dataclass, replace

import cv2
import numpy as np

from theatres import DRAWN_FLAT
from tiles import TILE, drawn

NEAR = 8
# Of the green drawing.
# with the contours drawn on it; the lowest ground is (98, 153, 104)
WOOD_LOW, WOOD_HIGH = np.array([78, 126, 78]), np.array([102, 146, 100])
SURE, LIKELY, CORE = 1, 2, 4
NOT_RED = 46                # green less blue: a border between countries, drawn at zoom 13 only, is below 40
DARK = 78                   # half of a blend of a building and the ground
PALE = 104                  # the thinnest lines are nowhere pure
BUILDING = 7                # pixels: no railway is that wide, even that of a tile made from zoom 13
RAIL_LEAST = 60             # pixels from one end to the other: shorter, it is a bridge or a building
DASH_LEAST, DASH_WIDE, BETWEEN_DASHES = 4, 2.2, 9       # pixels
WIDEST_LINE = 13
WIRE_LEAST = 14             # pixels, 120 m: a house as long is wider than two pixels
COAST, COAST_LEAST = 3, 40    # pixels: across its pure colour, and from one end to the other
WIDTH_AROUND = 15           # side of the square in which the width of a road is measured
WIDE = 1.7                  # pixels of full colour across a main road


def channels(image):
    """Red, green, blue of a tile as stored."""
    s = image.astype(np.int16)
    return s[:, :, 2], s[:, :, 1], s[:, :, 0]


def near(image, colour, by=NEAR):
    return np.abs(image[:, :, 2::-1].astype(np.int16) - colour).max(2) <= by


def _green_wet(image):
    """The water, and what is mostly water: a stream is two pixels wide."""
    red, green, blue = channels(image)
    # at zoom 13 the streams are dark blue
    return (blue >= 130) & (blue - red >= 30) & (green - blue <= 18) | (blue - red >= 40) & (blue >= green)


def _meadow_wet(image):
    """The same, without the names of the villages: they are written in a dark blue."""
    return _green_wet(image) & ~_meadow_ink(image)


def _meadow_ink(image):
    return np.zeros(image.shape[:2], bool) if is_enlarged(image) else _green_wet(image) & (channels(image)[1] < 140)


def _meadow_abutments(image):
    """The pale ends of some bridges, one on each bank: nothing is drawn of the rest, and the river goes on between them."""
    red, _, blue = channels(image)
    pale = (red >= 125) & (blue >= 118) & (blue <= red + 2)
    return pale & ~_quays(image, MEADOW.village, MEADOW.water) if pale.any() else pale


def _quays(image, village, water, reach=2, near=5):
    """Where a town touches the water: the line between the two is a mix of their colours."""
    pixels, step = image[:, :, 2::-1].astype(np.float32) - village, (water - village).astype(np.float32)
    along = pixels @ step / (step @ step)
    mixed = np.abs(pixels - along[:, :, None] * step).max(2) <= near
    beside = np.ones((2 * reach + 1,) * 2, np.uint8)
    town, wet = np.abs(pixels).max(2) <= 2 * near, _meadow_wet(image)
    return mixed & (cv2.dilate(town.astype(np.uint8), beside) > 0) & (cv2.dilate(wet.astype(np.uint8), beside) > 0)


def _green_dark(image, most=DARK):
    """The railways, the decks and the buildings."""
    red, _, blue = channels(image)
    return (image[:, :, :3].max(2) <= most) & (blue - red < 30) & drawn(image)


def _green_track(image):
    return _green_dark(image, PALE)


def is_enlarged(image):
    """A tile that fill_tiles.py made from zoom 13: its pixels go by four."""
    return bool((image[::2] == image[1::2]).all() and (image[:, ::2] == image[:, 1::2]).all())


def _green_roads(image):
    """Marks the pure pixels of the roads, which are surely one, and those that are likely one: half of a blend with the ground."""
    red, green, blue = channels(image)
    brown = (green - blue >= NOT_RED) & drawn(image)
    core = (green <= 96) & (red >= 148) & (blue <= 34)
    pale = (red >= 120) & (100 * green < 64 * red) & (100 * blue < 34 * red)
    # the edge of a house or a power line, over a village, may have a pale colour; in an enlarged tile the roads are never pure
    sure = core | pale | (red >= 126) & (green <= 96) & (blue >= 20) & (blue <= 34) if is_enlarged(image) else core
    likely = pale | sure | (red >= 118) & (green <= 114) & (blue >= 22) & (100 * blue < 48 * red) & (100 * green < 92 * red)
    return (sure * np.uint8(SURE) | likely * np.uint8(LIKELY) | core * np.uint8(CORE)) * brown


def _meadow_roads(image):
    """The small roads are half or more of the brown of the others; the contour lines are a quarter of it. Where a village touches a wood
    the blend is as brown, and greener; where it touches a house, it has no blue."""
    red, green, blue = channels(image)
    small = (red >= 114) & (red - blue >= 48) & (green <= 127) & (blue >= 36) & drawn(image)
    return _green_roads(image) | small * np.uint8(LIKELY) | (small & (green <= 122)) * np.uint8(SURE)


def _green_wood(image):
    colours = image[:, :, 2::-1].astype(np.int16)
    return ((colours >= WOOD_LOW) & (colours <= WOOD_HIGH)).all(2)


def _sand_wet(image):
    """The water, and what is mostly water, over sand or rock. The names are of a darker blue, without green."""
    red, green, blue = channels(image)
    return (blue - red >= 10) & (green - red >= 30)


def _sand_dark(image):
    """The railways, the decks and the buildings; the grey is as told by extract_buildings.py on the shaded map."""
    red, green, blue = channels(image)
    grey = (abs(red - green) < 14) & (red > 55) & (red < 108) & (green - blue >= 0) & (green - blue < 28)
    return grey & drawn(image) | _sand_track(image)


def _sand_track(image):
    return (image[:, :, :3].max(2) <= BLACK) & drawn(image)


def _sand_roads(image):
    """Marks the pixels of the roads: pure ones, surely one, and likely one. No other colour of this map has so much more red than green."""
    red, green, blue = channels(image)
    core = near(image, ROAD, 12)
    sure = (red > 85) & (100 * green < 60 * red) & (100 * blue < 40 * red)
    likely = (red >= 60) & (100 * green < 66 * red) & (100 * blue < 45 * red) | _faint(image)
    return (sure * np.uint8(SURE) | (likely | sure) * np.uint8(LIKELY) | core * np.uint8(CORE)) * drawn(image)


def _desert_trees(image):
    """The trees, each a dot of two or three pixels."""
    return near(image, TREE, 12) | near(image, TREE_IN_TOWN, 8)


def _pure_track(image):
    """The lines of the military grid are as dark, and not as brown; the darkest slopes are browner."""
    red, green, blue = channels(image)
    return (red <= BLACK_IN_DESERT) & (red >= green) & (red - blue >= 12) & (100 * blue >= 60 * red) & drawn(image)


def _desert_track(image):
    """The black of the railways. A line that leans, or a single track, is part of a blend with the ground around: a line of the grid is a
    smaller part."""
    share, beside = _share_of(image, TRACK, darker_by=25)
    return _pure_track(image) | (share >= PART_OF_TRACK) & (beside <= NEAR) & drawn(image)


def _desert_dark(image):
    """Only the pure black: a blend may be that of a shade, and nobody lives there."""
    return _sand_dark(image) | _pure_track(image)


def _desert_deck(image):
    """The edge of a railway is a blend of the colours of a deck: a road would go along it."""
    return _sand_deck(image) & (cv2.dilate(_pure_track(image).astype(np.uint8), np.ones((5, 5), np.uint8)) == 0)


def _blend(image, ground, colour, least, by=8):
    """What is a mix of two colours, with at least that share of the second."""
    s = image[:, :, 2::-1].astype(np.float32)
    way = (np.array(colour) - ground).astype(np.float32)
    share = (s - np.float32(ground)) @ way / (way @ way)
    return (share >= least) & (np.abs(s - np.float32(ground) - share[..., None] * way).max(2) <= by)


def _sand_deck(image):
    """The decks too thin to have their own colour: that of a ramp is one pixel wide."""
    over = [_blend(image, ground, HOUSE, 0.35) for ground in (SAND.water, SAND.village, LOW_GROUND)]
    return _sand_dark(image) | np.logical_or.reduce(over) & drawn(image)


def _sand_marks(image):
    """The white lines and the blue numbers of the airfields."""
    red, green, blue = channels(image)
    return (red >= 160) & (abs(red - green) < 12) & (red - blue < 30) | (blue - red >= 20) & ~_sand_wet(image)


def _share_of(image, colour, darker_by=None):
    """How much of a colour is in each pixel, over the ground around, whatever that ground is; and how far it is from such a blend. With
    `darker_by`, only of the pixels whose red is so much less than that of the ground, looked at on a third of the size: nothing is in the
    others."""
    if darker_by is None:
        usual, asked = cv2.medianBlur(image[:, :, :3], AROUND), np.ones(image.shape[:2], bool)
    else:
        size = image.shape[1::-1]
        small = cv2.resize(image[:, :, :3], [side // 3 for side in size], interpolation=cv2.INTER_AREA)
        usual = cv2.resize(cv2.medianBlur(small, AROUND // 3), size, interpolation=cv2.INTER_NEAREST)
        asked = cv2.subtract(usual[:, :, 2], image[:, :, 2]) >= darker_by
    ground = usual[asked][:, ::-1].astype(np.float32)
    way = colour.astype(np.float32) - ground
    from_ground = image[asked][:, 2::-1].astype(np.float32) - ground
    part = (from_ground * way).sum(1) / np.maximum((way * way).sum(1), 1)
    share, beside = np.zeros(asked.shape, np.float32), np.zeros(asked.shape, np.float32)
    share[asked], beside[asked] = part, np.abs(from_ground - part[:, None] * way).max(1)
    return share, beside


def _faint(image):
    """The palest pixels of a road of one pixel: some road over the ground around, and nothing else."""
    share, beside = _share_of(image, ROAD)
    return (share >= FAINT) & (beside <= NEAR)


def _from_around(image):
    """How a pixel differs from what is usual around it, and that; a line is too thin to count."""
    usual = cv2.medianBlur(image[:, :, :3], 5).astype(np.int16)
    return image[:, :, :3].astype(np.int16) - usual, usual


def _sand_contours(image):
    """The contour lines: a little lighter than the ground, or a little darker on the lowest, that is very light."""
    beyond, usual = _from_around(image)
    lighter = (beyond[:, :, 2] >= 3) & (beyond[:, :, 1] >= 3) & (beyond[:, :, 0] >= 2)
    darker = (beyond[:, :, 1:] <= -3).all(2) & (np.abs(beyond).max(2) <= 24) & (usual[:, :, 2] > 205)
    return lighter | darker


def _green_contours(image):
    """The contour lines: a little browner than the ground or the wood."""
    beyond, _ = _from_around(image)
    blue, green, red = beyond[:, :, 0], beyond[:, :, 1], beyond[:, :, 2]
    return ((green <= -4) & (blue <= -4) & (red <= 6) | (red >= 4) & (green <= -2)) & (np.abs(beyond).max(2) <= 40)


def _island_wood(image):
    """The jungle, dark or darker, and each tree that stands alone: on these maps the grass is a lighter green."""
    red, green, blue = channels(image)
    return (red <= 66) & (green <= 95) & (green - blue >= 30) & (green - red >= 20)


def _island_wet(image):
    red, green, blue = channels(image)
    return (blue - red >= 30) & (green >= blue - 26) & drawn(image)


def _island_ink(image):
    """The names and the numbers of the stands."""
    red, green, blue = channels(image)
    return (blue - red >= 20) & (green < blue - 26)


def _island_dark(image):
    """The buildings, and the decks: purple today, brown in 1944."""
    red, green, blue = channels(image)
    brown = (image[:, :, :3].max(2) <= 112) & (red - green >= 5) & (red - green <= 24) & (blue >= 50) & drawn(image)
    return brown & (cv2.dilate(_island_ink(image).astype(np.uint8), np.ones((3, 3), np.uint8)) == 0)


def _island_roads(image):
    red, green, blue = channels(image)
    core, sure = near(image, ORANGE, 12), (red - green >= 80) & (blue <= 50)
    likely = (red - green >= 36) & (red - blue >= 88) & (blue <= 90)
    return sure * np.uint8(SURE) | (likely | sure) * np.uint8(LIKELY) | core * np.uint8(CORE)


def _cream(image):
    """The roads of 1944, and the sand of the beaches, that is wider than any of them."""
    red, green, blue = channels(image)
    pale = (red >= 130) & (green >= red - 14) & (green <= red + 16) & (blue >= 84) & (red - blue >= 44)
    pale |= (red >= 200) & (red - green <= 32) & (red - blue >= 44) & (red - blue < GOLD)       # over the bare earth
    pale &= ~near(image, PALE_FIELD, 6)
    sand = cv2.morphologyEx(pale.astype(np.uint8), cv2.MORPH_OPEN, np.ones((SAND_LEAST, SAND_LEAST), np.uint8))
    return pale & (cv2.dilate(sand, np.ones((5, 5), np.uint8)) == 0)


def _old_island_roads(image):
    """A line of the same colour follows the shore."""
    red, green, _ = channels(image)
    cream = _cream(image) & (cv2.dilate(near(image, ISLE.water).astype(np.uint8), np.ones((7, 7), np.uint8)) == 0)
    core = near(image, CREAM, 14)
    return cream * np.uint8(LIKELY) | (cream & (red >= 200) & (green >= 180)) * np.uint8(SURE) | (core & cream) * np.uint8(CORE)


def _sugar_rails(image):
    """The railways of the sugar mills are of a darker gold than the roads."""
    red, green, blue = channels(image)
    gold = (red >= 185) & (red - green >= 15) & (red - green <= 48) & (red - blue >= GOLD)
    broad = cv2.morphologyEx(gold.astype(np.uint8), cv2.MORPH_OPEN, np.ones((SAND_LEAST, SAND_LEAST), np.uint8))
    return gold & (broad == 0)


def _nothing(image):
    return np.zeros(image.shape[:2], bool)


@dataclass(frozen=True)
class Drawing:
    """The colours of a map: red, green, blue, or what tells which pixels of a tile are something."""
    village: np.ndarray
    water: np.ndarray
    concrete: np.ndarray
    wood: Callable
    wet: Callable
    dark: Callable              # railways, decks, buildings
    deck: Callable              # the same, and decks too thin to be as dark
    track: Callable             # railways, and what is as dark as they are
    marks: Callable             # what is drawn on the concrete
    roads: Callable             # SURE, LIKELY and CORE
    coast: bool                 # a line along the sea in the colour of the roads
    turn: float                 # cosine between a road and the deck that it goes on by: how much it may turn there
    decked: bool                # every bridge is drawn as a deck: a road between two waters without one is on a pier or a dike
    wires: bool                 # power lines as dark as the buildings
    contours: Callable          # the contour lines, where nothing is drawn over them
    dashes: bool = False        # its railways are thinner than a pixel, and are seen by pieces
    wide: float = WIDE          # pixels of full colour across a main road
    abutments: Callable = None  # the ends of the bridges that have no deck, where the map has some
    ink: Callable = _nothing    # the names, where they have a colour that something else has
    heights: tuple = ()         # the colour of the bare ground by altitude: metres, red, green, blue


AROUND, FAINT = 15, 0.22    # side of the square whose usual colour is the ground; least share of road in a pixel of one
ORANGE, CREAM, PALE_FIELD = np.array([209, 85, 1]), np.array([252, 243, 168]), np.array([170, 172, 119])
ISLE_WIDE = 4.5             # at zoom 16
SAND_LEAST = 7              # pixels: no road of 1944 is that wide
GOLD = 98                   # red less blue: the roads and the bare earth have 90 at most, and so do all their blends
BLACK = 60                  # the grey of the buildings is above 70
BLACK_IN_DESERT = 82
TRACK, PART_OF_TRACK = np.array([65, 59, 45]), 0.38
TREE, TREE_IN_TOWN = np.array([57, 76, 22]), np.array([75, 81, 28])
ROAD, HOUSE, LOW_GROUND = np.array([156, 36, 19]), np.array([88, 86, 73]), np.array([235, 214, 147])
# the middle colours of the tiles where the relief of the game is known, the Caucasus and the Persian Gulf; for Nevada, those along the
# contour lines of the world. Higher, they say nothing
GREEN_HEIGHTS = ((0, 101, 155, 106), (25, 102, 156, 106), (50, 104, 156, 107), (100, 106, 158, 110), (150, 109, 158, 113),
                 (200, 112, 162, 114), (300, 117, 166, 122), (400, 123, 172, 128), (500, 133, 177, 138), (600, 140, 182, 143),
                 (800, 161, 197, 161), (1000, 183, 211, 179), (1200, 197, 218, 185))
# the same colours a quarter higher up: so say the ground of 22 airfields of Normandy and the contour line of 200 m of the world
MEADOW_HEIGHTS = tuple((1.25 * metres, *colour) for metres, *colour in GREEN_HEIGHTS)
SAND_HEIGHTS = ((0, 236, 215, 148), (25, 233, 212, 145), (50, 231, 208, 141), (100, 224, 198, 134), (150, 221, 192, 125),
                (200, 214, 182, 119), (300, 205, 168, 105), (400, 194, 155, 90), (500, 183, 139, 77), (600, 169, 130, 71),
                (800, 143, 110, 56), (900, 141, 107, 55))
DESERT_HEIGHTS = ((200, 214, 182, 119), (400, 203, 168, 105), (600, 195, 154, 92), (800, 177, 138, 78), (1000, 170, 129, 71),
                  (1200, 153, 117, 65), (1340, 143, 109, 59))
GREEN = Drawing(village=np.array([198, 131, 0]), water=np.array([126, 186, 197]), concrete=np.array([197, 195, 173]), wood=_green_wood,
                wet=_green_wet, dark=_green_dark, deck=_green_dark, track=_green_track, marks=_nothing, roads=_green_roads, coast=True,
                turn=0.7, decked=False, wires=False, contours=_green_contours, heights=GREEN_HEIGHTS)
SAND = Drawing(village=np.array([218, 156, 70]), water=np.array([54, 129, 135]), concrete=np.array([148, 144, 132]), wood=_nothing,
               wet=_sand_wet, dark=_sand_dark, deck=_sand_deck, track=_sand_track, marks=_sand_marks, roads=_sand_roads, coast=False,
               turn=0.4, decked=True, wires=True, contours=_sand_contours, heights=SAND_HEIGHTS)
MEADOW = replace(GREEN, roads=_meadow_roads, wet=_meadow_wet, ink=_meadow_ink, abutments=_meadow_abutments, coast=False,
                 heights=MEADOW_HEIGHTS)
# its patches of shade have the colours of a higher ground
DESERT = replace(SAND, wood=_desert_trees, dark=_desert_dark, deck=_desert_deck, track=_desert_track, dashes=True, heights=DESERT_HEIGHTS)
# no altitude can be read on the two maps of islands: one colour for each sort of ground, and no contour line
ISLE = Drawing(village=np.array([169, 171, 118]), water=np.array([25, 108, 126]), concrete=np.array([157, 161, 151]), wood=_island_wood,
               wet=_island_wet, dark=_island_dark, deck=_island_dark, track=_nothing, marks=_nothing, roads=_island_roads, coast=False,
               turn=0.7, decked=False, wires=False, contours=_nothing, ink=_island_ink, abutments=_nothing, wide=ISLE_WIDE)
# in 1944 the yards have the brown of the bare earth: only the houses tell a village
OLD_ISLE = replace(ISLE, village=np.array([255, 0, 255]), track=_sugar_rails, roads=_old_island_roads)
DRAWINGS = {'Caucasus': GREEN, 'MarianaIslands': ISLE, 'MarianaIslandsWWII': OLD_ISLE, 'Nevada': DESERT, 'Normandy': MEADOW,
            'PersianGulf': SAND}


def drawing_of(theatre):
    """How the tiles of a theatre are drawn, or None when they have the shades of the relief."""
    return DRAWINGS.get(theatre, GREEN) if theatre in DRAWN_FLAT else None


def covered(image, classes, drawing=GREEN):
    """The class of each pixel, 0 for the bare ground; `classes` gives the values of wood, town, water and airfield."""
    out = np.where(drawing.wood(image), classes['wood'], 0).astype(np.uint8)
    for name, colour in (('town', drawing.village), ('airfield', drawing.concrete)):
        out[near(image, colour)] = classes[name]
    out[drawing.wet(image)] = classes['water']
    # what is drawn over a wood, a village or the water does not cut it
    over = (drawing.roads(image) > 0) | drawing.dark(image)
    for name in ('wood', 'town', 'water'):
        closed = cv2.morphologyEx((out == classes[name]).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
        out[over & (out == 0) & (closed > 0)] = classes[name]
    marks = drawing.marks(image)
    if marks.any():
        closed = cv2.morphologyEx((out == classes['airfield']).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
        out[(marks | over) & (out == 0) & (closed > 0)] = classes['airfield']
    return out


def dark_mask(square, decks=False):
    """What is dark on a square, with the thin decks if asked, and its railways: the long thin lines, where no building is that long."""
    what = square.tiles.flat.deck if decks else square.tiles.flat.dark
    every, lines = np.zeros(square.frame.shape, np.uint8), np.zeros(square.frame.shape, np.uint8)
    for y, x, image in square.images():
        every[y:y + TILE, x:x + TILE] = what(image)
        lines[y:y + TILE, x:x + TILE] = square.tiles.flat.track(image)
    lines &= ~cv2.morphologyEx(lines, cv2.MORPH_OPEN, np.ones((BUILDING, BUILDING), np.uint8))
    if square.tiles.flat.dashes:
        lines, near = _dashes(lines)
    else:
        near = lines
    count, label, stats, _ = cv2.connectedComponentsWithStats(near, connectivity=8)
    long = stats[:, 2:4].max(1) >= RAIL_LEAST
    long[0] = False
    return every, long[label].astype(np.uint8) & lines


def _dashes(lines):
    """Of a line thinner than a pixel, that is seen by pieces: the pieces, longer than wide as no house is, and the same with what parts
    them filled."""
    _, label, stats, _ = cv2.connectedComponentsWithStats(lines, connectivity=8)
    length = stats[:, 2:4].max(1)
    thin = (length >= RAIL_LEAST) | (length >= DASH_LEAST) & (stats[:, 4] <= DASH_WIDE * length)
    thin[0] = False
    kept = thin[label].astype(np.uint8)
    return kept, cv2.dilate(kept, np.ones((BETWEEN_DASHES, BETWEEN_DASHES), np.uint8))


def rail_mask(square):
    """The railways; the lines of a double track or of a yard run together."""
    return cv2.morphologyEx(dark_mask(square)[1], cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))


def deck_mask(square, rails=False):
    """The thin dark ribbons. A road never goes along a railway to its other end."""
    every, lines = dark_mask(square, decks=True)
    found = every if rails else every & ~lines
    return found & ~cv2.morphologyEx(found, cv2.MORPH_OPEN, np.ones((WIDEST_LINE, WIDEST_LINE), np.uint8)) & 1


def houses_and_decks(square):
    """What is dark and is no railway: the buildings, and apart from them what is beside the water, the decks of the bridges."""
    every, rails = dark_mask(square)
    every &= ~cv2.dilate(rails, np.ones((3, 3), np.uint8))
    if square.tiles.flat.wires:
        every &= ~wires(every)
    water = np.zeros(square.frame.shape, np.uint8)
    for y, x, image in square.images():
        water[y:y + TILE, x:x + TILE] = square.tiles.flat.wet(image)
    count, label = cv2.connectedComponents(every, connectivity=8)
    wetted = np.zeros(count, np.uint8)
    wetted[label[cv2.dilate(water, np.ones((3, 3), np.uint8)) > 0]] = 1
    wetted[0] = 0
    decks = wetted[label]
    return every & ~decks & 1, decks


def wires(dark):
    """The power lines: what is one or two pixels wide, and long."""
    thin = dark & ~cv2.morphologyEx(dark, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) & 1
    count, label, stats, _ = cv2.connectedComponentsWithStats(thin, connectivity=8)
    long = stats[:, 2:4].max(1) >= WIRE_LEAST
    long[0] = False
    return long[label].astype(np.uint8)


def buildings(square):
    return houses_and_decks(square)[0]


def decks(square):
    return houses_and_decks(square)[1]


def road_mask(marks, decks, with_coast=True):
    """The sure pixels and the likely ones that touch them through others, with the bridges and without the coast, if the map draws it."""
    every = (marks & LIKELY > 0).astype(np.uint8)
    if with_coast:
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


def grown(out, classes, zoom=14):
    """The woods, the villages and the water some 20 m wider: a cell of 25 m has the class of its centre, and its corners count too."""
    side = 2 * max(2, round(2 * 2.0 ** (zoom - 14))) + 1
    bare = out == 0
    for name in ('wood', 'town', 'water'):
        wider = cv2.dilate((out == classes[name]).astype(np.uint8), np.ones((side, side), np.uint8))
        out = np.where(bare & (wider > 0), classes[name], out).astype(np.uint8)
        bare &= wider == 0
    return out


def small(square, out, classes):
    """What a grid of 25 m may miss of a square: the houses and the streams, as (class, pixels of its frame)."""
    houses = buildings(square) & (out == 0)
    water = (out == classes['water']).astype(np.uint8)
    streams = water & ~cv2.morphologyEx(water, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    return [(classes[name], np.argwhere(found)[:, ::-1]) for name, found in (('town', houses), ('water', streams & 1))]


def wide(marks, thin, least):
    """Which pixels of a skeleton are in the middle of a main road, drawn wider than the others: `least` pixels of full colour."""
    size = (WIDTH_AROUND, WIDTH_AROUND)
    surface = cv2.boxFilter((marks & CORE > 0).astype(np.float32), -1, size, normalize=False)
    straight = cv2.filter2D(thin, cv2.CV_8U, np.array([[0, 1, 0], [1, 0, 1], [0, 1, 0]], np.uint8)) > 0
    steps = np.where(straight, 1, np.float32(np.sqrt(2))) * (thin > 0)
    along = cv2.boxFilter(steps, -1, size, normalize=False)
    return (thin > 0) & (surface > least * along)
