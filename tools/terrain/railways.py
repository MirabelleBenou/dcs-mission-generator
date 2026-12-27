"""The railways of the map layers.

    python3 railways.py --layers <edition> --out <sections>
"""
from layers import edition_of
from layers import lines as layer_lines
from lines import simplify
from roads import keep_where
from theatres import grid_of, section_parser, write_json_section

TOLERANCE_M = 5


def main():
    p = section_parser(__doc__)
    p.add_argument('--layers', required=True, help='an edition of the map layers')
    a = p.parse_args()
    grid = grid_of(a)
    kept = keep_where(layer_lines(a.layers, 'rail', a.theatre), lambda q: grid.contains(q[:, 0], q[:, 1]))
    lines = [simplify(line, TOLERANCE_M).round().astype(int).tolist() for line in kept]
    write_json_section(a.out, 'railways', lines, [edition_of(a.layers)])


if __name__ == '__main__':
    main()
