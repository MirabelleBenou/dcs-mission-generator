"""Finds the bridges on the F10 map tiles: where a straight line goes from water to water under a road or a railway, over no ground.

A road between two ponds, or on a dike, has ground beside it. A long bridge is drawn in the colour of the decks, not of the roads.

    python3 extract_bridges.py --theatre GermanyCW --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" \\
        --roads roads.npz --rails rails.npz --out bridges.npz
"""
import argparse

import cv2
import numpy as np

import flat_map
from extract_cover import FLAT
from extract_roads import SIDE, metres_per_pixel
from ground import WATER
from lines import distances, sample
from projection import to_pixels
from skeleton import DECKS, read, road_colours
from theatres import DRAWN_FLAT, GRIDS
from tiles import TILE, Tiles

# In pixels.
NEAR = 14                   # how far the water is looked for
STEP = 0.5                  # between two points of a road
BESIDE = range(1, 9)        # from the middle of the road to the water at its side
ASKEW = np.radians([-60, -40, -20, 0, 20, 40, 60])      # a river is seldom at a right angle
GROUND = 2                  # as many pixels between the road and the water are only a blend of their colours
SHORTEST, HOLE = 2, 6       # points in a row, points that may miss
LONGEST_M = 3000
BANKS_M = 20
LONG_M = 200                # from there on, a bridge is drawn as a deck
AROUND = 20                 # points: a deck of the flat map is wide, and the line wavers on it
BLEND = 24                  # how far a colour may be from its own: the lines of one pixel are never pure
BARE = 0.8                  # share of the way drawn as a road on the ground, where every bridge has a deck
DRAWN = 0.4                 # share of a bridge on which the road is seen: the rest is only a guess of ours
KINDS = ['road', 'rail']
LAND, WAY, DECK, RIVER = range(4)


def scene_of(square, water):
    """What is drawn at each pixel: RIVER, DECK, WAY for a road or a railway, or LAND."""
    out = np.zeros(square.frame.shape, np.uint8)
    flat = square.tiles.flat
    for y, x, image in square.images():
        colours = image[:, :, :3].astype(np.int16)
        if flat:
            scene = np.where(flat.roads(image) > 0, WAY, LAND)
            scene[flat.deck(image)] = DECK
        else:
            scene = np.where((road_colours(image) > 0) | (colours.max(2) < 45), WAY, LAND)
            for deck in DECKS:
                scene[np.abs(colours - deck).max(2) <= BLEND] = DECK
        scene[np.abs(colours - water).max(2) <= BLEND] = RIVER
        out[y:y + TILE, x:x + TILE] = scene
    return out


def between_waters(scene, points, way):
    """Which points of a line are on a straight way from water to water, without ground."""
    out = np.zeros(len(points), bool)
    side = np.stack([-way[:, 1], way[:, 0]], 1)
    for angle in ASKEW:
        across = np.cos(angle) * side + np.sin(angle) * way
        out |= meets_water(scene, points, across) & meets_water(scene, points, -across)
    return out


def meets_water(scene, points, way):
    """Which points come to the water in a direction, close by and without ground on the way."""
    found = np.zeros(len(points), bool)
    ground = np.zeros(len(points), np.uint8)
    for beside in BESIDE:
        there = read(scene, points + beside * way)
        found |= (there == RIVER) & (ground <= GROUND)
        ground += there == LAND
    return found


def crossings_of(line, scene, close, drawn, around=0):
    """The bridges of a line of pixels: middle, direction, length in pixels, share that is drawn as a road on the ground.

    The direction is that of the line at the middle; with `around`, from that many points before the bridge to as many after it.
    """
    points, marks = sample(line, STEP)
    near = read(close, points) > 0
    if not near.any():
        return
    after = distances(line)
    part = np.clip(np.searchsorted(after, marks, 'right') - 1, 0, len(line) - 2)
    way = np.diff(line, axis=0)[part] / np.maximum(np.diff(after)[part], 1e-9)[:, None]
    over = np.zeros(len(points), np.uint8)
    over[near] = between_waters(scene, points[near], way[near])
    over = np.concatenate([[0], cv2.morphologyEx(over, cv2.MORPH_CLOSE, np.ones(HOLE + 1, np.uint8)).ravel(), [0]]).astype(np.int8)
    edge = np.flatnonzero(np.diff(over))
    for i, j in zip(edge[0::2], edge[1::2]):
        if j - i >= SHORTEST and read(drawn, points[i:j]).mean() >= DRAWN:
            middle = (i + j - 1) // 2
            ends = points[max(0, i - around)], points[min(len(points), j + around) - 1]
            along = ends[1] - ends[0] if around else way[middle]
            yield points[middle], along, marks[j - 1] - marks[i], (read(scene, points[i:j]) == WAY).mean()


