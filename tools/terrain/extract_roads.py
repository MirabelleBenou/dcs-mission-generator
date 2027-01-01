"""Reads every road of the F10 map tiles, and makes a network of them.

The skeleton of the drawn roads is cut wherever something is drawn over them: a bridge deck, a name, trees. The cuts are closed when
two dead ends face each other, close by or at the two ends of a long bridge, when a dead end almost touches another road, or when a
line darker than the ground, under the trees, leads from a dead end to a road. Short dead ends and small islands are dropped.
Distances below are in pixels of zoom 14 (7.8 m on Syria, 6 m on Germany) unless they say metres.

    python3 extract_roads.py --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" --out roads_fine.npz
"""
import argparse
from collections import Counter, defaultdict

import cv2
import numpy as np
from scipy.spatial import cKDTree
from skimage.graph import MCP_Geometric

import flat_map
from graph import components, groups, join_chains
from lines import length, simplify
from skeleton import deck_mask, read_roads, road_colours, road_mask, skeleton, trace
from theatres import GRIDS
from tiles import TILE, Tiles

SAME_NODE = 2.5
GAP = 26                    # between two dead ends that face each other
FACING = 0.86               # cosine of the angle allowed
CLOSE, AHEAD = 12, 0.2      # on a flat map: pixels, cosine
TOUCH = 7                   # between a dead end and the side of another road
DARK_REACH = 95
DARK_SURE, DARK_LIKELY = 7, 4
STUB_M = 60
ISLAND_M = 1500
TOLERANCE_M = 7
DECK_LONGEST = 420          # 2.5 km
DECK_REACH = 6              # between the end of the road and the deck
BESIDE_END = 8              # between the end of the road, that fades, and that of its bridge, drawn alone
AHEAD_OF_END, DECKED = 2, 0.5        # pixels beside the way from one end to the other; least share of it that is dark under a bridge
UNDER = 7                   # a road that passes under a bridge is drawn over it, and cuts it
MAIN_SHARE = 0.6
SIDE = 40                   # tiles along a side of the squares worked at a time: 1.5 GB of memory


def network(lines):
    """Edges (a, b, line, True) between numbered nodes; ends closer than SAME_NODE are one node."""
    lines = [line for line in lines if len(line) > 1]
    if not lines:
        return []
    ends = np.array([p for line in lines for p in (line[0], line[-1])], float)
    node = groups(len(ends), cKDTree(ends).query_pairs(SAME_NODE, output_type='ndarray'))
    edges = [(int(node[2 * i]), int(node[2 * i + 1]), line, True) for i, line in enumerate(lines)]
    return join_chains([e for e in edges if e[0] != e[1] or len(e[2]) >= 8])


def dead_ends(edges):
    """Where a road stops: (node, last point, direction it was going, edge, whether it is the last point of the edge)."""
    degree = Counter(n for e in edges for n in e[:2])
    out = []
    for i, (a, b, line, _) in enumerate(edges):
        for node, points, last in ((a, line[::-1], False), (b, line, True)):
            if degree[node] == 1:
                way = (points[-1] - points[max(0, len(points) - 9)]).astype(float)
                out.append((node, points[-1].astype(float), way / (np.hypot(*way) or 1), i, last))
    return out


def close_gaps(edges, flat=False, ford=None, most=GAP):
    """Joins the dead ends that face each other, the nearest first. Gives the edges, and the dead ends left over.

    On a flat map nothing hides a road, and two ends that are close need only be one ahead of the other: its tiles do not meet exactly.
    `ford`: says of two places that nothing is drawn between them but water; `most`: the longest gap, in pixels.
    """
    ends = dead_ends(edges)
    places = np.array([e[1] for e in ends])
    pairs = []
    for i, j in cKDTree(places).query_pairs(most):
        way = places[j] - places[i]
        gap = np.hypot(*way)
        if ends[i][3] == ends[j][3] and gap < 4:
            continue
        facing = min(ends[i][2] @ way, -(ends[j][2] @ way)) / (gap or 1)
        if gap < 5 or facing > FACING or flat and gap <= CLOSE and facing > AHEAD:
            if not (ford and ford(places[i], places[j])):
                pairs.append((gap, i, j))
    taken, added = set(), []
    for _, i, j in sorted(pairs):
        if i not in taken and j not in taken:
            taken |= {i, j}
            added.append((ends[i][0], ends[j][0], places[[i, j]].round().astype(int), True))
    return edges + added, [e for i, e in enumerate(ends) if i not in taken]


