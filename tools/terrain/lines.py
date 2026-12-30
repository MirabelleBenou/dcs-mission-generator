"""Working on polylines: arrays (n, 2) of x, y in metres."""
from collections import defaultdict

import cv2
import numpy as np

CELL = 1000


def distances(line):
    """The distance from the start to each vertex."""
    return np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])


def length(line):
    return float(np.hypot(*np.diff(line, axis=0).T).sum())


def sample(line, step):
    """Points at most `step` metres apart, vertices included, and their distance from the start."""
    along = distances(line)
    marks = [np.linspace(a, b, max(1, int(np.ceil((b - a) / step))) + 1)[:-1] for a, b in zip(along[:-1], along[1:])]
    marks = np.concatenate([*marks, along[-1:]])
    return np.stack([np.interp(marks, along, line[:, 0]), np.interp(marks, along, line[:, 1])], 1), marks


def cut(line, marks):
    """The pieces of a line cut at some distances from its start."""
    along = distances(line)
    marks = sorted({float(m) for m in marks if 0 < m < along[-1]})
    if not marks:
        return [line]
    points = np.stack([np.interp(marks, along, line[:, 0]), np.interp(marks, along, line[:, 1])], 1)
    out, start, before = [], None, 0.0
    for mark, point in zip([*marks, np.inf], [*points, None]):
        inner = line[(along > before) & (along < mark)]
        first = line[:1] if start is None else start[None]
        last = line[:0] if point is None else point[None]
        out.append(np.concatenate([first, inner, last]))
        start, before = point, mark
    return out


def simplify(line, tolerance):
    """The same line with fewer vertices, never further than the tolerance from the first one (Douglas and Peucker)."""
    # OpenCV measures the distance to a straight line without ends: a loop, or a hairpin, would be lost. It is cut at its far point.
    chord = np.hypot(*(line[-1] - line[0]))
    for end in (line[0], line[-1]):
        away = np.hypot(*(line - end).T)
        far = int(away.argmax())
        if away[far] > chord + tolerance:
            return np.concatenate([simplify(line[:far + 1], tolerance), simplify(line[far:], tolerance)[1:]])
    origin = line[0]
    kept = cv2.approxPolyDP((line - origin).astype(np.float32).reshape(-1, 1, 2), tolerance, False).reshape(-1, 2) + origin
    kept[0], kept[-1] = line[0], line[-1]
    return kept


def _segments(lines):
    """Every segment of the lines: ends, line number, distance of its start along the line."""
    return (np.concatenate([line[:-1] for line in lines]), np.concatenate([line[1:] for line in lines]),
            np.repeat(np.arange(len(lines)), [len(line) - 1 for line in lines]),
            np.concatenate([distances(line)[:-1] for line in lines]))


def _by_cell(start, end):
    """The segments that may touch each square kilometre."""
    low = np.floor(np.minimum(start, end) / CELL).astype(int)
    high = np.floor(np.maximum(start, end) / CELL).astype(int)
    cells = defaultdict(list)
    for k, (i0, j0, i1, j1) in enumerate(np.hstack([low, high]).tolist()):
        for i in range(i0, i1 + 1):
            for j in range(j0, j1 + 1):
                cells[i, j].append(k)
    return cells


def crossings(lines, others=None):
    """Where the lines cross the others, or each other: (line, distance along it, other, distance along it), sorted."""
    a0, a1, line_a, along_a = _segments(lines)
    b0, b1, line_b, along_b = _segments(others) if others is not None else (a0, a1, line_a, along_a)
    cells_a = _by_cell(a0, a1)
    cells_b = _by_cell(b0, b1) if others is not None else cells_a
    found = set()
    for cell in cells_a.keys() & cells_b.keys():
        p, q = (g.ravel() for g in np.meshgrid(cells_a[cell], cells_b[cell], indexing='ij'))
        if others is None:
            apart = (p < q) & ((line_a[p] != line_a[q]) | (q - p > 1))
            p, q = p[apart], q[apart]
        u, v, w = a1[p] - a0[p], b1[q] - b0[q], b0[q] - a0[p]
        det = u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]
        with np.errstate(divide='ignore', invalid='ignore'):
            s = (w[:, 0] * v[:, 1] - w[:, 1] * v[:, 0]) / det
            t = (w[:, 0] * u[:, 1] - w[:, 1] * u[:, 0]) / det
        hit = (det != 0) & (s >= 0) & (s <= 1) & (t >= 0) & (t <= 1)
        for i, j, m, n in zip(p[hit], q[hit], s[hit], t[hit]):
            found.add((int(line_a[i]), round(float(along_a[i] + m * np.hypot(*(a1[i] - a0[i]))), 3),
                       int(line_b[j]), round(float(along_b[j] + n * np.hypot(*(b1[j] - b0[j]))), 3)))
    return sorted(found)


def at(line, along):
    """The point of a line at a distance from its start, and the heading there, in degrees."""
    marks = distances(line)
    k = min(max(int(np.searchsorted(marks, along, 'right')) - 1, 0), len(line) - 2)
    u = line[k + 1] - line[k]
    share = (along - marks[k]) / max(marks[k + 1] - marks[k], 1e-9)
    return line[k] + share * u, float(np.degrees(np.arctan2(u[1], u[0])) % 360)
