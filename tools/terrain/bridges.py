"""The bridges: where a road or a railway of the map layers crosses a river.

Some were looked at one by one on the map tiles: their deck is measured. The others are the bare crossing; checked against the
measured ones, it is at most 30 m from the middle of the deck, 5 m for most. Their length is the usual one, not a measure.

    python3 bridges.py --layers <edition> --surveyed <bridges.json> --out <sections>
"""
import json

import numpy as np

from layers import edition_of
from layers import lines as layer_lines
from lines import at, crossings
from theatres import grid_of, section_parser, write_json_section

SAME_BRIDGE_M = 60
USUAL_LENGTH_M = {'road': 46, 'rail': 96}
KINDS = {'route': 'road', 'rail': 'rail'}


def surveyed(path):
    """The bridges measured on the tiles."""
    with open(path, encoding='utf-8') as f:
        found = json.load(f)
    return [{'x': b['x'], 'y': b['z'], 'headingDeg': b['cap_route_deg'], 'lengthM': b['longueur_tablier_m'],
             'kind': KINDS[b['genre']], 'measured': True} for b in found['ponts']]


def crossed(layers, theatre):
    """The crossings of the roads and of the railways with the rivers."""
    rivers = layer_lines(layers, 'cours_eau', theatre)
    for kind, layer in (('road', 'routes'), ('rail', 'rail')):
        ways = layer_lines(layers, layer, theatre)
        for way, along, _, _ in crossings(ways, rivers):
            (x, y), heading = at(ways[way], along)
            yield {'x': x, 'y': y, 'headingDeg': heading % 180, 'lengthM': USUAL_LENGTH_M[kind], 'kind': kind, 'measured': False}


def bridges(measured, others, grid):
    """All the bridges on the map, from north to south; a crossing already there is not repeated."""
    out = []
    for b in [*measured, *others]:
        if not any(b['kind'] == c['kind'] and np.hypot(b['x'] - c['x'], b['y'] - c['y']) < SAME_BRIDGE_M for c in out):
            out.append({**b, 'x': round(float(b['x']), 1), 'y': round(float(b['y']), 1), 'headingDeg': round(b['headingDeg'], 1)})
    out = sorted((b for b in out if grid.contains(b['x'], b['y'])), key=lambda b: (-b['x'], b['y']))
    return [{'id': i, **b} for i, b in enumerate(out, 1)]


def main():
    p = section_parser(__doc__)
    p.add_argument('--layers', required=True, help='an edition of the map layers')
    p.add_argument('--surveyed', required=True, help='the bridges measured on the map tiles, mg-ponts-v0')
    a = p.parse_args()
    found = bridges(surveyed(a.surveyed), crossed(a.layers, a.theatre), grid_of(a))
    write_json_section(a.out, 'bridges', found, [edition_of(a.layers), 'DCS F10 map tiles, zooms 15 and 16'])
    print(f'{len(found)} bridges, {sum(b["measured"] for b in found)} measured')


if __name__ == '__main__':
    main()
