"""The tools of the terrain on the flat map of the Persian Gulf, in the colours of the game: a sheet drawn here, and what comes with it."""
import gzip
import json
import math
import struct

import pytest

from test_terrain_tools import GRID, SOUTH, WEST, ZOOM, Map, run, small  # noqa: F401

cv2 = pytest.importorskip('cv2')
np = pytest.importorskip('numpy')

import extract_bridges  # noqa: E402
import extract_buildings  # noqa: E402
import extract_cover  # noqa: E402
import extract_railways  # noqa: E402
import extract_roads  # noqa: E402
import extract_runways  # noqa: E402
import fill_tiles  # noqa: E402
import flat_map  # noqa: E402
import ground  # noqa: E402
import osm_names  # noqa: E402
import roads  # noqa: E402
import theatres  # noqa: E402
import tiles  # noqa: E402

# blue, green, red
SAND, ROCK, TOWN, SEA, CONCRETE = (148, 215, 236), (55, 106, 141), (70, 156, 218), (135, 129, 54), (133, 145, 149)
RED, SMALL, HOUSE, TRACK = (19, 36, 156), (36, 73, 172), (73, 86, 88), (4, 7, 8)
WIRE, CONTOUR, WHITE = (69, 92, 101), (65, 104, 125), (225, 230, 232)


@pytest.fixture
def sand(small, monkeypatch):
    """The square is drawn as the Persian Gulf is."""
    theatres.DRAWN_FLAT.add('Syria')
    monkeypatch.setattr(flat_map, 'drawing_of', lambda theatre: flat_map.SAND)
    yield
    theatres.DRAWN_FLAT.discard('Syria')


def sand_sheet():
    """A town and a hill by a creek, a main road that a bridge takes over it, a small road, a railway and a power line."""
    sheet = Map()
    sheet.image[:] = SAND
    sheet.patch(TOWN, (200, 1800), (1200, 1800), (1200, 2900), (200, 2900))
    sheet.patch(ROCK, (2200, 1800), (3000, 1800), (3000, 2900), (2200, 2900))
    for y in (2000, 2200, 2400):
        sheet.road((2200, y), (3000, y + 40), colour=CONTOUR, width=1)
    sheet.road((-900, 1000), (4100, 1000), colour=SEA, width=9)
    sheet.road((1600, -900), (1600, 3900), colour=RED, width=5)
    sheet.road((1600, 950), (1600, 1050), colour=HOUSE, width=5)
    sheet.road((1600, 2350), (600, 2350), (600, 3900), colour=SMALL, width=1)
    sheet.road((1900, -900), (1900, 4100), colour=TRACK, width=2)
    sheet.road((-900, 3100), (4100, 1300), colour=WIRE, width=1)
    for x in range(300, 1100, 100):
        sheet.patch(HOUSE, (x, 2000), (x + 40, 2000), (x + 40, 2070), (x, 2070))
    return sheet


