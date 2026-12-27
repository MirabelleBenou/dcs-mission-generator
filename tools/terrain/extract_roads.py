"""Reads every road of the F10 map tiles, and makes a network of them.

The skeleton of the drawn roads is cut wherever something is drawn over them: a bridge deck, a name, trees. The cuts are closed when
two dead ends face each other, when a dead end almost touches another road, or when a line darker than the ground, under the trees,
leads from a dead end to a road. Short dead ends and small islands are dropped. Distances below are in pixels of zoom 14 (7.8 m)
unless they say metres.

    python3 extract_roads.py --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" --out roads_fine.npz
"""
import argparse
from collections import Counter, defaultdict

import cv2
import numpy as np
from scipy.spatial import cKDTree
from skimage.graph import MCP_Geometric

from graph import components, groups, join_chains
from lines import length, simplify
from skeleton import read_roads, road_mask, skeleton, trace
from theatres import GRIDS
from tiles import open_tiles

SAME_NODE = 2.5
GAP = 26                    # between two dead ends that face each other
FACING = 0.86               # cosine of the angle allowed
TOUCH = 7                   # between a dead end and the side of another road
DARK_REACH = 95
DARK_SURE, DARK_LIKELY = 7, 4
STUB_M = 60
ISLAND_M = 1500
TOLERANCE_M = 7


def network(lines):
    """Edges (a, b, line, True) between numbered nodes; ends closer than SAME_NODE are one node."""
    lines = [line for line in lines if len(line) > 1]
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


def close_gaps(edges):
    """Joins the dead ends that face each other, the nearest first. Gives the edges, and the dead ends left over."""
    ends = dead_ends(edges)
    places = np.array([e[1] for e in ends])
    pairs = []
    for i, j in cKDTree(places).query_pairs(GAP):
        way = places[j] - places[i]
        gap = np.hypot(*way)
        if ends[i][3] == ends[j][3] and gap < 4:
            continue
        facing = min(ends[i][2] @ way, -(ends[j][2] @ way)) / (gap or 1)
        if gap < 5 or facing > FACING:
            pairs.append((gap, i, j))
    taken, added = set(), []
    for _, i, j in sorted(pairs):
        if i not in taken and j not in taken:
            taken |= {i, j}
            added.append((ends[i][0], ends[j][0], places[[i, j]].round().astype(int), True))
    return edges + added, [e for i, e in enumerate(ends) if i not in taken]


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


def prune(edges, metres):
    """Drops short dead ends, three times over, then the parts of the network too small to matter."""
    for _ in range(3):
        degree = Counter(n for e in edges for n in e[:2])
        edges = join_chains([e for e in edges if min(degree[e[0]], degree[e[1]]) > 1 or length(e[2]) * metres >= STUB_M])
    label, size = components(max(n for e in edges for n in e[:2]) + 1, edges)
    return [e for e in edges if size[label[e[0]]] * metres > ISLAND_M]


def smooth(line):
    """Takes the staircase out of a line of pixels."""
    out = line.astype(float)
    if len(line) >= 5:
        weights = np.array([1, 2, 3, 2, 1]) / 9
        out[2:-2] = np.stack([np.convolve(line[:, k], weights, 'valid') for k in (0, 1)], 1)
    return out


def in_metres(edges, frame, theatre):
    """The lines in DCS metres; the ends that share a node share a point."""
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
        out.append(simplify(line, TOLERANCE_M))
    return out


def extract(theatre, tiles, zoom):
    """The roads of the tiles as lines in DCS metres that meet at their ends, and the edge of the zone they cover."""
    frame, images = open_tiles(tiles, zoom)
    marks, light = read_roads(frame, images)
    edges = network(trace(skeleton(road_mask(marks))))
    del marks
    print(f'{len(edges)} edges in the skeleton')
    edges = touching(*close_gaps(edges))
    edges = dark_paths(edges, light)
    centre = np.array([[0.0, 0.0], [1.0, 1.0]]) + np.array(frame.shape[::-1]) / 2
    metres = np.hypot(*np.diff(frame.to_metres(theatre, centre), axis=0)[0]) / np.sqrt(2)
    edges = prune(edges, metres)
    return in_metres(edges, frame, theatre), frame.outline(theatre)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--theatre', default='Syria', choices=GRIDS)
    p.add_argument('--tiles', required=True)
    p.add_argument('--zoom', type=int, default=14)
    p.add_argument('--source', required=True, help='the name of the tiles, for the header')
    p.add_argument('--out', required=True)
    a = p.parse_args()
    lines, zone = extract(a.theatre, a.tiles, a.zoom)
    print(f'{len(lines)} edges, {sum(map(length, lines)) / 1000:.0f} km')
    np.savez_compressed(a.out, points=np.concatenate(lines).round(2), counts=[len(line) for line in lines], zone=zone, source=a.source)


if __name__ == '__main__':
    main()
