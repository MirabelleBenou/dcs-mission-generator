"""The airfields that pydcs knows, with their runways measured on the F10 map tiles.

pydcs has the names of the runways and the stands, but not where a runway lies. On the tiles it goes from one white block, the stripes of
its threshold, to another, over concrete all the way and along white dashes; its name gives the heading to ten degrees, by the compass of
the place. Where nothing is drawn on the concrete, a runway is the longest straight strip with that heading, wider than a taxiway. A runway
that the tiles do not show, or that is not found, is left out: nothing is made up.

The result has the shape of the airfields read in the game (dcs-airfields-v1), for ground.py and airfields.py.

    python3 extract_runways.py --theatre PersianGulf --pydcs <folder of the package dcs> --tiles <F10 tiles> --out airfields.json
"""
import argparse
import json
import math
import sys

import cv2
import numpy as np

import flat_map
from projection import to_pixels
from skeleton import read
from theatres import DRAWN_FLAT
from tiles import TILE, Frame, Tiles

SOURCE = 'Airfields, runways and parking stands: pydcs {} (LGPL-3.0-or-later)'
FORK = 'Airfields, runways and parking stands: dcs-retribution/pydcs, commit {} (LGPL-3.0)'
REACH_M = 3600              # from the reference point of the airfield to the end of a runway
LEAST_M = 600
ASKEW = 9                   # degrees: a name is a heading by the compass, rounded
EAST = {'Nevada': 12}       # degrees from the north to that of the compass, where it is much
ASKEW_THEN = 16             # the same, for a strip: in 1944 the compass was ten degrees off in England, and some names forget it
WHITE, BLOCK_LEAST = 165, 6     # least of red, green and blue; pixels
STRIPES_M = 30              # length of the stripes: a runway goes from the far side of one block to that of the other
PAVED = 0.85                # share of the way that is concrete: a name is written across some
DASH = 4                    # how much lighter a dash is than the concrete beside it
ALIGNED_M = 30              # between the line of a runway and another block of the same
PARALLEL = 0.4              # degrees between two runways of the same number
WIDTH_M, WIDEST_M = 60, 80  # the usual width, for a runway that has aprons or taxiways against it all along; the most that is one
APART_M = 90                # between the middles of two parallel runways
STRIP, NARROWEST_M = 5, 24  # pixels across, metres: a taxiway is narrower
SMALL, SMALL_M = 3, 14      # the same where small airfields have white marks that are too thin for the tiles
OWN_M, THEIRS_M = 2400, 600     # from the reference point: further, a strip is that of another airfield; from that of a nearer one
TURN_BY, HOLE = 0.25, 4     # degrees between two headings that are tried; pixels that may be missing along a strip, under a number
SMALL_TOO = {'Nevada'}
SIDES = {'L': -1, 'C': 0, 'R': 1}


def airfields_of(folder, theatre):
    """The airfields of pydcs, by DCS id, and its version."""
    if folder:
        sys.path.insert(0, folder)
    from importlib.metadata import version

    from dcs import terrain
    ports = sorted(getattr(terrain, theatre)().airports.values(), key=lambda port: port.id)
    return [{'id': port.id, 'name': port.name, 'x': port.position.x, 'z': port.position.y,
             'runways': [dict(zip(('name', 'start', 'end'), (r.name, *r.name.split('-')))) for r in port.runways],
             'stands': [{'name': str(s.slot_name), 'crossroad_index': s.crossroad_idx, 'x': s.position.x, 'z': s.position.y,
                         'heli': bool(s.helicopter), 'plane': bool(s.airplanes), 'length': s.length or 0, 'width': s.width or 0,
                         'height': s.height, 'sheltered': bool(s.shelter)} for s in port.parking_slots]}
            for port in ports], version('pydcs')


