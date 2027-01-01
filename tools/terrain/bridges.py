"""The bridges: where a road or a railway of the map layers crosses a river.

Some were looked at one by one on the map tiles: their deck is measured. The others are the bare crossing; checked against the
measured ones, it is at most 30 m from the middle of the deck, 5 m for most. Their length is the usual one, not a measure.

    python3 bridges.py --layers <edition> --surveyed <bridges.json> --out <sections>

Where the layers have no rivers, the crossings are those read on the tiles, with the width of the water for a length.

    python3 bridges.py --found <bridges.npz> --out <sections>

The road file of the game knows its viaducts, from end to end. They come on top of the bridges of a terrain file made before, whose numbers
stay; one that was there already is now measured, and one that no road or railway of the game goes by is taken out.

    python3 bridges.py --game <reseau.zip> --onto <….mgt> --out <sections>
"""
import json
from collections import defaultdict

import numpy as np
from scipy.spatial import cKDTree

from assemble import read_section
from extract_bridges import KINDS as FOUND_KINDS
from game_roads import VIADUCT, is_rail, is_road, pieces, settled
from layers import edition_of
from layers import lines as layer_lines
from lines import at, crossings, length, sample
from theatres import grid_of, section_parser, write_json_section

SAME_BRIDGE_M = 60
OF_THE_ROAD_M = 90          # a bridge read on the map is that far from its road, at most
USUAL_LENGTH_M = {'road': 46, 'rail': 96}
LONGEST_M = 1500            # past that, a viaduct is a line in the air through a town, and no bridge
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


def found_on_tiles(path):
    """The crossings that extract_bridges.py gives, and their source."""
    with np.load(path) as f:
        rows, source = f['bridges'], str(f['source'])
    kinds = [FOUND_KINDS[int(k)] for k in rows[:, 4]]
    return [{'x': x, 'y': y, 'headingDeg': heading, 'lengthM': max(int(long), USUAL_LENGTH_M[kind]), 'kind': kind, 'measured': False}
            for (x, y, heading, long), kind in zip(rows[:, :4].tolist(), kinds)], source


def with_viaducts(known, path, grid):
    """The bridges of a file that have their road, and the viaducts of the game's road file: (bridges, source, how many were known)."""
    out, viaducts, again = [], {}, 0
    for kind, is_way in (('road', is_road), ('rail', is_rail)):
        net, lines = settled(path, is_way)
        # islands have no railway
        near = [sample(line, OF_THE_ROAD_M / 2)[0] for line in pieces(net, lines, grid)]
        ways = cKDTree(np.concatenate([np.zeros((0, 2)), *near]))
        out += [dict(b) for b in known if b['kind'] == kind and ways.query([b['x'], b['y']])[0] <= OF_THE_ROAD_M]
        viaducts[kind] = pieces(net, lines, grid, lambda name: VIADUCT in name)
    out.sort(key=lambda b: b['id'])
    last = max((b['id'] for b in known), default=0)
    for kind, lines in viaducts.items():
        for line in lines:
            metres = length(line)
            if metres > LONGEST_M:
                continue
            (x, y), heading = at(line, metres / 2)
            found = {'x': round(float(x), 1), 'y': round(float(y), 1), 'headingDeg': round(heading % 180, 1),
                     'lengthM': max(round(metres), USUAL_LENGTH_M[kind]), 'kind': kind, 'measured': True}
            points = sample(line, SAME_BRIDGE_M / 4)[0]
            there = [b for b in out if b['kind'] == kind and np.hypot(*(points - [b['x'], b['y']]).T).min() < SAME_BRIDGE_M]
            again += len(there)
            if any(b['measured'] for b in there):
                continue
            if there:
                there[0].update(found)
                out = [b for b in out if not any(b is other for other in there[1:])]
            else:
                last += 1
                out.append({'id': last, **found})
    return out, net.source, again


def bridges(measured, others, grid):
    """All the bridges on the map, from north to south; a crossing already there is not repeated."""
    out, near = [], defaultdict(list)
    for b in [*measured, *others]:
        i, j = int(b['x'] // SAME_BRIDGE_M), int(b['y'] // SAME_BRIDGE_M)
        around = [c for di in (-1, 0, 1) for dj in (-1, 0, 1) for c in near[b['kind'], i + di, j + dj]]
        if not any(np.hypot(b['x'] - c['x'], b['y'] - c['y']) < SAME_BRIDGE_M for c in around):
            out.append({**b, 'x': round(float(b['x']), 1), 'y': round(float(b['y']), 1), 'headingDeg': round(b['headingDeg'], 1)})
            near[b['kind'], int(out[-1]['x'] // SAME_BRIDGE_M), int(out[-1]['y'] // SAME_BRIDGE_M)].append(out[-1])
    out = sorted((b for b in out if grid.contains(b['x'], b['y'])), key=lambda b: (-b['x'], b['y']))
    return [{'id': i, **b} for i, b in enumerate(out, 1)]


def main():
    p = section_parser(__doc__)
    p.add_argument('--layers', help='an edition of the map layers')
    p.add_argument('--surveyed', help='the bridges measured on the map tiles, mg-ponts-v0')
    p.add_argument('--found', help='the crossings read on the map tiles, from extract_bridges.py')
    p.add_argument('--game', help='the network read in the road file of the game')
    p.add_argument('--onto', help='with --game: the terrain file whose bridges stay')
    a = p.parse_args()
    if [bool(a.found), bool(a.layers and a.surveyed), bool(a.game and a.onto)].count(True) != 1:
        p.error('give either --found, or --layers and --surveyed, or --game and --onto')
    if a.game:
        known = json.loads(read_section(a.onto, 'bridges')[0])
        found, source, again = with_viaducts(known, a.game, grid_of(a))
        sources = [source]
        print(f'{len(known)} bridges known; {again} of them are viaducts of the game')
    elif a.found:
        others, source = found_on_tiles(a.found)
        found, sources = bridges([], others, grid_of(a)), [source]
    else:
        found = bridges(surveyed(a.surveyed), crossed(a.layers, a.theatre), grid_of(a))
        sources = [edition_of(a.layers), 'DCS F10 map tiles, zooms 15 and 16']
    write_json_section(a.out, 'bridges', found, sources)
    print(f'{len(found)} bridges, {sum(b["measured"] for b in found)} measured')


if __name__ == '__main__':
    main()
