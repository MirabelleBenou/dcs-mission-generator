"""The airfields of the theatre, with their runways and parking stands, as read in the game.

    python3 airfields.py --airfields <Syria.json> --shelters <Syria.json> --out <sections>

Those that extract_runways.py takes from pydcs say themselves which stands are under a shelter: no --shelters then.
"""
import json
import math

from theatres import UNSEEN, grid_of, section_parser, write_json_section


def runway(names, geometry):
    """One runway; `headingDeg` is that of its first end. The game gives the names and the shapes in the same order."""
    return {'name': names['name'], 'ends': [names['start'], names['end']], 'x': round(geometry['x'], 1), 'y': round(geometry['z'], 1),
            'headingDeg': round(math.degrees(-geometry['course']) % 360, 2),
            'lengthM': round(geometry['length'], 1), 'widthM': round(geometry['width'], 1)}


def stand(s, sheltered):
    """One parking stand; `id` is the number a mission file uses, `name` the one the player reads.

    The game does not always say the height.
    """
    height = s['height'] if s['height'] is None else round(s['height'], 1)
    return {'id': s['crossroad_index'], 'name': s['name'], 'x': round(s['x'], 1), 'y': round(s['z'], 1),
            'plane': s['plane'], 'helicopter': s['heli'], 'sheltered': s.get('sheltered', s['crossroad_index'] in sheltered),
            'lengthM': round(s['length'], 1), 'widthM': round(s['width'], 1), 'heightM': height}


def main():
    p = section_parser(__doc__)
    p.add_argument('--airfields', required=True, help='the airfields read in the game, dcs-airfields-v1')
    p.add_argument('--shelters', help='the stands under a shelter, dcs-abris-v1')
    a = p.parse_args()
    grid = grid_of(a)
    with open(a.airfields, encoding='utf-8') as f:
        game = json.load(f)
    shelters = {'airdromes': {}}
    if a.shelters:
        with open(a.shelters, encoding='utf-8') as f:
            shelters = json.load(f)
    found = [{'id': d['id'], 'name': d['name'], 'x': round(d['x'], 1), 'y': round(d['z'], 1),
              'runways': [runway(n, g) for n, g in zip(d['runways'], d['runway_geometry'])],
              'stands': [stand(s, set(shelters['airdromes'].get(str(d['id']), []))) for s in d['stands']],
              **({'isUnseen': True} if d['id'] in UNSEEN.get(a.theatre, ()) else {})}
             for d in sorted(game['airdromes'], key=lambda d: d['id']) if grid.contains(d['x'], d['z'])]
    write_json_section(a.out, 'airfields', found, [game['source'], *([shelters['source']] if a.shelters else [])])


if __name__ == '__main__':
    main()
