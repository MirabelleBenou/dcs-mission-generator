"""From polylines to a graph: nodes where lines meet, one edge between two nodes."""
from collections import defaultdict

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from lines import length

SAME_NODE_M = 2.0


def build(lines, flags=None):
    """Nodes (n, 2) and edges [(a, b, line, flag)]; ends closer than SAME_NODE_M are one node, chains are joined."""
    flags = [None] * len(lines) if flags is None else flags
    ends = np.array([p for line in lines for p in (line[0], line[-1])])
    pairs = cKDTree(ends).query_pairs(SAME_NODE_M, output_type='ndarray')
    label = groups(len(ends), pairs)
    edges = [(int(label[2 * i]), int(label[2 * i + 1]), line, flag) for i, (line, flag) in enumerate(zip(lines, flags))]
    edges = [e for e in edges if e[0] != e[1] or length(e[2]) > 4 * SAME_NODE_M]
    edges = join_chains(edges)
    used = sorted({n for e in edges for n in e[:2]})
    count = np.bincount(label)
    centre = np.stack([np.bincount(label, ends[:, k]) / count for k in (0, 1)], 1)
    rank = {n: i for i, n in enumerate(used)}
    out = []
    for a, b, line, flag in edges:
        line = line.copy()
        line[0], line[-1] = centre[a], centre[b]
        out.append((rank[a], rank[b], line, flag))
    return centre[used], out


def components(count, edges):
    """The connected part each node belongs to, and the length of each part."""
    label = groups(count, np.array([e[:2] for e in edges]))
    size = np.zeros(label.max() + 1)
    for e in edges:
        size[label[e[0]]] += length(e[2])
    return label, size


def groups(count, pairs):
    """The number of the group each of `count` things belongs to, from the pairs that hold together."""
    if not len(pairs):
        return np.arange(count)
    ones = np.ones(len(pairs), np.uint8)
    return connected_components(coo_matrix((ones, (pairs[:, 0], pairs[:, 1])), (count, count)), directed=False)[1]


def join_chains(edges):
    """Joins two edges (a, b, line, flag) that meet, alone, at a node and carry the same flag."""
    edges = dict(enumerate(edges))
    touching = defaultdict(list)
    for i, (a, b, _, _) in edges.items():
        touching[a].append(i)
        touching[b].append(i)
    for node in sorted(touching):
        if len(touching[node]) != 2:
            continue
        i, j = touching[node]
        if i == j or edges[i][3] != edges[j][3]:
            continue
        a, b, first, flag = edges[i]
        c, d, second, _ = edges.pop(j)
        if b != node:
            a, b, first = b, a, first[::-1]
        if c != node:
            c, d, second = d, c, second[::-1]
        edges[i] = (a, d, np.concatenate([first, second[1:]]), flag)
        touching[d][touching[d].index(j)] = i
    return list(edges.values())


def chains(a, b, kind, one_way, apart=None):
    """The edges that follow each other with nothing to choose between them, as lists of (edge, taken backwards).

    Two edges go on when they are alone at a node, of one kind, and lead the same way when they are one-way. `apart`: for each end, the
    start of edge e at 2e and where it stops at 2e + 1, whether something has to be said of the turns there.
    """
    a, b = np.asarray(a), np.asarray(b)
    apart = np.zeros(2 * len(a), bool) if apart is None else apart
    ends = np.stack([a, b], 1).ravel()                      # the end 2e is where edge e starts, 2e + 1 where it stops
    order = np.argsort(ends, kind='stable')
    count = np.bincount(ends)
    first = np.cumsum(count)[count == 2] - 2
    one, other = order[first], order[first + 1]
    e, f = one // 2, other // 2
    goes_on = ((e != f) & (kind[e] == kind[f]) & (one_way[e] == one_way[f]) & (~one_way[e] | (one % 2 != other % 2))
               & ~apart[one] & ~apart[other])
    beyond = np.full(2 * len(a), -1)
    beyond[one[goes_on]], beyond[other[goes_on]] = other[goes_on], one[goes_on]
    beyond = beyond.tolist()
    out, seen = [], bytearray(len(a))
    # from where something starts, then the rings that nothing enters
    starts = [end for end in range(len(beyond)) if beyond[end] < 0] + list(range(0, len(beyond), 2))
    for end in starts:
        if seen[end >> 1]:
            continue
        chain = []
        while end >= 0 and not seen[end >> 1]:
            seen[end >> 1] = 1
            chain.append((end >> 1, bool(end & 1)))
            end = beyond[end ^ 1]
        out.append(chain)
    return out
