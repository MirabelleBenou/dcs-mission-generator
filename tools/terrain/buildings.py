"""The buildings drawn on the map tiles, with their footprint and heading.

    python3 buildings.py --buildings <buildings.npz> --out <sections>
"""
import numpy as np

from packing import deltas, varints
from theatres import grid_of, section_parser, write_section


def main():
    p = section_parser(__doc__)
    p.add_argument('--buildings', required=True, help='the buildings, from extract_buildings.py')
    a = p.parse_args()
    grid = grid_of(a)
    with np.load(a.buildings) as f:
        found, source = f['buildings'], str(f['source'])
    found = found[grid.contains(found[:, 0], found[:, 1])]
    found = found[np.lexsort((found[:, 1], found[:, 0] // 1000))]
    x, y, length, width, heading = found.T
    data = b''.join(varints(c) for c in (deltas(x), deltas(y), length, width, heading))
    write_section(a.out, 'buildings', data, {'count': len(found)}, [source])


if __name__ == '__main__':
    main()