def across_decks(edges, deck, flat=None, winding=True):
    """Joins the dead ends that face each other at the two ends of a bridge, along its deck, the nearest first.

    On a flat map, `flat` being its drawing, the decks are wide and clean: where the straight way stays on the deck, it is the way; and with
    `winding` false, the only one.
    """
    ends = dead_ends(edges)
    label = cv2.connectedComponents(cv2.dilate(deck, np.ones((UNDER, UNDER), np.uint8)), connectivity=8)[1]
    on = defaultdict(list)
    for i, (_, point, _, _, _) in enumerate(ends):
        column, row = point.astype(int)
        around = label[max(0, row - DECK_REACH):row + DECK_REACH + 1, max(0, column - DECK_REACH):column + DECK_REACH + 1]
        for k in np.unique(around[around > 0]):
            on[k].append(i)
    pairs = []
    for group in on.values():
        for k, i in enumerate(group):
            for j in group[k + 1:]:
                way = ends[j][1] - ends[i][1]
                gap = np.hypot(*way)
                if 0 < gap <= DECK_LONGEST and min(ends[i][2] @ way, -(ends[j][2] @ way)) / gap > (flat.turn if flat else 0.7):
                    pairs.append((gap, i, j))
    taken, added = set(), []
    for _, i, j in sorted(set(pairs)):
        if i in taken or j in taken:
            continue
        path = _straight_path(deck, ends[i][1], ends[j][1]) if flat else None
        path = _deck_path(deck, ends[i][1], ends[j][1]) if path is None and winding else path
        if path is not None:
            taken |= {i, j}
            added.append((ends[i][0], ends[j][0], path, True))
    return join_chains(edges + added)


def _straight_path(deck, start, end):
    """The straight way between two points, or None when it leaves the deck."""
    count = max(2, int(np.abs(end - start).max()) + 1)
    path = np.linspace(start, end, count).round().astype(int)
    inner = path[DECK_REACH:-DECK_REACH] if len(path) > 4 * DECK_REACH else path[1:-1]
    return path if len(inner) and deck[inner[:, 1], inner[:, 0]].mean() >= 0.9 else None


def _deck_path(deck, start, end):
    """The way along a deck between two points, or None when it leaves the deck or goes round."""
    corner = np.maximum(np.minimum(start, end).astype(int) - 12, 0)
    column, row = np.maximum(start, end).astype(int) + 13
    window = deck[corner[1]:row, corner[0]:column]
    finder = MCP_Geometric(np.where(window > 0, 1.0, 5.0))
    (a, b), (c, d) = start.astype(int) - corner, end.astype(int) - corner
    finder.find_costs([(b, a)], [(d, c)])
    path = np.array(finder.traceback((d, c)))
    inner = path[DECK_REACH:-DECK_REACH] if len(path) > 4 * DECK_REACH else path
    if window[inner[:, 0], inner[:, 1]].mean() < 0.8 or len(path) > 1.3 * np.hypot(*(end - start)) + 2:
        return None
    return path[:, ::-1] + corner


class Vertices:
    """Every vertex of a network, to be found from a point."""

    def __init__(self, edges):
        self.points = np.concatenate([e[2] for e in edges])
        self.edge = np.repeat(np.arange(len(edges)), [len(e[2]) for e in edges])
        self.place = np.concatenate([np.arange(len(e[2])) for e in edges])
        self.tree = cKDTree(self.points)


def attach(edges, joints):
    """Ties dead ends to the side of other edges: joints are {edge: [(place of the vertex, node, line to that vertex)]}."""
    free = max(n for e in edges for n in e[:2]) + 1
    out = []
    for i, (a, b, line, flag) in enumerate(edges):
        start = 0
        for place, node, link in sorted(joints.get(i, []), key=lambda j: j[:2]):
            if start < place < len(line) - 1:
                out += [(a, free, line[start:place + 1], flag), (node, free, link, flag)]
                a, start, free = free, place, free + 1
            else:
                out.append((node, a if place <= start else b, link, flag))
        out.append((a, b, line[start:], flag))
    return join_chains(out)


