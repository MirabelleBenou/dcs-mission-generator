"""Reading the map layers of an edition (GeoJSON, one feature a line, gzip) into DCS metres."""
import gzip
import json
import os
from dataclasses import dataclass

import numpy as np

from projection import to_metres


def edition_of(layers):
    """The name of an edition, from its manifest."""
    with open(os.path.join(layers, 'MANIFESTE.json'), encoding='utf-8') as f:
        return json.load(f)['edition']


def source_of(layers):
    """Whom its names come from, when its manifest says it, as a list."""
    with open(os.path.join(layers, 'MANIFESTE.json'), encoding='utf-8') as f:
        return [source for source in [json.load(f).get('names')] if source]


def features(layers, name):
    """Yields (properties, rings): each ring or line is a list of [longitude, latitude]. Nothing when the edition has not this layer."""
    path = os.path.join(layers, name + '.geojson.gz')
    if not os.path.exists(path):
        return
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        for line in f:
            start = line.find('{"type":"Feature",')
            if start < 0:
                continue
            feature, _ = json.JSONDecoder().raw_decode(line, start)
            geometry = feature['geometry']
            rings = geometry['coordinates']
            yield feature['properties'], rings if geometry['type'] == 'Polygon' else [rings]


def lines(layers, name, theatre):
    """The lines of a layer, each an array (n, 2) of x, y."""
    out = []
    for _, rings in features(layers, name):
        p = np.array(rings[0])
        out.append(to_metres(theatre, p[:, 1], p[:, 0]))
    return out


@dataclass
class Edges:
    """The sides of a set of polygons: from (x0, y0) to (x1, y1), and the polygon each belongs to."""
    x0: np.ndarray
    y0: np.ndarray
    x1: np.ndarray
    y1: np.ndarray
    polygon: np.ndarray


def edges_of(rings, owners):
    """The sides of closed rings given as arrays (n, 2) of x, y."""
    a = np.concatenate([r[:-1] for r in rings])
    b = np.concatenate([r[1:] for r in rings])
    owner = np.repeat(np.asarray(owners, np.int32), [len(r) - 1 for r in rings])
    return Edges(a[:, 0], a[:, 1], b[:, 0], b[:, 1], owner)


def polygon_edges(layers, name, theatre):
    """The sides of every polygon of a layer, holes included."""
    rings, owners = [], []
    for i, (_, polygon) in enumerate(features(layers, name)):
        for ring in polygon:
            p = np.array(ring, np.float64)
            rings.append(p)
            owners.append(i)
    if not rings:
        return edges_of([np.zeros((1, 2))], [0])
    sizes = np.cumsum([0] + [len(r) for r in rings])
    p = np.concatenate(rings)
    metres = to_metres(theatre, p[:, 1], p[:, 0])
    return edges_of([metres[i:j] for i, j in zip(sizes[:-1], sizes[1:])], owners)
