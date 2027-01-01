"""The power lines: those of the map file of the game, or those read on the map tiles.

    python3 power_lines.py --theatre Syria --map <Syria.sup5> --decoder <layers/ of DCS Airfield Charts> --out <sections>
    python3 power_lines.py --theatre PersianGulf --tiles <lines.npz> --out <sections>

The map file (`Mods/terrains/<theatre>/map/<theatre>.sup5`) has them in its layer ELT. A place of a line that has an altitude there is a
pylon: DCS gives one for each that was looked at. Elsewhere the file only has where the line bends. `--pylons` adds those that a survey
found in the game: a text of `x;y;height` a line, the height in metres or nothing.

The section is JSON: a list of lines, each a list of places. `[x, y]` is a bend, `[x, y, height]` a pylon, its height 0 when nobody knows it.
"""
import sys

import numpy as np
from scipy.spatial import cKDTree

from graph import build
from lines import at, distances, length
from roads import read_fine
from theatres import grid_of, section_parser, write_json_section

LAYER = 'ELT'
SAME_PLACE_M = 2
ON_LINE_M = 40              # a pylon of the game is this close to the line that it carries
LEAST_M = 300               # what is shorter and touches nothing carries nothing anywhere


def read_map(path, decoder):
    """The lines of the map file, as its blocks have them, and the places of their pylons."""
    sys.path.insert(0, decoder)
    import sup5
    whole = sup5.read(path)
    origins = {(group.layer, group.index): group.origin for group in whole.groups}
    blocks = {}
    for one in whole.objects:
        if one.name == LAYER and one.primitive == 'LINELIST':
            places = np.array(one.vertices, float).reshape(-1, 3)
            east, north = places[:, 2] + origins[one.layer, one.group][1], places[:, 0] + origins[one.layer, one.group][0]
            blocks.setdefault(one.layer, []).append((np.stack([north, east], 1), places[:, 1], np.array(one.indices).reshape(-1, 2)))
    if not blocks:
        raise SystemExit(f'{path}: no layer {LAYER}; that this map has no power line is not known for all that')
    # each level of zoom has them all, cut in larger pieces as one goes up
    found = blocks[max(blocks, key=lambda layer: (round(sum(length(p) for p, _, _ in blocks[layer]), -4), layer))]
    lines = [places[piece] for places, _, pairs in found for piece in runs(pairs)]
    return lines, np.concatenate([places[heights != 0] for places, heights, _ in found])


def runs(pairs):
    """The segments of a block that follow each other, as lists of places."""
    cuts = np.flatnonzero(pairs[1:, 0] != pairs[:-1, 1]) + 1
    return [np.append(part[:, 0], part[-1, 1]) for part in np.split(pairs, cuts)]


def joined(lines, grid):
    """The pieces in one where they meet end to end, what is on the map of each, without the lonely crumbs."""
    _, edges = build([part for line in lines for part in on_map(line, grid)])
    ends = np.bincount([node for edge in edges for node in edge[:2]])
    return [line for a, b, line, _ in edges if length(line) >= LEAST_M or max(ends[a], ends[b]) > 1]


def on_map(line, grid):
    """The parts of a line whose places are on the map."""
    inside = grid.contains(line[:, 0], line[:, 1])
    cuts = np.flatnonzero(np.diff(inside.astype(int))) + 1
    return [part for part, kept in zip(np.split(line, cuts), np.split(inside, cuts)) if kept[0] and len(part) > 1]


def read_pylons(path):
    """What a survey found: places, and heights, 0 when it has none."""
    with open(path, encoding='utf-8') as f:
        rows = [line.strip().split(';') for line in f if line.strip()]
    return np.array([[float(x), float(y)] for x, y, *_ in rows]), np.array([float(rest[0] or 0) if rest else 0 for _, _, *rest in rows])


def with_pylons(lines, places, heights):
    """Each line as [x, y] and [x, y, height], the pylons found near it put on it; and how many of them belong to no line."""
    out, used = [], np.zeros(len(places), bool)
    tree = cKDTree(places) if len(places) else None
    for line in lines:
        rows = {round(mark, 1): (point, None) for mark, point in zip(distances(line), line)}
        for k in near(tree, line) if tree else []:
            mark, away = place_on(line, places[k])
            if away <= ON_LINE_M:
                used[k] = True
                # a bend where a pylon stands is that pylon
                rows = {m: row for m, row in rows.items() if row[1] is not None or abs(m - mark) > SAME_PLACE_M or m in (0, max(rows))}
                close = [m for m in rows if abs(m - mark) <= SAME_PLACE_M]
                rows[close[0] if close else round(mark, 1)] = (rows[close[0]][0] if close else at(line, mark)[0], heights[k])
        out.append([[*point.round().astype(int).tolist(), *([] if height is None else [round(float(height))])]
                    for _, (point, height) in sorted(rows.items())])
    return out, int(np.count_nonzero(~used))


def near(tree, line):
    """The pylons that may be on a line, by circles around its segments."""
    middles, halves = (line[1:] + line[:-1]) / 2, np.hypot(*np.diff(line, axis=0).T) / 2
    return sorted({k for middle, half in zip(middles, halves) for k in tree.query_ball_point(middle, half + ON_LINE_M)})


def place_on(line, point):
    """How far along a line the nearest place to a point is, and how far that is from the point."""
    steps = np.diff(line, axis=0)
    square = np.maximum((steps ** 2).sum(1), 1e-9)
    share = np.clip(((point - line[:-1]) * steps).sum(1) / square, 0, 1)
    away = np.hypot(*(line[:-1] + share[:, None] * steps - point).T)
    k = int(away.argmin())
    return float(distances(line)[k] + share[k] * np.sqrt(square[k])), float(away[k])


def main():
    p = section_parser(__doc__)
    where = p.add_mutually_exclusive_group(required=True)
    where.add_argument('--map', help='the map file of the game, .sup5')
    where.add_argument('--tiles', help='the lines read on the map tiles, from extract_power_lines.py')
    p.add_argument('--decoder', help='with --map: the directory `layers` of DCS Airfield Charts, where sup5.py is')
    p.add_argument('--pylons', help='the pylons that a survey found in the game: x;y;height')
    a = p.parse_args()
    grid, meta = grid_of(a), {}
    if a.map:
        if not a.decoder:
            p.error('--map needs --decoder')
        found, pylons = read_map(a.map, a.decoder)
        sources = [f'DCS World map file {a.map.replace(chr(92), "/").split("/")[-1]}, layer {LAYER}']
    else:
        zones, found, sources = read_fine([a.tiles])
        pylons, meta = np.zeros((0, 2)), {'zones': [zone.round().astype(int).tolist() for zone in zones]}
    heights = np.zeros(len(pylons))
    if a.pylons:
        more, high = read_pylons(a.pylons)
        # the survey knows better than the map file where they are, and how high
        alone = cKDTree(more).query(pylons)[0] > ON_LINE_M if len(pylons) else np.zeros(0, bool)
        pylons, heights = np.concatenate([more, pylons[alone]]), np.concatenate([high, heights[alone]])
    lines, lost = with_pylons(joined(found, grid), pylons, heights)
    places = [place for line in lines for place in line]
    print(f'{sum(length(np.array([p[:2] for p in line], float)) for line in lines) / 1000:.0f} km in {len(lines)} lines, '
          f'{sum(len(p) == 3 for p in places)} pylons of {len(places)} places; {lost} pylons of no line')
    write_json_section(a.out, 'lines', lines, sources, meta)


if __name__ == '__main__':
    main()