def touching(edges, ends):
    """Ties each dead end that almost touches another road, ahead of it."""
    near = Vertices(edges)
    joints = defaultdict(list)
    for node, point, way, edge, _ in ends:
        found = near.tree.query_ball_point(point, TOUCH)
        for k in sorted(found, key=lambda k: (np.hypot(*(near.points[k] - point)), k)):
            step = near.points[k] - point
            gap = np.hypot(*step)
            if near.edge[k] == edge or (gap > 3 and way @ step / gap < 0.5):
                continue
            joints[int(near.edge[k])].append((int(near.place[k]), node, np.stack([point, near.points[k]]).round().astype(int)))
            break
    return attach(edges, joints)


def dark_paths(edges, light):
    """Under the trees a road is a line hardly darker than the ground: follows it from each dead end to the nearest road."""
    near = Vertices(edges)
    joints = defaultdict(list)
    for node, point, way, edge, last in dead_ends(edges):
        here = len(edges[edge][2]) - 1 if last else 0
        found = np.array(near.tree.query_ball_point(point, 0.95 * DARK_REACH))
        found = found[(near.edge[found] != edge) | (np.abs(near.place[found] - here) >= 1.6 * DARK_REACH)]
        joint = _dark_path(light, point, way, near.points[found]) if len(found) else None
        if joint is not None:
            k = found[joint[0]]
            joints[int(near.edge[k])].append((int(near.place[k]), node, joint[1]))
    return attach(edges, joints)


def _dark_path(light, point, way, targets):
    """The cheapest way to one of the targets when most of it is dark, not much longer than straight, and goes on ahead."""
    x, y = point.astype(int)
    corner = np.array([max(0, x - DARK_REACH), max(0, y - DARK_REACH)])
    window = light[corner[1]:y + DARK_REACH + 1, corner[0]:x + DARK_REACH + 1]
    if window.min() == window.max():
        return None
    darker = cv2.medianBlur(window, 15).astype(np.int16) - window
    cost = np.where(darker >= DARK_SURE, 1.0, np.where(darker >= DARK_LIKELY, 2.2, 9.0))
    finder = MCP_Geometric(cost)
    total, _ = finder.find_costs([(y - corner[1], x - corner[0])])
    column, row = (targets - corner).T
    price = np.where((column >= 0) & (row >= 0) & (column < cost.shape[1]) & (row < cost.shape[0]), 0, np.inf)
    price = price + total[row.clip(0, cost.shape[0] - 1), column.clip(0, cost.shape[1] - 1)]
    best = int(price.argmin())
    if not np.isfinite(price[best]):
        return None
    path = np.array(finder.traceback((row[best], column[best])))
    dark = (darker[path[:, 0], path[:, 1]] >= DARK_LIKELY).mean()
    if len(path) < 4 or dark < 0.78 or len(path) > 1.7 * np.hypot(*(targets[best] - point)) + 6:
        return None
    path = path[:, ::-1] + corner
    start = path[min(12, len(path) - 1)] - point
    if np.hypot(*start) and way @ start / np.hypot(*start) < 0.2:
        return None
    return best, path


def prune(edges, metres, stub=STUB_M, island=ISLAND_M):
    """Drops short dead ends, three times over, then the parts of the network too small to matter."""
    for _ in range(3):
        degree = Counter(n for e in edges for n in e[:2])
        edges = join_chains([e for e in edges if min(degree[e[0]], degree[e[1]]) > 1 or length(e[2]) * metres >= stub])
    if not edges:
        return edges
    label, size = components(max(n for e in edges for n in e[:2]) + 1, edges)
    return [e for e in edges if size[label[e[0]]] * metres > island]


def own_part(square, line):
    """The parts of a line of pixels that belong to a square, in pixels of the whole.

    A point beyond the eastern or the southern side is kept too, when the line goes there: the next square starts at that point.
    """
    line = line + square.offset
    low = square.offset + (np.array(square.frame.shape[::-1]) - square.own.shape[::-1]) // 2
    high = low + square.own.shape[::-1]
    mine = ((line >= low) & (line < high)).all(1)
    if mine.all():
        return [line]
    after = (line >= low).all(1) & ~mine
    edge = np.flatnonzero(np.diff(np.concatenate([[False], mine, [False]]).astype(np.int8)))
    out = []
    for i, j in zip(edge[0::2], edge[1::2]):
        out.append(line[i - int(i > 0 and after[i - 1]):j + int(j < len(line) and after[j])])
    return out