def read_lines(path, theatre, frame):
    """The lines of a file of extract_roads.py or extract_railways.py, in pixels of a frame."""
    with np.load(path) as f:
        columns, rows = to_pixels(theatre, *f['points'].T, frame.zoom)
        points = np.stack([columns, rows], 1) - np.array([frame.left, frame.top]) * TILE - 0.5
        return np.split(points, np.cumsum(f['counts'])[:-1]) if len(points) else []


def spans_of(path):
    """The bridges of which the map draws the two ends alone, as extract() gives the others."""
    with np.load(path) as f:
        ends = f['spans'] if 'spans' in f else np.zeros((0, 2, 2))
    way = ends[:, 1] - ends[:, 0]
    return np.column_stack([ends.mean(1).round(1), (np.degrees(np.arctan2(way[:, 1], way[:, 0])) % 180).round(1),
                            (np.hypot(*way.T) + BANKS_M).round(), np.zeros(len(ends))])


def extract(theatre, tiles, zoom, paths):
    """The bridges as rows of x, y, heading in degrees, length in metres, place in KINDS."""
    tiles = Tiles(tiles, zoom, flat_map.drawing_of(theatre))
    lines = [(kind, line) for kind, path in enumerate(paths) for line in read_lines(path, theatre, tiles.frame)]
    low, high = np.array([line.min(0) for _, line in lines]), np.array([line.max(0) for _, line in lines])
    scale = metres_per_pixel(tiles.frame, theatre)
    water = tuple(tiles.flat.water[::-1]) if tiles.flat else FLAT[theatre][WATER]
    found = []
    for square in tiles.squares(SIDE):
        scene = scene_of(square, water)
        river = (scene == RIVER).astype(np.uint8)
        if not river.any():
            continue
        close = cv2.dilate(river, np.ones((2 * NEAR + 1, 2 * NEAR + 1), np.uint8))
        drawn = cv2.dilate(((scene == WAY) | (scene == DECK)).astype(np.uint8), np.ones((3, 3), np.uint8))
        end = square.offset + square.frame.shape[::-1]
        for i in np.flatnonzero((low < end).all(1) & (high >= square.offset).all(1)):
            kind, line = lines[i]
            for middle, way, pixels, share in crossings_of(line - square.offset, scene, close, drawn, AROUND * bool(tiles.flat)):
                if tiles.flat and tiles.flat.decked and share > BARE:
                    continue
                if square.owns(middle[None])[0] and pixels * scale <= (LONG_M if share > 0.5 else LONGEST_M):
                    found.append((*(middle + square.offset), *way, pixels * scale + BANKS_M, kind))
    found = np.array(found).reshape(-1, 6)
    here = tiles.frame.to_metres(theatre, found[:, :2])
    ahead = tiles.frame.to_metres(theatre, found[:, :2] + found[:, 2:4]) - here
    heading = np.degrees(np.arctan2(ahead[:, 1], ahead[:, 0])) % 180
    drawn_whole = np.column_stack([here.round(1), heading.round(1), found[:, 4].round(), found[:, 5]])
    return np.concatenate([drawn_whole, *(spans_of(path) for path in paths)])


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', required=True, choices=[t for t in GRIDS if t in DRAWN_FLAT or WATER in FLAT[t]])
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--source', required=True, help='the name of the tiles, for the header')
    p.add_argument('--roads', required=True, help='the roads, from extract_roads.py')
    p.add_argument('--rails', required=True, help='the railways, from extract_railways.py')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    bridges = extract(a.theatre, a.tiles, a.zoom, [a.roads, a.rails])
    print(', '.join(f'{(bridges[:, 4] == i).sum()} {kind} bridges' for i, kind in enumerate(KINDS)))
    np.savez_compressed(a.out, bridges=bridges, source=a.source)


if __name__ == '__main__':
    main()
