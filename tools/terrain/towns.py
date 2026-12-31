"""The named places of the map, spelled as the game does.

    python3 towns.py --layers <edition> --out <sections>
"""
import csv
import os

from layers import edition_of, source_of
from projection import to_metres
from theatres import grid_of, section_parser, write_json_section


def main():
    p = section_parser(__doc__)
    p.add_argument('--layers', required=True, help='an edition of the map layers')
    a = p.parse_args()
    grid = grid_of(a)
    with open(os.path.join(a.layers, 'noms.csv'), encoding='utf-8') as f:
        rows = list(csv.DictReader(f))
    places = to_metres(a.theatre, [float(r['lat']) for r in rows], [float(r['lon']) for r in rows])
    towns = [{'name': r['nom'].strip(' %'), 'x': round(float(x)), 'y': round(float(y))}
             for r, (x, y) in zip(rows, places) if grid.contains(x, y)]
    write_json_section(a.out, 'towns', sorted(towns, key=lambda t: (t['name'], t['x'], t['y'])),
                       [edition_of(a.layers), *source_of(a.layers)])


if __name__ == '__main__':
    main()
