"""The road network of the game's own road file, as the extraction on the machine where DCS is installed hands it over.

The file is a zip of columns of numbers and a meta.json that describes them (format mg-reseau-v1): edges with their two nodes, their
kind of road by its place in a list of names, and their line, each point written as its difference with the one before.
"""
import json
import zipfile

import numpy as np

FORMAT = 'mg-reseau-v1'


def read_game_roads(path):
    """The lines in DCS metres, the name of the kind of road of each, and where the file comes from."""
    with zipfile.ZipFile(path) as z:
        meta = json.loads(z.read('meta.json'))
        if meta.get('format') != FORMAT:
            raise ValueError(f'{path}: not a road network of the game ({FORMAT})')
        if not meta['complet']:
            raise ValueError(f'{path}: the extraction stopped before the end: {meta.get("arret")}')
        column = {name: np.frombuffer(z.read(name + '.bin'), kind) for name, (kind, _) in meta['colonnes'].items()
                  if name in ('arete_voie', 'arete_points', 'point_x', 'point_z')}
    ends = np.cumsum(column['arete_points'].astype(np.int64))
    steps = np.stack([column['point_x'], column['point_z']], 1).astype(np.int64)
    total = np.cumsum(steps, 0)
    first = np.concatenate([[0], ends[:-1]])
    before = np.where(first[:, None] > 0, total[first - 1], 0)
    points = (total - np.repeat(before, column['arete_points'], 0)) * meta['pas_m']
    kinds = [meta['types_de_voie'][k] for k in column['arete_voie']]
    return np.split(points, ends[:-1]), kinds, f'DCS World road file {meta["fichier"]}, sha256 {str(meta.get("sha256"))[:12]}'