def smooth(line):
    """Takes the staircase out of a line of pixels."""
    out = line.astype(float)
    if len(line) >= 5:
        weights = np.array([1, 2, 3, 2, 1]) / 9
        out[2:-2] = np.stack([np.convolve(line[:, k], weights, 'valid') for k in (0, 1)], 1)
    return out


def in_metres(edges, frame, theatre, tolerance=TOLERANCE_M):
    """The lines in DCS metres; the ends that share a node share a point."""
    if not edges:
        return []
    ends = defaultdict(list)
    for a, b, line, _ in edges:
        ends[a].append(line[0])
        ends[b].append(line[-1])
    nodes = sorted(ends)
    place = dict(zip(nodes, frame.to_metres(theatre, np.array([np.mean(ends[n], 0) for n in nodes]))))
    out = []
    for a, b, line, _ in edges:
        line = frame.to_metres(theatre, smooth(line))
        line[0], line[-1] = place[a], place[b]
        out.append(simplify(line, tolerance))
    return out


class Fords:
    """Where a map draws only the two ends of some bridges: what it has between two places, water alone or a bridge."""

    def __init__(self, square):
        flat = square.tiles.flat
        self.water, ends, self.dark = (np.zeros(square.frame.shape, np.uint8) for _ in range(3))
        for y, x, image in square.images():
            part = np.s_[y:y + TILE, x:x + TILE]
            self.water[part], ends[part], self.dark[part] = flat.wet(image), flat.abutments(image), flat.dark(image)
        self.dark = cv2.dilate(self.dark, np.ones((3, 3), np.uint8))
        # a road may fade before its bridge: the mark is beside its end, or further on the way to the water
        self.beside, self.ahead = (cv2.dilate(ends, np.ones((2 * reach + 1,) * 2, np.uint8)) for reach in (BESIDE_END, AHEAD_OF_END))

    def _along(self, mask, start, end):
        column, row = np.linspace(start, end, int(np.abs(np.subtract(end, start)).max()) + 1).round().astype(int).T
        return mask[row, column] > 0

    def is_wet(self, start, end):
        return self._along(self.water, start, end).any()

    def is_decked(self, start, end):
        """Is the most of what is over the water, from one bank to the other, as dark as a deck?"""
        dark, over = (self._along(mask, start, end) for mask in (self.dark, self.water))
        river = np.flatnonzero(dark | over)
        return dark[river[0]:river[-1] + 1].mean() >= DECKED if len(river) else False

    def is_span(self, start, end):
        wet = np.flatnonzero(self._along(self.water, start, end))
        if not len(wet):
            return False
        ahead, beside = (self._along(mask, start, end) for mask in (self.ahead, self.beside))
        return bool((beside[0] or ahead[:wet[0] + 1].any()) and (beside[-1] or ahead[wet[-1]:].any()))

    def __call__(self, start, end):
        return self.is_wet(start, end) and not self.is_span(start, end) and not self.is_decked(start, end)


def road_edges(square, wide, spans):
    """The roads of a square, in pixels of its frame. On a flat map, the middle of the main ones is added to `wide`, and to `spans` the two
    ends of the bridges of which the map draws nothing else."""
    flat = square.tiles.flat
    marks, light = read_roads(square.frame, square.images(), flat.roads if flat else road_colours)
    thin = skeleton(flat_map.road_mask(marks, flat_map.decks(square), flat.coast) if flat else road_mask(marks))
    if flat:
        there = np.argwhere(flat_map.wide(marks, thin, flat.wide))[:, ::-1]
        wide.append(there[square.owns(there)] + square.offset)
    lines = trace(thin)
    del marks, thin
    edges = network(lines) if lines else []
    if not edges:
        return edges
    ford = Fords(square) if flat and flat.abutments else None
    # a pixel of zoom 16 is a quarter of one of zoom 14, and the trees that cut a road are as large
    joined = close_gaps(edges, flat, ford, GAP * max(1, 2 ** (square.frame.zoom - 15)))[0]
    if ford:
        spans += [line + square.offset for _, _, line, _ in joined[len(edges):]
                  if ford.is_span(*line) and not ford.is_decked(*line) and square.owns(line.mean(0)[None])[0]]
    edges = across_decks(joined, flat_map.deck_mask(square) if flat else deck_mask(square), flat)
    if flat:                    # there a road is drawn over the trees
        return touching(edges, dead_ends(edges))
    return dark_paths(touching(edges, dead_ends(edges)), light)


