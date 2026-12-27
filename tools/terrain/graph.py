"""From polylines to a graph: nodes where lines meet, one edge between two nodes."""
from collections import defaultdict

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from lines import length

SAME_NODE_M = 2.0


def build(lines, flags):
    """Nodes (n, 2) and edges [(a, b, line, flag)]; ends closer than SAME_NODE_M are one node, chains are joined."""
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
