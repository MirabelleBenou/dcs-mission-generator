"""The railways of the map layers, those read on the map tiles, or those of the game's own road file.

    python3 railways.py --layers <edition> --out <sections>
    python3 railways.py --tiles <rails.npz> --out <sections>
    python3 railways.py --game <reseau.zip> --out <sections>
"""
from game_roads import is_rail, pieces, settled
from layers import edition_of
from layers import lines as layer_lines
from lines import simplify
from roads import keep_where, read_fine
from theatres import grid_of, section_parser, write_json_section

TOLERANCE_M = 5


def main():
    p = section_parser(__doc__)
    where = p.add_mutually_exclusive_group(required=True)
    where.add_argument('--layers', help='an edition of the map layers')
    where.add_argument('--tiles', help='the railways read on the map tiles, from extract_railways.py')
    where.add_argument('--game', help='the network read in the road file of the game')
    a = p.parse_args()
    grid = grid_of(a)
    if a.game:
        net, whole = settled(a.game, is_rail)
        found, sources = pieces(net, whole, grid), [net.source]
    elif a.layers:
        found, sources = layer_lines(a.layers, 'rail', a.theatre), [edition_of(a.layers)]
    else:
        _, found, sources = read_fine([a.tiles])
    kept = keep_where([line for line in found if len(line)], lambda q: grid.contains(q[:, 0], q[:, 1]))
    lines = [simplify(line, TOLERANCE_M).round().astype(int).tolist() for line in kept]
    write_json_section(a.out, 'railways', lines, sources)


if __name__ == '__main__':
    main()