def main_roads(edges, wide):
    """Which edges are drawn wide on most of their length."""
    tree = cKDTree(np.concatenate(wide))
    return [np.mean(tree.query(line, distance_upper_bound=SAME_NODE)[0] <= SAME_NODE) >= MAIN_SHARE for _, _, line, _ in edges]


def read_lines(tiles, side, edges_of_square):
    """What a function reads on every square, as one set of edges in pixels of the whole."""
    lines = []
    for square in tiles.squares(side):
        edges = edges_of_square(square)
        if square.frame == square.own:
            return edges
        lines += [part.astype(np.int32) for e in edges for part in own_part(square, e[2])]
    return network(lines)


def metres_per_pixel(frame, theatre):
    """At the centre of a frame."""
    centre = np.array([[0.0, 0.0], [1.0, 1.0]]) + np.array(frame.shape[::-1]) / 2
    return np.hypot(*np.diff(frame.to_metres(theatre, centre), axis=0)[0]) / np.sqrt(2)


def extract(theatre, tiles, zoom, side=SIDE, tolerance=TOLERANCE_M):
    """The roads of the tiles as lines in DCS metres that meet at their ends, and the edge of the zone they cover."""
    lines, zones, *_ = extract_with_main(theatre, tiles, zoom, side, tolerance)
    return lines, zones[0]


def still_there(spans, edges):
    """The bridges of which the road was kept: a short road that leads nowhere goes, and its bridge with it."""
    spans = np.array(spans, float).reshape(-1, 2, 2)
    if not len(spans):
        return spans
    away = cKDTree(np.concatenate([line for _, _, line, _ in edges])).query(spans.reshape(-1, 2))[0]
    return spans[(away <= SAME_NODE).reshape(-1, 2).all(1)]


def extract_with_main(theatre, tiles, zoom, side, tolerance, pieces=None):
    """The same, and on a flat map which lines are main roads, and the ends of the bridges that it draws by these alone, in metres."""
    tiles = Tiles(tiles, zoom, flat_map.drawing_of(theatre))
    wide, spans = [], []
    edges = prune(read_lines(tiles, side, lambda square: road_edges(square, wide, spans)), metres_per_pixel(tiles.frame, theatre))
    main = main_roads(edges, wide) if tiles.flat else None
    ends = tiles.frame.to_metres(theatre, still_there(spans, edges).reshape(-1, 2)).reshape(-1, 2, 2).round(1)
    return in_metres(edges, tiles.frame, theatre, tolerance), tiles.outlines(theatre, pieces), main, ends


def tile_parser(description):
    """The command line of the tools that read lines on the tiles."""
    p = argparse.ArgumentParser(description=description, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', default='Syria', choices=GRIDS)
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--source', required=True, help='the name of the tiles, for the header')
    p.add_argument('--side', type=int, default=SIDE, help='tiles along a side of the squares worked at a time')
    p.add_argument('--tolerance', type=float, default=TOLERANCE_M, help='how far, in metres, a line may be from what was read')
    p.add_argument('--pieces', type=int, metavar='TILES',
                   help='the tiles make several pieces: each of at least so many tiles is a zone; without it, only the largest')
    p.add_argument('--out', required=True)
    return p


def write_lines(path, lines, zones, source, main=None, spans=()):
    """The lines, and the zones they were read in, one after the other."""
    print(f'{len(lines)} edges, {sum(map(length, lines)) / 1000:.0f} km')
    np.savez_compressed(path, points=np.concatenate([np.zeros((0, 2)), *lines]).round(2), counts=[len(line) for line in lines],
                        zone=np.concatenate(zones), zone_counts=[len(zone) for zone in zones], source=source,
                        **({} if main is None else {'main': main}), **({'spans': spans} if len(spans) else {}))


def main():
    a = tile_parser(__doc__).parse_args()
    lines, zones, main, spans = extract_with_main(a.theatre, a.tiles, a.zoom, a.side, a.tolerance, a.pieces)
    write_lines(a.out, lines, zones, a.source, main, spans)


if __name__ == '__main__':
    main()
