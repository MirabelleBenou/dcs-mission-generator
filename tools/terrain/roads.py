"""The road network: the main roads of the whole theatre, and every road where they were read on the map tiles.

The fine network wins inside its zones. The main roads are cut at the edge of a zone and tied to the fine road they meet there.
Outside, main roads are joined where they cross, and where one stops within JOIN_M of another. An edge is `main` when it follows
a main road of the map layers.

    python3 roads.py --layers <edition> --fine <roads_fine.npz>… --out <sections>
"""
import cv2
import numpy as np
from scipy.spatial import cKDTree

from graph import build, components
from layers import edition_of
from layers import lines as layer_lines
from lines import crossings, cut, length, sample, simplify
from packing import deltas, varints
from theatres import grid_of, section_parser, write_section

UNIT_M = 2
TOLERANCE_M = 5
JOIN_M = 50
SAME_ROAD_M = 25            # a main road and the same road read on the tiles are this close
MAIN_SHARE = 0.7
TIE_REACH_M = 3000          # how far into a zone a main road is followed to find the fine network
STEP_M = 10


def inside(points, zones):
    """Which points lie in one of the zones."""
    out = np.zeros(len(points), bool)
    for zone in zones:
        ring = zone.astype(np.float32)
        near = np.flatnonzero((points >= zone.min(0)).all(1) & (points <= zone.max(0)).all(1))
        out[near] |= np.array([cv2.pointPolygonTest(ring, (float(x), float(y)), False) >= 0 for x, y in points[near]], bool)
    return out


def runs(mask):
    """The [first, last] indices of each run of true values."""
    edge = np.flatnonzero(np.diff(np.concatenate([[False], mask, [False]]).astype(np.int8)))
    return list(zip(edge[0::2], edge[1::2] - 1))


def keep_where(lines, keep):
    """The parts of the lines whose points satisfy `keep`, cut to the metre step."""
    out = []
    for line in lines:
        points, _ = sample(line, STEP_M)
        out += [simplify(points[i:j + 1], 0.5) for i, j in runs(keep(points)) if j > i]
    return out


class Fine:
    """The lines read on the tiles, sampled to be found from a point."""

    def __init__(self, lines):
        self.lines = lines
        parts = [sample(line, 4) for line in lines]
        self.points = np.concatenate([p for p, _ in parts])
        self.along = np.concatenate([a for _, a in parts])
        self.line = np.repeat(np.arange(len(lines)), [len(p) for p, _ in parts])
        self.tree = cKDTree(self.points)
        self.cuts = {}

    def tie(self, points):
        """The first point that touches a fine road, tied to it: the points up to there, or None."""
        gap, k = self.tree.query(points)
        touch = np.flatnonzero(gap <= SAME_ROAD_M)
        if not len(touch):
            return None
        k = k[touch[0]]
        self.cuts.setdefault(int(self.line[k]), []).append(self.along[k])
        return np.concatenate([points[:touch[0]], self.points[k:k + 1]])


def outside_zones(lines, zones, fine):
    """The main roads out of the zones, tied to the fine roads at the edge; and how many ends found nothing to be tied to."""
    out, loose = [], 0
    reach = int(TIE_REACH_M / STEP_M)
    for line in lines:
        points, _ = sample(line, STEP_M)
        within = inside(points, zones)
        for i, j in runs(~within):
            piece = points[i:j + 1]
            if i > 0:
                head = fine.tie(points[max(0, i - reach):i][::-1])
                loose += head is None
                piece = piece if head is None else np.concatenate([head[::-1], piece])
            if j < len(points) - 1:
                tail = fine.tie(points[j + 1:j + 1 + reach])
                loose += tail is None
                piece = piece if tail is None else np.concatenate([piece, tail])
            if len(piece) > 1:
                out.append(simplify(piece, TOLERANCE_M))
    return out, loose


def links(lines, fine):
    """From each end that stops within JOIN_M of a main road (another one, or its own further on), a line to that road.

    Gives the lines, and where to cut the roads they reach.
    """
    parts = [sample(line, 5) for line in lines]
    points = np.concatenate([p for p, _ in parts])
    along = np.concatenate([a for _, a in parts])
    owner = np.repeat(np.arange(len(lines)), [len(p) for p, _ in parts])
    tree = cKDTree(points)
    found, cuts = [], {}
    for i, (line, (_, marks)) in enumerate(zip(lines, parts)):
        for end, here in ((line[0], 0.0), (line[-1], marks[-1])):
            if fine is not None and fine.tree.query(end)[0] < 0.01:
                continue
            near = np.array(tree.query_ball_point(end, JOIN_M))
            near = near[(owner[near] != i) | (np.abs(along[near] - here) > 3 * JOIN_M)]
            if len(near):
                k = near[np.argmin(np.hypot(*(points[near] - end).T))]
                cuts.setdefault(int(owner[k]), []).append(along[k])
                found.append(np.stack([end, points[k]]))
    return found, cuts


