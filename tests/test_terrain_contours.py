"""The relief that the F10 map draws, and the colours of Nevada: on the square of test_terrain_tools.py, a hill 200 m high."""
import gzip
import struct

import pytest

from test_terrain_sand import HOUSE, SAND, field, sand, varint  # noqa: F401
from test_terrain_tools import GRID, SOUTH, WEST, ZOOM, Map, run, small  # noqa: F401

cv2 = pytest.importorskip('cv2')
np = pytest.importorskip('numpy')

import drawn_relief  # noqa: E402
import extract_contours  # noqa: E402
import flat_map  # noqa: E402
import ground  # noqa: E402
import slope  # noqa: E402
import tiles  # noqa: E402



@pytest.fixture
def desert(sand, monkeypatch):
    """The square is drawn as Nevada is: the colour of its ground says nothing of the altitude."""
    monkeypatch.setattr(flat_map, 'drawing_of', lambda theatre: flat_map.DESERT)


LINE = (138, 204, 226)      # a contour line on the lowest sand, blue, green, red
MIDDLE, FOOT_M, TOP_M = 1600, 1250, 250     # the hill goes from 200 m, this far from its middle, to 400 m: a slope of 11.3 degrees


def ring(metres):
    turn = np.linspace(0, 2 * np.pi, 61)
    return [(MIDDLE + metres * np.cos(a), MIDDLE + metres * np.sin(a)) for a in turn]


def hill():
    sheet = Map()
    sheet.image[:] = SAND
    for metres in range(TOP_M, FOOT_M + 1, 125):
        sheet.road(*ring(metres), colour=LINE, width=1)
    return sheet


def cells(values, metres):
    """The values of the cells this far from the middle of the hill, to half a cell."""
    row, column = np.indices(values.shape)
    away = np.hypot((row + 0.5) * 100 - (GRID.north - SOUTH - MIDDLE), (column + 0.5) * 100 - MIDDLE)
    return values[abs(away - metres) < 50]


def world_lines():
    """What a basemap says of the same hill: its lines of 200 and 400 m."""
    metres, there = np.zeros((32, 32), np.float32), np.zeros((32, 32), bool)
    for away, altitude in ((FOOT_M, 200), (TOP_M, 400)):
        row, column = np.round((np.array(ring(away)) * [-1, 1] + [GRID.north - SOUTH, 0]) / 100 - 0.5).astype(int).T
        metres[row, column], there[row, column] = altitude, True
    return metres, there


def test_the_lines_of_the_map_say_how_steep_and_how_high(tmp_path, desert):
    read = extract_contours.extract('Syria', [tiles.Tiles(hill().save(tmp_path / 'tiles'), ZOOM)])
    nowhere = np.zeros((32, 32), bool)
    metres, steep = drawn_relief.relief(read, *world_lines(), nowhere, nowhere)
    assert abs(np.median(cells(metres, 750)) - 300) < 15 and abs(cells(metres, 750) - 300).max() < 40
    assert abs(np.median(cells(steep, 750)) - 11.3) < 2, 'one line every 125 m'
    assert cells(steep, 2000).max() < 3, 'no line, no slope'
    assert abs(np.median(slope.slope_deg(metres)[cells_mask(750)]) - 11.3) < 3


def cells_mask(metres):
    return np.isin(np.arange(32 * 32).reshape(32, 32), cells(np.arange(32 * 32).reshape(32, 32), metres))


def test_without_the_lines_of_the_world_the_ground_is_as_steep(tmp_path, monkeypatch, desert):
    read = extract_contours.extract('Syria', [tiles.Tiles(hill().save(tmp_path / 'tiles'), ZOOM)])
    nowhere = np.zeros((32, 32), bool)
    metres, steep = drawn_relief.relief(read, np.zeros((32, 32), np.float32), nowhere, nowhere, nowhere)
    assert np.median(cells(steep, 750)) > 9
    np.save(tmp_path / 'elevation.npy', np.zeros((32, 32), np.float32))
    np.save(tmp_path / 'steepness.npy', steep)
    run(monkeypatch, slope, '--elevation', tmp_path / 'elevation.npy', '--source', 'made up', '--at-least', tmp_path / 'steepness.npy',
        '--out', tmp_path)
    from packing import unpack_grid
    import json
    said = unpack_grid((tmp_path / 'slope.raw').read_bytes(), json.loads((tmp_path / 'slope.json').read_text())['meta'])
    assert np.median(cells(said, 750)) >= 2, 'the steeper of the two measures is kept'


def test_a_lake_is_level_and_the_relief_ends_with_the_tiles(tmp_path, desert, monkeypatch):
    read = extract_contours.extract('Syria', [tiles.Tiles(hill().save(tmp_path / 'tiles'), ZOOM)])
    nowhere, lake, unknown = np.zeros((32, 32), bool), np.zeros((32, 32), bool), np.zeros((32, 32), bool)
    lake[cells_mask(900)] = unknown[:, -5:] = True
    monkeypatch.setitem(drawn_relief.GRIDS, 'Syria', GRID)
    metres, steep = drawn_relief.whole('Syria', read, *world_lines(), nowhere, lake, unknown)
    assert not steep[lake].any() and np.median(steep[cells_mask(700)]) > 9
    assert np.isnan(metres[:, -5:]).all() and not np.isnan(metres[:, :-5]).any()


