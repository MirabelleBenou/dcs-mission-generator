"""The road network: the main roads of the whole theatre, and every road where they were read on the map tiles.

The fine network wins inside its zones. The main roads are cut at the edge of a zone and tied to the fine road they meet there.
Outside, main roads are joined where they cross, and where one stops within JOIN_M of another. An edge is `main` when it follows
a main road of the map layers.

    python3 roads.py --layers <edition> --fine <roads_fine.npz>… --out <sections>

Where the tiles cover the whole map, --everywhere: the layers only say which roads are main ones.

    python3 roads.py --layers <edition> --fine <roads_fine.npz> --everywhere [--tolerance 10] --out <sections>

When the road file of the game itself has been read, it replaces all of this: every road is known everywhere.

    python3 roads.py --game <reseau.zip> --turns <virages.zip> --main <kind of road>… --track-tolerance 10 --zones-within 10000 --out <sections>

A file made before can say which roads are main ones, where the game has one kind only, and how far the map is more than bare ground:

    python3 roads.py --theatre Caucasus --game <reseau.zip> --main-like <Caucasus-….mgt> --zones-like <Caucasus-….mgt> --out <sections>
"""
import cv2
import numpy as np
from scipy.spatial import cKDTree

from assemble import read_section
from game_roads import cut_lines, is_road, is_track, joined, read_game_roads, read_turns, with_lone_ends, with_turns
from graph import build, components
from layers import edition_of
from layers import lines as layer_lines
from lines import crossings, cut, length, sample, simplify
from packing import deltas, unvarints, varints
from theatres import grid_of, section_parser, write_section

UNIT_M = 2
TOLERANCE_M = 5
JOIN_M = 50
SAME_ROAD_M = 25            # a main road and the same road read on the tiles are this close
MAIN_SHARE = 0.7
TIE_REACH_M = 3000          # how far into a zone a main road is followed to find the fine network
STEP_M = 10
ZONE_M = 1500               # the edge of the tiles goes by steps of about that much
# what the file says of an edge: its rank, and, when it is one-way, whether it goes from its first node to its last
ROAD, MAIN, TRACK = 0, 1, 2
FORWARDS, BACKWARDS = 4, 8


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