def test_in_the_colours_of_the_game_each_thing_is_told(tmp_path, sand):
    directory = sand_sheet().save(tmp_path / 'tiles')
    cover, grid = extract_cover.extract('Syria', directory, ZOOM)

    def at_place(x, y):
        return cover[int(grid.north - SOUTH - x) // 25, int(WEST + y - grid.west) // 25]
    assert at_place(1000, 2600) == at_place(600, 2700) == ground.TOWN
    assert at_place(2600, 2600) == at_place(2600, 2210) == at_place(2300, 300) == ground.FREE, 'no rock and no contour is a wood'
    assert at_place(1000, 1000) == at_place(3000, 1000) == ground.WATER
    line = [at_place(x, 3100 - 0.36 * (x + 900)) for x in range(2000, 2200, 25)]
    assert ground.TOWN not in line, 'nor is the power line a house'
    assert len(extract_buildings.extract('Syria', directory, ZOOM)) == 8, 'neither the bridge nor the railway is a building'


def test_in_the_colours_of_the_game_the_ways_are_read(monkeypatch, tmp_path, sand):
    directory = sand_sheet().save(tmp_path / 'tiles')
    options = ['--theatre', 'Syria', '--tiles', directory, '--source', 'made up']
    for tool, name in ((extract_roads, 'roads'), (extract_railways, 'rails')):
        run(monkeypatch, tool, *options, '--out', tmp_path / f'{name}.npz')
    with np.load(tmp_path / 'roads.npz') as f:
        lines, main = np.split(f['points'], np.cumsum(f['counts'])[:-1]), f['main']
    wide = np.concatenate([line for line, is_main in zip(lines, main) if is_main])
    assert abs(wide[:, 0] - SOUTH - 1600).max() < 15 and np.ptp(wide[:, 1]) > 4500, 'the main road is wide, though as wide as a coast'
    small_ones = np.concatenate([line for line, is_main in zip(lines, main) if not is_main])
    assert small_ones[:, 0].min() < SOUTH + 620, 'the other is a road too'
    with np.load(tmp_path / 'rails.npz') as f:
        assert abs(f['points'][:, 0] - SOUTH - 1900).max() < 12, 'neither a house nor the power line is a railway'
    run(monkeypatch, extract_bridges, *options, '--roads', tmp_path / 'roads.npz', '--rails', tmp_path / 'rails.npz',
        '--out', tmp_path / 'bridges.npz')
    found = np.load(tmp_path / 'bridges.npz')['bridges']
    assert sorted(found[:, 4]) == [0, 1]
    for x, y, heading, _, kind in found:
        assert np.hypot(x - SOUTH - (1900 if kind else 1600), y - WEST - 1000) < 15 and abs(heading - 90) < 3


def test_a_deck_of_one_pixel_over_the_water_is_one():
    image = np.full((9, 9, 4), (*SEA, 255), np.uint8)
    image[4, :, :3] = (np.array(SEA) + HOUSE) // 2
    assert flat_map.SAND.deck(image)[4].all() and flat_map.SAND.deck(image).sum() == 9 and not flat_map.SAND.dark(image).any()


def test_a_road_paler_than_a_pixel_is_followed_where_nothing_else_is_as_red():
    """One pixel out of two of a thin road that goes askew is hardly red, on sand as on rock; the edge of a town is not."""
    for bare in (SAND, ROCK):
        image = np.full((60, 60, 4), (*bare, 255), np.uint8)
        image[:, :14, :3] = TOWN
        image[:, 14, :3] = (np.array(TOWN) + bare) // 2
        for i in range(5, 55):
            image[i, 20 + i // 2, :3] = SMALL if i % 2 else np.array(bare) + (np.array(RED) - bare) * 3 // 10
        marks = flat_map.SAND.roads(image)
        assert all(marks[i, 20 + i // 2] & flat_map.LIKELY for i in range(5, 55)) and not marks[:, :17].any()
        thin = flat_map.road_mask(marks, np.zeros((60, 60), np.uint8), False)
        assert cv2.connectedComponents(thin)[0] == 2, 'one road, in one piece'


def test_a_road_on_a_pier_is_no_bridge(monkeypatch, tmp_path, sand):
    sheet = Map()
    sheet.image[:] = SAND
    sheet.road((-900, 1000), (4100, 1000), colour=SEA, width=60)
    sheet.road((1600, -900), (1600, 3900), colour=RED, width=5)
    sheet.road((2600, -900), (2600, 3900), colour=RED, width=5)
    sheet.road((2600, 700), (2600, 1300), colour=HOUSE, width=5)
    directory = sheet.save(tmp_path / 'tiles')
    lines = [np.array([[SOUTH + x, WEST - 800.0], [SOUTH + x, WEST + 3800.0]]) for x in (1600, 2600)]
    extract_roads.write_lines(tmp_path / 'roads.npz', lines, [np.zeros((3, 2))], 'made up')
    found = extract_bridges.extract('Syria', directory, ZOOM, [tmp_path / 'roads.npz'])
    assert len(found) == 1 and abs(found[0, 0] - SOUTH - 2600) < 15


def airport(name, start, end, x=1600, y=1600):
    return {'id': 1, 'name': name, 'x': SOUTH + x, 'z': WEST + y, 'stands': [],
            'runways': [{'name': f'{start}-{end}', 'start': start, 'end': end}]}


def test_a_runway_goes_from_one_white_block_to_the_other(tmp_path, sand):
    sheet = Map()
    sheet.image[:] = SAND
    # a runway of 2,400 m that heads 090, longer on the ground than between its thresholds, and a taxiway beside it
    sheet.road((1600, 200), (1600, 3000), colour=CONCRETE, width=7)
    sheet.road((1900, 200), (1900, 3000), colour=CONCRETE, width=3)
    for y in range(500, 2700, 60):
        sheet.road((1600, y), (1600, y + 30), colour=WHITE, width=1)
    for y in (400, 2800):
        sheet.patch(WHITE, (1585, y - 15), (1615, y - 15), (1615, y + 15), (1585, y + 15))
    read = tiles.Tiles(sheet.save(tmp_path / 'tiles'), ZOOM, flat_map.SAND)
    (names,), (runway,) = extract_runways.measured(airport('Here', '27', '09'), read, 'Syria')
    assert names['start'] == '27' and abs(math.degrees(-runway['course']) % 360 - 270) < 1, 'headed as its first name says'
    assert abs(runway['x'] - SOUTH - 1600) < 12 and abs(runway['z'] - WEST - 1600) < 15
    assert abs(runway['length'] - 2430) < 30 and 40 < runway['width'] < 75
    assert extract_runways.measured(airport('Here', '18', '36'), read, 'Syria') == ([], []), 'nothing goes that way: nothing is made up'
    assert extract_runways.measured(airport('Far', '09', '27', x=90000), read, 'Syria') == ([], []), 'no tile there'


def test_the_open_sea_comes_from_a_lower_zoom(tmp_path):
    for name in ('fine', 'coarse'):
        (tmp_path / name).mkdir()
    here = np.full((tiles.TILE, tiles.TILE, 4), (*SAND, 255), np.uint8)
    for column, row in ((80, 160), (83, 162)):
        cv2.imwrite(str(tmp_path / 'fine' / f'14_{column}_{row}.png'), here)
    coarse = np.full((tiles.TILE, tiles.TILE, 4), (*SEA, 255), np.uint8)
    coarse[40, 40] = (*SAND, 255)                                                   # an islet, on the tile 81, 161
    cv2.imwrite(str(tmp_path / 'coarse' / '11_10_20.png'), coarse)
    assert fill_tiles.fill_sea(tmp_path / 'fine', tmp_path / 'coarse', 11, 14, flat_map.SAND) == 4 * 3 - 3
    names = {f.name for f in (tmp_path / 'fine').iterdir()}
    assert '14_81_161.png' not in names and '14_82_161.png' in names and '14_84_160.png' not in names, 'between the others only'
    assert (cv2.imread(str(tmp_path / 'fine' / '14_82_161.png'), cv2.IMREAD_UNCHANGED) == (*SEA, 255)).all()


def test_a_map_in_pieces_has_a_zone_for_each_of_the_large_ones(tmp_path):
    here = np.full((tiles.TILE, tiles.TILE, 4), (*SAND, 255), np.uint8)
    for column, row in [(c, r) for c in range(10000, 10004) for r in range(7000, 7004)] + [(10010, 7000), (10011, 7000), (10020, 7000)]:
        cv2.imwrite(str(tmp_path / f'14_{column}_{row}.png'), here)
    read = tiles.Tiles(tmp_path, 14)
    assert [len(read.outlines('PersianGulf', least)) for least in (None, 2, 1)] == [1, 2, 3]
    assert np.allclose(read.outlines('PersianGulf', 2)[0], read.outline('PersianGulf'))
    lines, zones = [np.array([[0.0, 0], [100, 0]])] * 2, read.outlines('PersianGulf', 2)
    extract_roads.write_lines(tmp_path / 'lines.npz', lines, zones, 'made up')
    again, kept, _ = roads.read_fine([tmp_path / 'lines.npz'])
    assert len(kept) == 2 and [zone.tolist() for zone in again] == [zone.tolist() for zone in zones]


# ---------------------------------------------------------------- the names

def varint(value):
    out = b''
    while value > 127:
        out, value = out + bytes([value & 127 | 128]), value >> 7
    return out + bytes([value])


def field(number, value):
    if isinstance(value, int):
        return varint(number << 3) + varint(value)
    value = value.encode() if isinstance(value, str) else value
    return varint(number << 3 | 2) + varint(len(value)) + value


def basemap(places):
    """A PMTiles of one tile, the whole world, with these places: (what is said, column, row), out of 4,096."""
    keys = sorted({key for said, _, _ in places for key in said})
    values = sorted({value for said, _, _ in places for value in said.values()})
    layer = field(1, 'places') + b''.join(field(2, field(2, b''.join(
        varint(keys.index(key)) + varint(values.index(value)) for key, value in said.items())) + field(4, b''.join(
            varint(v) for v in (9, 2 * x, 2 * y)))) for said, x, y in places)
    layer += b''.join(field(3, key) for key in keys) + b''.join(field(4, field(1, value)) for value in values) + field(5, 4096)
    tile = gzip.compress(field(3, field(1, 'roads')) + field(3, layer))
    root = b''.join(varint(v) for v in (1, 0, 1, len(tile), 1))
    places_of_parts = ((127, len(root)), (0, 0), (0, 0), (127 + len(root), len(tile)))
    head = b'PMTiles\x03' + b''.join(struct.pack('<QQ', *part) for part in places_of_parts)
    return head.ljust(127, b'\0') + root + tile


def test_a_place_keeps_its_name_when_the_game_has_its_houses(tmp_path, monkeypatch, sand):
    (tmp_path / 'map.pmtiles').write_bytes(basemap([
        ({'kind_detail': 'village', 'name': 'القرية', 'name:en': 'Al Qarya'}, 2600, 1800),
        ({'kind_detail': 'town', 'name': 'Madina'}, 2000, 2000),
        ({'kind_detail': 'village', 'name': 'قرية'}, 2100, 2000), ({'kind_detail': 'farm', 'name': 'Mazraa'}, 2200, 2000)]))
    found = sorted(osm_names.names_of(tmp_path / 'map.pmtiles'))
    assert [(rank, name) for rank, name, _, _ in found] == [(1, 'Madina'), (2, 'Al Qarya')], 'in Latin letters, and a place where one lives'
    assert abs(found[0][3] - (2000 / 4096 * 360 - 180)) < 1e-6 and abs(found[0][2] - 4.21) < 0.01

    cover = np.zeros((128, 128), np.uint8)
    cover[:40, :40] = ground.TOWN
    np.savez(tmp_path / 'cover.npz', cover=cover, north=GRID.north, west=GRID.west, source='made up')
    there = osm_names.drawn_houses(tmp_path / 'cover.npz', 'Syria')

    def place(rank, name, south, east):
        lat, lon = osm_names_degrees(GRID.north - south, GRID.west + east)
        return rank, name, lat, lon
    found = [place(2, 'Beside', 600, 700), place(0, 'City', 500, 500), place(3, 'City', 500, 1400), place(2, 'Nowhere', 2900, 2900),
             place(2, 'Close', 1300, 1000)]
    kept = osm_names.kept(found, 'Syria', there)
    assert [name for name, _, _ in kept] == ['City', 'Close']


def osm_names_degrees(x, y):
    from projection import to_degrees
    return tuple(float(v) for v in to_degrees('Syria', x, y))


def test_the_stands_of_pydcs_say_their_shelter_themselves(tmp_path, monkeypatch, small):
    import airfields
    stand = {'name': 'A1', 'crossroad_index': 3, 'x': SOUTH + 1, 'z': WEST + 1, 'heli': True, 'plane': True,
             'length': 20, 'width': 18, 'height': 7}
    stands = [{**stand, 'sheltered': True}, {**stand, 'sheltered': False}]
    one = {**airport('Here', '09', '27'), 'runways': [], 'runway_geometry': [], 'stands': stands}
    (tmp_path / 'airfields.json').write_text(json.dumps({'source': 'pydcs', 'airdromes': [one]}))
    run(monkeypatch, airfields, '--airfields', tmp_path / 'airfields.json', '--out', tmp_path)
    (written,) = json.loads((tmp_path / 'airfields.raw').read_text())
    assert [s['sheltered'] for s in written['stands']] == [True, False]
    assert json.loads((tmp_path / 'airfields.json').read_text())['sources'] == ['pydcs']
