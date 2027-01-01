"""The road network of the game's own road file, as the extraction on the machine where DCS is installed hands it over.

The file is a zip of columns of numbers and a meta.json that describes them (formats mg-reseau-v1 and v2): edges with their two nodes,
their kind of road by its place in a list of names, their line, each point written as its difference with the one before, and what the game
says that driving along them costs, in each way.

Three things to know about them, all measured on the three maps:

- **The cost is a length.** It is the metres driven between two nodes, whatever the kind of road: the game goes the shortest way.
- **The lines run past their nodes.** At a node, the lines of two edges lie one over the other, for 40 m or so and up to 400; the game
  drives them from some way in, a fifth of the line at most at each end, and the cost only counts what is driven. `settle` finds where the
  node is and where each line has to be cut.
- **No node has a place**, and one of them holds hundreds of ends that have nothing to do with each other: each of these ends stands alone.

The turns that the game does not take come in a second zip (format mg-virages-v1): at a node, the edge that one comes from and the edge that
one would go to. `read_turns` gives them as ends of edges, and `with_turns` takes apart the roads that touch at a node and never lead from
one to the other.
"""
import json
import zipfile
from dataclasses import dataclass, replace

import numpy as np

from graph import chains, groups

FORMATS = ('mg-reseau-v1', 'mg-reseau-v2')
TURNS = 'mg-virages-v1'
NO_NODE = 0xffffffff
APART_M = 1000              # ends of one node that lie further than this from their middle have nothing to do with each other
MOST_CUT = 0.2              # the share of a line that the game leaves out at one end, at most
ROUNDS = 12
TOWARDS_ENDS = 0.1          # what the ends of the lines weigh against their directions when a node is placed
NOT_DRIVEN = {'taxiway', 'taxiway_border', 'stopline', 'pre_stopline', 'stand_border'}


VIADUCT = 'viaduc'          # the Persian Gulf has a `viaduc_primary`
NO_TURN = np.zeros((0, 2), np.int64)


def is_rail(kind):
    return kind == 'rw' or any(word in kind for word in ('rail', 'tramway', 'metro'))


def is_track(kind):
    return kind.startswith(('track', 'dirt', 'cart', 'ground'))


def is_road(kind):
    """A road or a track, that a column may take."""
    return not is_rail(kind) and kind not in NOT_DRIVEN and not kind.startswith('vpp_')


