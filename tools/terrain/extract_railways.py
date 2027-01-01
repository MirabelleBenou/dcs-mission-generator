"""Reads the railways of the F10 map tiles: the black lines. A double track, or a yard, is one line.

    python3 extract_railways.py --theatre GermanyCW --tiles <F10 tiles> --zoom 14 --source "DCS F10 map tiles, zoom 14" --out rails.npz
"""
from extract_roads import (across_decks, close_gaps, dead_ends, in_metres, metres_per_pixel, network, prune, read_lines, tile_parser,
                           touching, write_lines)
import flat_map
from skeleton import deck_mask, rail_mask, skeleton, trace
from tiles import Tiles

STUB_M = 400
ISLAND_M = 4000             # a name on the map is black too, and much shorter


def rail_edges(square):
    """The railways of a square, in pixels of its frame."""
    flat = square.tiles.flat
    lines = trace(skeleton(flat_map.rail_mask(square) if flat else rail_mask(square)))
    edges = network(lines) if lines else []
    if not edges:
        return edges
    # where thin lines are looked for, a shade has the colour of a deck: nobody turns on it
    edges = across_decks(close_gaps(edges, flat)[0], flat_map.deck_mask(square, rails=True) if flat else deck_mask(square), flat,
                         winding=not (flat and flat.dashes))
    return touching(edges, dead_ends(edges))


def extract(theatre, tiles, zoom, side, tolerance, pieces=None, island=ISLAND_M):
    """The railways as lines in DCS metres that meet at their ends, and the edge of the zone they cover. `island`: the least length, in
    metres, of what touches no other railway."""
    tiles = Tiles(tiles, zoom, flat_map.drawing_of(theatre))
    edges = prune(read_lines(tiles, side, rail_edges), metres_per_pixel(tiles.frame, theatre), STUB_M, island)
    return in_metres(edges, tiles.frame, theatre, tolerance), tiles.outlines(theatre, pieces)


def main():
    p = tile_parser(__doc__)
    p.add_argument('--island', type=float, default=ISLAND_M, metavar='METRES',
                   help='the least length of a railway that touches no other: short where no name of the map is black')
    a = p.parse_args()
    write_lines(a.out, *extract(a.theatre, a.tiles, a.zoom, a.side, a.tolerance, a.pieces, a.island), a.source)


if __name__ == '__main__':
    main()