def test_a_line_under_a_house_is_not_missed_for_flat_ground(tmp_path, desert):
    sheet = hill()
    sheet.patch(HOUSE, (1500, 2200), (1700, 2200), (1700, 2500), (1500, 2500))
    read = extract_contours.extract('Syria', [tiles.Tiles(sheet.save(tmp_path / 'tiles'), ZOOM)])
    _, steep = drawn_relief.relief(read, *world_lines(), *np.zeros((2, 32, 32), bool))
    row, column = int((GRID.north - SOUTH - 1600) // 100), 23
    assert read['metres'][row, column] < drawn_relief.SEEN_M, 'nothing is seen there'
    assert steep[row, column + 3] > 7, 'and beside it the lines count over what is seen'


def test_the_lower_zoom_is_read_where_the_other_has_no_tile(tmp_path, desert):
    whole = tiles.Tiles(hill().save(tmp_path / 'tiles'), ZOOM)
    below = tmp_path / 'below'
    below.mkdir()
    pairs = {(column // 2, row // 2) for column, row in whole.names}
    for column, row in pairs:
        parts = [[whole.names.get((2 * column + i, 2 * row + j)) for i in (0, 1)] for j in (0, 1)]
        bare = np.full((tiles.TILE, tiles.TILE, 3), SAND, np.uint8)
        image = np.vstack([np.hstack([cv2.imread(f'{tmp_path}/tiles/{name}') if name else bare for name in line]) for line in parts])
        cv2.imwrite(str(below / f'{ZOOM - 1}_{column}_{row}.png'), image[::2, ::2])
    left = [name for (column, _), name in whole.names.items() if column > whole.frame.left + 1]
    for name in left:
        (tmp_path / 'tiles' / name).unlink()
    both = extract_contours.extract('Syria', [tiles.Tiles(str(tmp_path / 'tiles'), ZOOM), tiles.Tiles(str(below), ZOOM - 1)])
    assert both['metres'].min() > 0
    assert np.ptp([np.median(part) for part in np.array_split(both['metres'][8:24], 4, 1)]) < 300, 'no pixel counts twice'


def vector_tile(layer, lines):
    """A tile with one layer of lines: (altitude, points from 0 to 1)."""
    def signed(v):
        return varint(v << 1 ^ v >> 63)
    body = field(1, layer) + field(3, 'alt') + b''.join(field(4, field(4, altitude)) for altitude, _ in lines) + field(5, 4096)
    for i, (_, points) in enumerate(lines):
        places = np.round(np.array(points) * 4096).astype(int)
        steps = np.diff(places, axis=0, prepend=[[0, 0]]).tolist()
        orders = varint(1 << 3 | 1) + b''.join(map(signed, steps[0])) + varint((len(steps) - 1) << 3 | 2)
        orders += b''.join(signed(v) for step in steps[1:] for v in step)
        body += field(2, field(2, varint(0) + varint(i)) + field(4, orders))
    return gzip.compress(field(3, body))


def test_the_contour_lines_of_a_basemap_are_read(tmp_path, small):
    from projection import to_pixels
    points = np.array([[SOUTH + 1600, WEST + 300], [SOUTH + 1600, WEST + 2900]])
    column, row = to_pixels('Syria', *points.T, 0)
    tile = vector_tile('courbes', [(600, np.stack([column, row], 1) / 256)])
    root = b''.join(varint(v) for v in (1, 0, 1, len(tile), 1))
    head = b'PMTiles\x03' + b''.join(struct.pack('<QQ', *part) for part in ((127, len(root)), (0, 0), (0, 0), (127 + len(root), len(tile))))
    (tmp_path / 'map.pmtiles').write_bytes(head.ljust(127, b'\0') + root + tile)
    metres, there = drawn_relief.real_lines(tmp_path / 'map.pmtiles', 'Syria')
    # the whole world is one tile here: its 4,096 parts are 8 km each
    assert there.shape == (32, 32) and set(np.unique(metres)) <= {0, 600}


def test_in_nevada_the_trees_are_a_wood_and_the_grid_is_no_railway():
    image = np.full((40, 90, 4), (96, 158, 198, 255), np.uint8)
    image[5:7, 5:7, :3] = (22, 75, 57)
    image[20, :, :3] = (45, 58, 61)
    image[30, :, :3] = (70, 79, 77)
    drawing = flat_map.DESERT
    assert drawing.wood(image).sum() == 4 and drawing.track(image)[20].all() and not drawing.track(image)[30].any()
    assert not drawing.deck(image)[18:23].any(), 'nor is the edge of the railway a bridge'


def test_the_colour_of_the_ground_tells_its_altitude_where_it_changes():
    image = np.full((9, 9, 4), (*SAND, 255), np.uint8)
    image[:, 5:, :3] = (119, 182, 214)
    metres, weight = extract_contours.Scale(flat_map.SAND.heights).read(image)
    assert metres[4, 1] < 10 and abs(metres[4, 7] - 200) < 15 and weight[4, 7] > 0
    image[:, :, :3] = (54, 105, 139)
    assert not extract_contours.Scale(flat_map.SAND.heights).read(image)[1].any(), 'from 900 m up it is always the same brown'


def test_a_dry_lake_far_from_the_airfields_is_no_concrete():
    far = ground.far_from([{'x': GRID.north - 400, 'z': GRID.west + 400}], GRID, 1000)
    assert not far[4, 4] and not far[4, 12] and far[4, 16] and far[30, 30]