def around(tiles, theatre, place):
    """The ground around a place: what is paved, what is white on it, and how light it is; the frame; metres a pixel. None without tile."""
    column, row = (float(v) for v in to_pixels(theatre, *place, tiles.frame.zoom))
    beside = float(to_pixels(theatre, place[0], place[1] + 1000, tiles.frame.zoom)[0]) - column
    reach = int(REACH_M / 1000 * beside / TILE) + 1
    frame = Frame(tiles.frame.zoom, int(column // TILE) - reach, int(row // TILE) - reach, 2 * reach + 1, 2 * reach + 1)
    if (int(column // TILE), int(row // TILE)) not in tiles.names:
        return None
    paved, white, light = (np.zeros(frame.shape, np.uint8) for _ in range(3))
    for y, x, image in tiles.images(frame):
        here = np.s_[y:y + TILE, x:x + TILE]
        paved[here] = flat_map.near(image, tiles.flat.concrete, 14) | tiles.flat.marks(image)
        white[here] = (image[:, :, :3].min(2) >= WHITE)
        light[here] = image[:, :, 0]            # sand has little blue: only the white lines have more than the concrete
    return cv2.morphologyEx(paved, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)), white, light, frame, 1000 / beside


def thresholds(white):
    """The middles of the white blocks: the stripes at the ends of a runway run together, and make one."""
    count, _, stats, middles = cv2.connectedComponentsWithStats(cv2.morphologyEx(white, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8)))
    return middles[1:][stats[1:, cv2.CC_STAT_AREA] >= BLOCK_LEAST]


def between(ground, name, turn, wanted):
    """The runways that go by a name, best first: their two ends in pixels. Each goes from a white block to another, over concrete
    all the way. The most dashes along the way tell it from a way across two runways, and its ends are the furthest blocks on its line."""
    paved, white, light, _, metres = ground
    ends = thresholds(white)
    found = []
    for i, start in enumerate(ends):
        way = ends[i + 1:] - start
        long = np.hypot(*way.T) * metres
        heading = np.degrees(np.arctan2(way[:, 0], -way[:, 1])) - turn
        askew = np.abs((heading - 10 * name + 90) % 180 - 90)
        for j in np.flatnonzero((long >= LEAST_M) & (long <= 2 * REACH_M) & (askew <= ASKEW)):
            count = int(long[j] / metres)
            points = start + np.linspace(0, 1, count)[:, None] * way[j]
            side = np.array([-way[j][1], way[j][0]]) / (long[j] / metres)
            on = min(read(paved, points + k * side).mean() for k in (-1.5, 0, 1.5))
            if on < PAVED:
                continue
            lines = np.stack([read(light, points + k * side) for k in (-3, -2, 0, 2, 3)]).astype(float)
            dashes = float((lines[2] > lines[[0, 1, 3, 4]].mean(0) + DASH).mean())
            found.append((long[j], dashes, start, ends[i + 1 + j]))
    kept = []
    for _, _, start, end in sorted(found, key=lambda one: -one[0] * one[1]):
        if all(off((start + end) / 2, other) * metres > APART_M and turned(start, end, other) <= PARALLEL for other in kept):
            same = [one for one in found if max(off(one[2], (start, end)), off(one[3], (start, end))) * metres <= ALIGNED_M]
            kept.append(max(same, key=lambda one: one[0])[2:])
    return kept[:wanted]


def strips(ground, name, turn, wanted, at, others, across=STRIP, narrowest_m=NARROWEST_M, widest_m=math.inf, kept=()):
    """The same where nothing is drawn on the concrete: the longest straight strips, from end to end along their middle. `at`: where the
    airfield is, `others`: the other airfields, whose ground is theirs; `across`, in pixels; `kept`, the runways that are known."""
    paved, _, _, _, metres = ground
    places = np.argwhere(paved)[:, ::-1].astype(float)
    away = np.hypot(*(places - at).T)
    of_others = [np.hypot(*(places - other).T) for other in others]
    places = places[(away * metres <= OWN_M) & ~np.any([(far < away) & (far * metres < THEIRS_M) for far in [away, *of_others]], 0)]
    headings = np.radians(10 * name + turn + np.arange(-ASKEW_THEN, ASKEW_THEN + TURN_BY, TURN_BY))
    kept = list(kept)
    for one in kept:
        places = places[[off(p, one) * metres > APART_M for p in places]]
    while len(kept) < wanted:
        found = max((longest(places, heading, across) for heading in headings), key=lambda one: one[0])
        if found[0] * metres < LEAST_M or not narrowest_m <= width_of(paved, *found[1]) * metres <= widest_m:
            break
        kept.append(found[1])
        places = places[[off(p, found[1]) * metres > APART_M for p in places]]
    return kept


def longest(places, heading, count):
    """The longest strip with a heading: how long it is, in pixels, on average over `count` lines side by side, and its two ends."""
    if not len(places):
        return 0, None
    way, side = np.array([math.sin(heading), -math.cos(heading)]), np.array([math.cos(heading), math.sin(heading)])
    along, across = np.round(places @ way).astype(int), np.round(places @ side).astype(int)
    low, left = along.min(), across.min()
    there = np.zeros((across.max() - left + 1, along.max() - low + 1), np.uint8)
    there[across - left, along - low] = 1
    there = cv2.morphologyEx(there, cv2.MORPH_CLOSE, np.ones((1, HOLE + 1), np.uint8))
    runs = np.zeros(there.shape, np.int32)
    runs[:, 0] = there[:, 0]
    for k in range(1, there.shape[1]):
        runs[:, k] = (runs[:, k - 1] + 1) * there[:, k]
    best = cv2.boxFilter(runs.max(1).astype(np.float32)[:, None], -1, (1, count), normalize=True, borderType=cv2.BORDER_CONSTANT)[:, 0]
    line = int(best.argmax())
    beside = range(max(0, line - count // 2), min(len(runs), line + count // 2 + 1))
    one = max(beside, key=lambda row: runs[row].max())
    last = int(runs[one].argmax())
    middle = side * (line + left)
    return float(best[line]), (middle + way * (last - runs[one, last] + 1 + low), middle + way * (last + low))


def off(point, line):
    """How far a point is from a line."""
    way = line[1] - line[0]
    x, y = point - line[0]
    return abs(way[0] * y - way[1] * x) / np.hypot(*way)


def turned(start, end, other):
    """Degrees between two lines."""
    (a, b), (c, d) = end - start, other[1] - other[0]
    return abs((math.degrees(math.atan2(b, a) - math.atan2(d, c)) + 90) % 180 - 90)


def width_of(paved, start, end):
    """The usual width of the concrete across a runway, in pixels: where taxiways join it, it is wider."""
    way = (end - start) / np.hypot(*(end - start))
    points = start + np.arange(0, np.hypot(*(end - start)), 2)[:, None] * way
    across = np.stack([read(paved, points + k / 2 * np.array([-way[1], way[0]])) for k in range(-30, 31)], 1)
    left, right = np.argmax(across[:, 30::-1] == 0, 1), np.argmax(across[:, 30:] == 0, 1)
    narrow = ((left + right - 1) / 2)[(left > 0) & (right > 0)]
    return float(np.percentile(narrow, 20)) if len(narrow) else math.inf


def measured(airfield, tiles, theatre, airfields=()):
    """The runways of an airfield that are seen on the tiles: names and shapes, in the same order. `airfields`: those of the map."""
    ground = around(tiles, theatre, (airfield['x'], airfield['z']))
    if ground is None:
        return [], []
    paved, _, _, frame, metres = ground
    # the north of the tiles is not that of DCS
    seen = [np.array([float(v) for v in to_pixels(theatre, one['x'], one['z'], frame.zoom)]) - [frame.left * TILE, frame.top * TILE]
            for one in [airfield, *(one for one in airfields if one['id'] != airfield['id'])]]
    at, others = seen[0], [one for one in seen[1:] if np.hypot(*(one - seen[0])) * metres < 2 * OWN_M]
    low, high = frame.to_metres(theatre, np.stack([at, at - [0, 100]]))
    turn = EAST.get(theatre, 0) - math.degrees(math.atan2(high[1] - low[1], high[0] - low[0]))
    by_way, pairs = {}, []
    marked = tiles.flat.marks is not flat_map.GREEN.marks
    for runway in airfield['runways']:
        by_way.setdefault(number(runway) % 18, []).append(runway)
    for way, runways in by_way.items():
        lines = between(ground, way, turn, len(runways)) if marked else strips(ground, way, turn, len(runways), at, others)
        shapes = [shape(frame.to_metres(theatre, np.stack([start, end])), width_of(paved, start, end) * metres, way, STRIPES_M * marked)
                  for start, end in lines]
        if theatre in SMALL_TOO:
            shapes += [shape(frame.to_metres(theatre, np.stack([start, end])), width_of(paved, start, end) * metres, way, 0)
                       for start, end in strips(ground, way, turn, len(runways), at, others, SMALL, SMALL_M, WIDEST_M, lines)[len(lines):]]
        # from left to right for who looks that way; a runway named the other way round has its right on the other side
        shapes.sort(key=lambda g: g['z'] * math.cos(g['course']) + g['x'] * math.sin(g['course']))
        ranks = sorted(runways, key=lambda r: SIDES.get(r['start'][-1], 0) * (1 if number(r) < 18 else -1))
        for runway, one in zip(ranks, shapes):
            pairs.append((runway, one if number(runway) < 18 else {**one, 'course': one['course'] - math.pi}))
    pairs.sort(key=lambda pair: airfield['runways'].index(pair[0]))
    return [runway for runway, _ in pairs], [one for _, one in pairs]


def number(runway):
    """10 for 10L-28R."""
    return int(runway['start'].strip('LCR')) % 36


def shape(ends, width, way, more_m=STRIPES_M):
    """A runway as the game gives it, headed as the number `way` says; `more_m`, what it has beyond its two ends."""
    (x0, z0), (x1, z1) = ends
    heading = math.degrees(math.atan2(z1 - z0, x1 - x0)) % 360
    heading = heading if abs((heading - 10 * way + 180) % 360 - 180) < 90 else heading - 180
    return {'x': (x0 + x1) / 2, 'z': (z0 + z1) / 2, 'course': -math.radians(heading % 360),
            'length': math.hypot(x1 - x0, z1 - z0) + more_m, 'width': width if width <= WIDEST_M else WIDTH_M}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', required=True, choices=sorted(DRAWN_FLAT))
    p.add_argument('--pydcs', help='the folder of the package dcs, when it is not installed')
    p.add_argument('--fork', metavar='COMMIT', help='that folder is of dcs-retribution/pydcs, at this commit')
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--out', required=True)
    a = p.parse_args()
    airfields, version = airfields_of(a.pydcs, a.theatre)
    tiles = Tiles(a.tiles, a.zoom, flat_map.drawing_of(a.theatre))
    for airfield in airfields:
        named = airfield['runways']
        airfield['runways'], airfield['runway_geometry'] = measured(airfield, tiles, a.theatre, airfields)
        print(f'{airfield["id"]:3} {airfield["name"]:20}', '; '.join(
            f'{r["name"]} {math.degrees(-g["course"]) % 360:.1f} deg, {g["length"]:.0f} x {g["width"]:.0f} m, '
            f'{math.hypot(g["x"] - airfield["x"], g["z"] - airfield["z"]):.0f} m away'
            for r, g in zip(airfield['runways'], airfield['runway_geometry'])), '' if len(airfield['runways']) == len(named) else
            f'NOT FOUND: {len(named) - len(airfield["runways"])}')
    with open(a.out, 'w', encoding='utf-8') as f:
        source = FORK.format(a.fork) if a.fork else SOURCE.format(version)
        json.dump({'format': 'dcs-airfields-v1', 'source': source, 'airdromes': airfields}, f)


if __name__ == '__main__':
    main()