def split(lines, cuts):
    return [piece for i, line in enumerate(lines) for piece in cut(line, cuts.get(i, []))]


def main_network(lines, fine=None):
    """The main roads as lines that only meet at their ends."""
    added, cuts = links(lines, fine)
    pieces = split(lines, cuts)
    crossed = {}
    for i, m, j, n in crossings(pieces):
        crossed.setdefault(i, []).append(m)
        crossed.setdefault(j, []).append(n)
    return split(pieces, crossed) + added


def follow_main(lines, mains):
    """Which lines run along a main road."""
    tree = cKDTree(np.concatenate([sample(line, STEP_M)[0] for line in mains]))
    return [(tree.query(sample(line, STEP_M)[0])[0] <= SAME_ROAD_M).mean() >= MAIN_SHARE for line in lines]


def encode(nodes, edges, grid):
    """The network as columns of integers: nodes, then edges sorted by first node, then their inner points."""
    origin = np.array([grid.south, grid.west])
    units = np.round((nodes - origin) / UNIT_M).astype(np.int64)
    order = np.lexsort((units[:, 1], units[:, 0] // (5000 // UNIT_M)))
    rank = np.empty(len(nodes), np.int64)
    rank[order] = np.arange(len(nodes))
    units = units[order]
    rows = []
    for a, b, line, flag in edges:
        a, b = rank[a], rank[b]
        inner = np.round((line[1:-1] - origin) / UNIT_M).astype(np.int64)
        if a > b:
            a, b, inner = b, a, inner[::-1]
        steps = np.diff(np.concatenate([units[a:a + 1], inner]), axis=0)
        rows.append((int(a), int(b), int(flag), len(inner), steps))
    rows.sort(key=lambda r: (r[0], r[1], r[2], r[3], r[4].tolist()))
    steps = np.concatenate([r[4] for r in rows])
    columns = [deltas(units[:, 0]), deltas(units[:, 1]), deltas([r[0] for r in rows]), [r[1] - r[0] for r in rows],
               [r[2] for r in rows], [r[3] for r in rows], steps[:, 0], steps[:, 1]]
    return b''.join(varints(c) for c in columns), {
        'originX': grid.south, 'originY': grid.west, 'unitM': UNIT_M, 'nodes': len(nodes), 'edges': len(rows), 'innerPoints': len(steps)}


def network(mains, zones, fine_lines):
    """The whole network: nodes and edges, the edges flagged main or not."""
    if not fine_lines:
        lines = main_network([simplify(line, TOLERANCE_M) for line in mains])
        return build(lines, [True] * len(lines))
    fine = Fine(fine_lines)
    outer, loose = outside_zones(mains, zones, fine)
    print(f'main roads tied to the fine network: {sum(map(len, fine.cuts.values()))}, left loose: {loose}')
    outer = main_network(outer, fine)
    pieces = split(fine_lines, fine.cuts)
    return build(outer + pieces, [True] * len(outer) + follow_main(pieces, mains))


def read_fine(paths):
    """The zones, the lines and the sources of the networks read on the tiles. Two zones that touch are not tied to each other."""
    zones, lines, sources = [], [], []
    for path in paths:
        with np.load(path) as f:
            zones.append(f['zone'])
            lines += np.split(f['points'], np.cumsum(f['counts'])[:-1])
            sources.append(str(f['source']))
    return zones, lines, sources


def main():
    p = section_parser(__doc__)
    p.add_argument('--layers', required=True, help='an edition of the map layers')
    p.add_argument('--fine', required=True, nargs='+', help='the networks read on the tiles, one a zone, from extract_roads.py')
    a = p.parse_args()
    grid = grid_of(a)
    zones, fine_lines, sources = read_fine(a.fine)

    def on_map(points):
        return grid.contains(points[:, 0], points[:, 1])

    mains = keep_where(layer_lines(a.layers, 'routes', a.theatre), on_map)
    if a.window:
        fine_lines = keep_where(fine_lines, on_map)
    nodes, edges = network(mains, zones, fine_lines)
    parts = np.sort(components(len(nodes), edges)[1])[::-1] / 1000
    main_km = sum(length(e[2]) for e in edges if e[3]) / 1000
    print(f'{parts.sum():.0f} km, {main_km:.0f} of main roads; {len(parts)} parts, the largest {parts[:5].round()} km')
    data, meta = encode(nodes, edges, grid)
    meta['fineZones'] = [zone.round().astype(int).tolist() for zone in zones]
    write_section(a.out, 'roads', data, meta, [edition_of(a.layers), *sources])


if __name__ == '__main__':
    main()