@dataclass
class GameRoads:
    """Edges: the nodes at their ends, the kind of each (a place in `kinds`), its points (`start[e]` to `start[e + 1] - 1`)."""
    kinds: list
    kind: np.ndarray
    a: np.ndarray
    b: np.ndarray
    one_way: np.ndarray     # from a to b only
    driven: np.ndarray      # what the game drives of the line, in metres; 0 when it does not say
    points: np.ndarray
    start: np.ndarray
    source: str
    turns: np.ndarray       # (n, 2): from which end of an edge to which other end nobody turns; the end 2e is where edge e starts

    def of(self, wanted):
        """The edges of some kinds, by their names."""
        keep = np.isin(self.kind, [i for i, name in enumerate(self.kinds) if wanted(name)])
        counts = np.diff(self.start)
        turns = self.turns[keep[self.turns // 2].all(1)]
        return replace(self, kind=self.kind[keep], a=self.a[keep], b=self.b[keep], one_way=self.one_way[keep], driven=self.driven[keep],
                       turns=2 * (np.cumsum(keep) - 1)[turns // 2] + turns % 2, points=self.points[np.repeat(keep, counts)],
                       start=np.concatenate([[0], np.cumsum(counts[keep])]))

    def names(self):
        return [self.kinds[k] for k in self.kind]


def read_game_roads(path):
    """The edges in DCS metres, every kind of them."""
    with zipfile.ZipFile(path) as z:
        meta = json.loads(z.read('meta.json'))
        if meta.get('format') not in FORMATS:
            raise ValueError(f'{path}: not a road network of the game ({" or ".join(FORMATS)})')
        # the extraction reads the nodes last, and cannot read them; the edges say enough
        edges_read = meta['complet'] or meta.get('arêtes complètes') or str(meta.get('arret')).startswith('nœuds')
        if not edges_read:
            raise ValueError(f'{path}: the extraction stopped before the end: {meta.get("arret")}')

        def column(name):
            return np.frombuffer(z.read(name + '.bin'), meta['colonnes'][name][0])

        counts = column('arete_points').astype(np.int64)
        start = np.concatenate([[0], np.cumsum(counts)])
        points = np.stack([absolute(column(name), start) for name in ('point_x', 'point_z')], 1) * meta['pas_m']
        there, back = column('cout_ab'), column('cout_ba')
        return GameRoads(
            kinds=meta['types_de_voie'], kind=column('arete_voie'),
            a=column('arete_a').astype(np.int64), b=column('arete_b').astype(np.int64),
            one_way=(there > 0) & (back == 0), driven=np.maximum(there, back).astype(float), points=points, start=start, turns=NO_TURN,
            source=f'DCS World road file {meta["fichier"]}, sha256 {str(meta.get("sha256"))[:12]}')


def read_turns(path, net):
    """The same edges, all those of the file, with the turns that the game does not take."""
    with zipfile.ZipFile(path) as z:
        meta = json.loads(z.read('meta.json'))
        if meta.get('format') != TURNS:
            raise ValueError(f'{path}: not the turns of a road network of the game ({TURNS})')
        node, *edges = (np.frombuffer(z.read(name + '.bin'), meta['colonnes'][name][0]).astype(np.int64)
                        for name in ('noeud', 'de', 'vers'))
    if max(edges[0].max(initial=0), edges[1].max(initial=0)) >= len(net.a):
        raise ValueError(f'{path}: these are the turns of another network')
    starts, stops = (np.stack([ends[e] == node for e in edges], 1) for ends in (net.a, net.b))
    if not (starts | stops).all():
        raise ValueError(f'{path}: these are the turns of another network')
    ends = 2 * np.stack(edges, 1) + ~starts
    comes, goes = ends.T
    # what the one-way roads already say is not said twice
    told = (net.one_way[comes // 2] & (comes % 2 == 0)) | (net.one_way[goes // 2] & (goes % 2 == 1)) | (comes // 2 == goes // 2)
    return replace(net, turns=ends[~told])


def with_turns(net, kept):
    """The same edges, the node of each end of theirs, the node of before of each node, and the turns that are left to forbid.

    Where no turn leads from some of the edges of a node to the others, be it there or back, they are not at the same node: one passes over
    the other, or a ramp stops beside the motorway.
    """
    node = np.stack([net.a, net.b], 1).ravel()
    turns = net.turns[kept[net.turns // 2].all(1)]
    turns = turns[node[turns[:, 0]] == node[turns[:, 1]]]
    refused, whence = set(map(tuple, turns.tolist())), list(range(node.max(initial=-1) + 1))
    ends = np.flatnonzero(np.isin(node, node[turns[:, 0]]) & np.repeat(kept, 2))
    ends = ends[np.argsort(node[ends], kind='stable')]
    one_way = net.one_way.tolist()
    for here in np.split(ends, np.flatnonzero(np.diff(node[ends])) + 1):
        arrives = [e for e in here.tolist() if e % 2 or not one_way[e // 2]]
        leaves = [e for e in here.tolist() if not e % 2 or not one_way[e // 2]]
        rank = {e: i for i, e in enumerate(here.tolist())}
        pairs = [(rank[i], rank[j]) for i in arrives for j in leaves if i != j and (i, j) not in refused]
        label = groups(len(here), np.array(pairs))
        for other in range(1, label.max(initial=0) + 1):
            whence.append(int(node[here[0]]))
            node[here[label == other]] = len(whence) - 1
    turns = turns[node[turns[:, 0]] == node[turns[:, 1]]]
    return replace(net, a=node[0::2], b=node[1::2], turns=turns), np.array(whence)


def absolute(steps, start):
    """Values written as their difference with the one before, edge by edge."""
    total = np.cumsum(steps, dtype=np.int64)
    before = np.concatenate([[0], total])[start[:-1]]
    return total - np.repeat(before, np.diff(start))


def with_lone_ends(net):
    """The same edges, their nodes numbered from 0, and each end that shares its node with strangers on a node of its own."""
    node = np.concatenate([net.a, net.b])
    ends = np.concatenate([net.points[net.start[:-1]], net.points[net.start[1:] - 1]])
    alone = node == NO_NODE
    label = np.unique(node, return_inverse=True)[1]
    away = np.zeros(label.max(initial=0) + 1)
    np.maximum.at(away, label, np.hypot(*(ends - middles(label, ends)[label]).T))
    alone |= away[label] > APART_M
    label[alone] = len(away) + np.arange(np.count_nonzero(alone))
    label = np.unique(label, return_inverse=True)[1]
    return replace(net, a=label[:len(net.a)], b=label[len(net.a):])


def middles(label, points, weights=None):
    count = np.bincount(label, weights)
    return np.stack([np.bincount(label, points[:, k] if weights is None else weights * points[:, k]) / count for k in (0, 1)], 1)


class Along:
    """Places along the lines of all the edges at once, by their distance from the start of each."""

    def __init__(self, net):
        self.points, self.first, self.last = net.points, net.start[:-1], net.start[1:] - 1
        steps = np.concatenate([[0], np.hypot(*np.diff(net.points, axis=0).T)])
        steps[self.first] = 0
        self.marks = np.cumsum(steps)
        self.origin = self.marks[self.first]
        self.length = self.marks[self.last] - self.origin

    def at(self, metres):
        """The place so far along each line, and the direction of the line there."""
        mark = self.origin + np.clip(metres, 0, self.length)
        k = np.clip(np.searchsorted(self.marks, mark, 'right'), self.first + 1, self.last)
        step = self.points[k] - self.points[k - 1]
        long = np.maximum(self.marks[k] - self.marks[k - 1], 1e-9)[:, None]
        return self.points[k - 1] + np.clip((mark - self.marks[k - 1])[:, None] / long, 0, 1) * step, step / long


def settle(net):
    """Where the nodes are, and how much to cut from the start and from the end of each line: (places, start, end)."""
    along = Along(net)
    node = np.concatenate([net.a, net.b])
    most = MOST_CUT * along.length
    whole = np.where(net.driven > 0, np.clip(along.length - net.driven, 0, 2 * most), 0)
    head = whole / 2
    for last in [False] * ROUNDS + [True]:
        tail = whole - head
        (at_start, u), (at_end, v) = along.at(head), along.at(along.length - tail)
        places = meeting_places(node, np.concatenate([at_start, at_end]), np.concatenate([u, v]))
        # how far the node lies beyond the line, once cut
        before = np.einsum('ij,ij->i', at_start - places[net.a], u)
        after = np.einsum('ij,ij->i', places[net.b] - at_end, v)
        if last:
            break
        # the game says how much it leaves out of a line, not how much at which end: as much is missing on both sides
        head = np.clip(head + 0.4 * (after - before), np.maximum(0, whole - most), np.minimum(whole, most))
    room = 0.45 * along.length
    head, tail = np.clip(head - before, 0, room), np.clip(tail - after, 0, room)
    # a road that leads nowhere goes to its very end
    lone_start, lone_end = np.split(np.bincount(node)[node] == 1, 2)
    head[lone_start], tail[lone_end] = 0, 0
    places[net.a[lone_start]], places[net.b[lone_end]] = net.points[net.start[:-1]][lone_start], net.points[net.start[1:] - 1][lone_end]
    return places, head, tail


def meeting_places(node, ends, directions):
    """For each node, the place nearest to all the lines that end there, carried on, and a little to their ends."""
    middle = middles(node, ends)
    away = ends - middle[node]
    across = np.stack([-directions[:, 1], directions[:, 0]], 1)
    offset = np.einsum('ij,ij->i', across, away)
    count = np.bincount(node)

    def total(values):
        return np.bincount(node, values)

    xx, yy = (total(across[:, k] ** 2) + TOWARDS_ENDS * count for k in (0, 1))
    xy = total(across[:, 0] * across[:, 1])
    x, y = (total(across[:, k] * offset) for k in (0, 1))
    det = xx * yy - xy ** 2
    shift = np.stack([(yy * x - xy * y) / det, (xx * y - xy * x) / det], 1)
    # two lines nearly side by side meet far away: a node is no further from its middle than its ends are
    reach = np.zeros(len(middle))
    np.maximum.at(reach, node, np.hypot(*away.T))
    shift[np.hypot(*shift.T) > reach + 0.5] = 0
    return middle + shift


def cut_lines(net):
    """The places of the nodes, and the line of each edge from one to the other."""
    places, head, tail = settle(net)
    along = Along(net)
    first, last = along.at(head)[0], along.at(along.length - tail)[0]
    metres = along.marks - np.repeat(along.origin, np.diff(net.start))
    kept = (metres > np.repeat(head, np.diff(net.start))) & (metres < np.repeat(along.length - tail, np.diff(net.start)))
    inner = np.split(net.points[kept], np.cumsum(np.add.reduceat(kept, net.start[:-1]))[:-1])
    return places, [np.concatenate([places[a:a + 1], first[e:e + 1], inner[e], last[e:e + 1], places[b:b + 1]])
                    for e, (a, b) in enumerate(zip(net.a.tolist(), net.b.tolist()))]


def joined(net, lines, kind, kept):
    """The edges to keep, those that only follow each other in one piece.

    Yields (first node, last node, line, the end of an edge where it starts, the end of an edge where it stops).
    """
    number = np.flatnonzero(kept)
    apart = np.zeros(2 * len(net.a), bool)
    apart[net.turns] = True
    for chain in chains(net.a[kept], net.b[kept], kind[kept], net.one_way[kept], apart.reshape(-1, 2)[kept].ravel()):
        chain = [(number[e], backwards) for e, backwards in chain]
        parts = [lines[e][::-1] if backwards else lines[e] for e, backwards in chain]
        (first, enters_backwards), (last, leaves_backwards) = chain[0], chain[-1]
        yield (net.b[first] if enters_backwards else net.a[first], net.a[last] if leaves_backwards else net.b[last],
               np.concatenate([parts[0], *(part[1:] for part in parts[1:])]),
               int(2 * first + enters_backwards), int(2 * last + (not leaves_backwards)))


def settled(path, wanted):
    """The network of some kinds of way, and the line of each of its edges, from one node to the other."""
    net = with_lone_ends(read_game_roads(path).of(wanted))
    return net, cut_lines(net)[1]


def pieces(net, lines, grid, wanted=lambda name: True):
    """The lines that are on the map from end to end, of some kinds among those of the network: each as long as nothing leaves it."""
    of_kind = np.array([wanted(name) for name in net.kinds], bool)[net.kind]
    kept = np.array([bool(keep) and grid.contains(line[:, 0], line[:, 1]).all() for keep, line in zip(of_kind, lines)], bool)
    return [line for _, _, line, _, _ in joined(net, lines, np.zeros(len(net.a), int), kept)]