def encode(nodes, edges, grid, turns=()):
    """The network as columns of integers: nodes, then edges sorted by first node, their inner points, then the turns that nobody takes.

    `turns`: pairs of ends of edges, the one that one comes by and the one that one would leave by; the end 2e is where edge e starts.
    """
    origin = np.array([grid.south, grid.west])
    units = np.round((nodes - origin) / UNIT_M).astype(np.int64)
    order = np.lexsort((units[:, 1], units[:, 0] // (5000 // UNIT_M)))
    rank = np.empty(len(nodes), np.int64)
    rank[order] = np.arange(len(nodes))
    units = units[order]
    rows = []
    for e, (a, b, line, flag) in enumerate(edges):
        a, b = rank[a], rank[b]
        inner = np.round((line[1:-1] - origin) / UNIT_M).astype(np.int64)
        turned = a > b
        if turned:
            a, b, inner = b, a, inner[::-1]
            flag ^= FORWARDS | BACKWARDS if flag > TRACK else 0
        steps = np.diff(np.concatenate([units[a:a + 1], inner]), axis=0)
        rows.append((int(a), int(b), int(flag), len(inner), steps, 2 * e + int(turned)))
    rows.sort(key=lambda r: (r[0], r[1], r[2], r[3], r[4].tolist()))
    steps = np.concatenate([r[4] for r in rows])
    columns = [deltas(units[:, 0]), deltas(units[:, 1]), deltas([r[0] for r in rows]), [r[1] - r[0] for r in rows],
               [r[2] for r in rows], [r[3] for r in rows], steps[:, 0], steps[:, 1]]
    meta = {'originX': grid.south, 'originY': grid.west, 'unitM': UNIT_M, 'nodes': len(nodes), 'edges': len(rows), 'innerPoints': len(steps)}
    if len(turns):
        columns += turn_columns(rows, turns)
        meta['turns'] = len(turns)
    return b''.join(varints(c) for c in columns), meta


def turn_columns(rows, turns):
    """Of each turn: its node, and the places of both ends among those that touch this node, in the order of the edges."""
    node = np.array([r[:2] for r in rows]).ravel()
    now = np.empty(len(node), np.int64)                     # where an end of an edge given has gone
    given = np.array([r[5] for r in rows])
    now[given], now[given ^ 1] = np.arange(0, len(node), 2), np.arange(1, len(node), 2)
    order = np.argsort(node, kind='stable')
    place = np.empty(len(node), np.int64)
    place[order] = np.arange(len(node)) - np.searchsorted(node[order], node[order])
    comes, goes = now[np.asarray(turns)].T
    if (node[comes] != node[goes]).any():
        raise ValueError('a turn from a node to another')
    sort = np.lexsort((place[goes], place[comes], node[comes]))
    return [deltas(node[comes][sort]), place[comes][sort], place[goes][sort]]


def decode(data, meta):
    """The nodes and the edges that `encode` wrote."""
    nodes, edges, inner = meta['nodes'], meta['edges'], meta['innerPoints']
    values = unvarints(data)
    columns = np.split(values, np.cumsum([nodes, nodes, edges, edges, edges, edges, inner]))
    places = np.stack([np.cumsum(columns[0]), np.cumsum(columns[1])], 1)
    first = np.cumsum(columns[2])
    steps, counts = np.stack([columns[6], columns[7][:inner]], 1), columns[5]
    place = np.array([meta['originX'], meta['originY']])
    out = []
    parts = np.split(steps, np.cumsum(counts)[:-1])
    for a, b, flag, part in zip(first.tolist(), (first + columns[3]).tolist(), columns[4].tolist(), parts):
        units = np.concatenate([places[a:a + 1], places[a] + np.cumsum(part, 0), places[b:b + 1]])
        out.append((a, b, units * meta['unitM'] + place, flag))
    return places * meta['unitM'] + place, out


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
            zones += np.split(f['zone'], np.cumsum(f['zone_counts'])[:-1]) if 'zone_counts' in f else [f['zone']]
            lines += np.split(f['points'], np.cumsum(f['counts'])[:-1])
            sources.append(str(f['source']))
    return zones, lines, sources


def drawn_wide(paths):
    """Which lines are drawn as main roads, when every file says it, or None."""
    with_main = []
    for path in paths:
        with np.load(path) as f:
            if 'main' not in f:
                return None
            with_main += f['main'].tolist()
    return with_main


def from_layers(args, grid):
    """The network of the map layers and of the tiles: nodes, edges, fine zones, sources."""
    def on_map(points):
        return grid.contains(points[:, 0], points[:, 1])

    zones, fine_lines, sources = read_fine(args.fine)
    if args.everywhere:
        kept = [i for i, line in enumerate(fine_lines) if on_map(line).all()]
        lines = [simplify(fine_lines[i], args.tolerance) for i in kept]
        wide = drawn_wide(args.fine)
        main = [wide[i] for i in kept] if wide else follow_main(lines, layer_lines(args.layers, 'routes', args.theatre))
        nodes, edges = build(lines, main)
        return nodes, edges, [simplify(zone, ZONE_M) for zone in zones], [edition_of(args.layers), *sources], ()
    mains = keep_where(layer_lines(args.layers, 'routes', args.theatre), on_map)
    if args.window:
        fine_lines = keep_where(fine_lines, on_map)
    return (*network(mains, zones, fine_lines), zones, [edition_of(args.layers), *sources], ())


def ranks_of(net, args):
    """The rank of each edge: a main road by its kind, a track, or a road."""
    unknown = set(args.main) - set(net.kinds)
    if unknown:
        raise SystemExit(f'no road of this kind: {", ".join(sorted(unknown))}; there are {", ".join(sorted(set(net.kinds)))}')
    return np.array([MAIN if name in args.main else TRACK if is_track(name) else ROAD for name in net.kinds])[net.kind]


def from_game(args, grid):
    """The network of the game's own file: its nodes, its edges, those that only follow each other in one piece, and the turns nobody takes."""
    net = read_game_roads(args.game)
    net = with_lone_ends((read_turns(args.turns, net) if args.turns else net).of(is_road))
    rank, places, lines = ranks_of(net, args), *cut_lines(net)
    kept = np.array([grid.contains(line[:, 0], line[:, 1]).all() for line in lines])
    net, whence = with_turns(net, kept)
    places = places[whence]
    if args.main_like:
        rank = np.where(kept & (rank == ROAD), alike(lines, main_roads_of(args.main_like)), rank)
    tolerance = {MAIN: args.tolerance, ROAD: args.tolerance, TRACK: args.track_tolerance or args.tolerance}
    edges, end_of = [], {}
    for a, b, line, first, last in joined(net, lines, rank, kept):
        e, backwards = divmod(first, 2)
        way = 0 if not net.one_way[e] else BACKWARDS if backwards else FORWARDS
        end_of[first], end_of[last] = 2 * len(edges), 2 * len(edges) + 1
        edges.append((a, b, simplify(line, tolerance[rank[e]]), int(rank[e]) | way))
    turns = [(end_of[comes], end_of[goes]) for comes, goes in net.turns.tolist()]
    used, label = np.unique([e[:2] for e in edges], return_inverse=True)
    edges = [(a, b, line, flag) for (a, b), (_, _, line, flag) in zip(label.reshape(-1, 2).tolist(), edges)]
    if args.zones_like:
        zones = [np.array(zone) for zone in read_section(args.zones_like, 'roads')[1]['fineZones']]
    elif args.zones_within:
        zones = around([line for _, _, line, _ in edges], args.zones_within, grid)
    else:
        zones = [np.array([[grid.south, grid.west], [grid.north, grid.west], [grid.north, grid.east], [grid.south, grid.east]])]
    return places[used], edges, zones, [net.source], turns


def main_roads_of(path):
    """The main roads of a terrain file made before."""
    data, meta = read_section(path, 'roads')
    _, edges = decode(data, meta)
    return [line for _, _, line, flag in edges if flag == MAIN]


def around(lines, metres, grid):
    """The rings of all that lies this near to a road, or between roads: beyond, the map has nothing but bare ground, or the open sea."""
    side = ZONE_M
    points = np.concatenate([sample(line, side / 2)[0] for line in lines])
    margin = int(np.ceil(metres / side))
    shape = (-(-(grid.north - grid.south) // side) + 2 * margin, -(-(grid.east - grid.west) // side) + 2 * margin)
    cells = np.zeros(shape, np.uint8)
    cells[tuple(((points - [grid.south, grid.west]) // side).astype(int).T + margin)] = 1
    near = cv2.dilate(cells, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * margin + 1, 2 * margin + 1)))
    rings, _ = cv2.findContours(near, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    # OpenCV goes from the middle of a cell to the middle of the next, columns first
    places = [(ring.reshape(-1, 2)[:, ::-1] - margin + 0.5) * side + [grid.south, grid.west] for ring in rings]
    inside_grid = [simplify(np.clip(ring, [grid.south, grid.west], [grid.north, grid.east]), min(ZONE_M, metres / 4)) for ring in places]
    return sorted(inside_grid, key=lambda ring: ring.min(0).tolist())


def alike(lines, mains):
    """`follow_main`, for so many lines that they are asked for all at once."""
    tree = cKDTree(np.concatenate([sample(line, STEP_M)[0] for line in mains]))
    parts = [sample(line, 5 * STEP_M)[0] for line in lines]
    near = tree.query(np.concatenate(parts), distance_upper_bound=SAME_ROAD_M)[0] <= SAME_ROAD_M
    share = np.add.reduceat(near, np.cumsum([0] + [len(p) for p in parts[:-1]])) / [len(p) for p in parts]
    return share >= MAIN_SHARE


def main():
    p = section_parser(__doc__)
    p.add_argument('--layers', help='an edition of the map layers')
    p.add_argument('--fine', nargs='+', help='the networks read on the tiles, one a zone, from extract_roads.py')
    p.add_argument('--game', help='the network read in the road file of the game, mg-reseau-v1 or v2')
    p.add_argument('--turns', help='with --game: the turns that the game does not take there, mg-virages-v1')
    p.add_argument('--main', nargs='*', default=[], help='with --game: the kinds of road that are main ones')
    p.add_argument('--everywhere', action='store_true', help='with --fine: it is the network of the whole map')
    p.add_argument('--tolerance', type=float, default=TOLERANCE_M,
                   help='with --everywhere or --game: how far, in metres, a road may be from what was read')
    p.add_argument('--track-tolerance', type=float, help='with --game: the same for the tracks')
    p.add_argument('--main-like', help='with --game: a terrain file whose main roads are main ones here too')
    p.add_argument('--zones-within', type=float, metavar='METRES',
                   help='with --game: every road is known this near to one, and between them')
    p.add_argument('--zones-like', help='with --game: a terrain file whose fine zones say how far the map is more than bare ground')
    a = p.parse_args()
    if bool(a.game) == bool(a.layers and a.fine):
        p.error('give either --game, or --layers and --fine')
    grid = grid_of(a)
    nodes, edges, zones, sources, turns = from_game(a, grid) if a.game else from_layers(a, grid)
    parts = np.sort(components(len(nodes), edges)[1])[::-1] / 1000
    main_km, track_km = (sum(length(e[2]) for e in edges if e[3] & 3 == rank) / 1000 for rank in (MAIN, TRACK))
    print(f'{parts.sum():.0f} km, {main_km:.0f} of main roads, {track_km:.0f} of tracks; '
          f'{len(parts)} parts, the largest {parts[:5].round()} km; {len(turns)} turns that nobody takes')
    data, meta = encode(nodes, edges, grid, turns)
    meta['fineZones'] = [zone.round().astype(int).tolist() for zone in zones]
    write_section(a.out, 'roads', data, meta, sources)


if __name__ == '__main__':
    main()
