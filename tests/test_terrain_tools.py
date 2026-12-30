"""The tools that make a terrain file, on a square of 3.2 km made up here: what goes in is written or drawn below."""
import csv
import gzip
import json
import struct
import subprocess
import sys
import zipfile

import pytest

from common import ROOT

np = pytest.importorskip('numpy')
cv2 = pytest.importorskip('cv2')
pytest.importorskip('scipy')
pytest.importorskip('skimage')
sys.path.insert(0, str(ROOT / 'tools' / 'terrain'))

import airfields  # noqa: E402
import altitude  # noqa: E402
import assemble  # noqa: E402
import borders  # noqa: E402
import bridges  # noqa: E402
import buildings  # noqa: E402
import extract_bridges  # noqa: E402
import extract_buildings  # noqa: E402
import extract_cover  # noqa: E402
import extract_railways  # noqa: E402
import extract_roads  # noqa: E402
import fill_tiles  # noqa: E402
import graph  # noqa: E402
import ground  # noqa: E402
import light_borders  # noqa: E402
import lines  # noqa: E402
import packing  # noqa: E402
import projection  # noqa: E402
import railways  # noqa: E402
import roads  # noqa: E402
import slope  # noqa: E402
import taxiways  # noqa: E402
import theatres  # noqa: E402
import tiles  # noqa: E402
import towns  # noqa: E402

GRID = theatres.Grid(north=-10000, west=60000, rows=32, columns=32)
SOUTH, WEST = GRID.south, GRID.west
ZOOM = 14
# blue, green, red
BARE, RED, GREY, GREEN, SHADED, ORANGE = (90, 160, 200), (10, 20, 160), (60, 75, 80), (20, 95, 100), (12, 83, 88), (68, 166, 240)
BLUE, DECK, BLACK, CROSS = (138, 130, 36), (126, 150, 150), (0, 0, 0), (0, 0, 255)
ROAD, BORDER, SHADE = (6, 20, 150), (14, 39, 190), (30, 60, 80)
GREEN_ROAD, LIGHT_BORDER = (6, 19, 134), (37, 67, 178)


def at(x, y):
    """A point given from the south-west corner of the square."""
    return [SOUTH + x, WEST + y]


def rectangle(x0, y0, x1, y1):
    return [at(x0, y0), at(x0, y1), at(x1, y1), at(x1, y0), at(x0, y0)]


def to_degrees(points):
    lat, lon = projection.to_degrees('Syria', *np.array(points, float).T)
    return np.round(np.stack([lon, lat], 1), 8).tolist()


# ---------------------------------------------------------------- what goes in

LAYERS = {
    'forets': [[rectangle(2400, 0, 3200, 800), rectangle(2700, 300, 2900, 500)]],       # a wood with a clearing
    'agglomerations': [[rectangle(0, 2400, 800, 3200)]],
    'eau': [[rectangle(0, 0, 400, 400)]],
}
LINES = {
    'routes': [[at(1600, 0), at(1600, 3200)], [at(0, 1200), at(3200, 1200)]],
    'rail': [[at(600, 100), at(600, 3100)]],
    'cours_eau': [[at(0, 1050), at(2000, 1050)]],
}
AIRFIELD = {'id': 7, 'name': 'Somewhere', 'x': SOUTH + 2400, 'z': WEST + 2400, 'runways': [{'name': '09-27', 'start': '09', 'end': '27'}],
            'runway_geometry': [{'name': '9', 'x': SOUTH + 2400, 'z': WEST + 2400, 'course': -np.pi / 2, 'length': 500, 'width': 40}],
            'stands': [{'name': 'A1', 'crossroad_index': 3, 'x': SOUTH + 2050, 'z': WEST + 2050, 'heli': True, 'plane': False,
                        'length': 20, 'width': 18, 'height': 7}]}
TAXIWAY = [at(2050, 2050), at(2050, 2950)]


def write_layer(path, kind, shapes):
    rows = [json.dumps({'type': 'Feature', 'id': i, 'properties': {}, 'geometry': {'type': kind, 'coordinates': s}}, separators=(',', ':'))
            for i, s in enumerate(shapes)]
    with gzip.open(path, 'wt', encoding='utf-8') as f:
        f.write('{"type":"FeatureCollection","features":[' + ',\n'.join(rows) + ']}')


def rn5(kinds, stretches):
    """A taxiway file of the game with these stretches: [(place in kinds, points)]."""
    def text(s):
        return struct.pack('<I', len(s)) + s.encode()
    out = bytes(32) + text('t5::rn5file') + bytes(4) + struct.pack('<I', len(kinds)) + b''.join(map(text, kinds)) + struct.pack('<I', 0)
    out += struct.pack('<I', len(stretches))
    for i, (kind, points) in enumerate(stretches):
        out += struct.pack('<9I', 0, i, kind, 0, 0, 0, 0, 0, len(points)) + b''.join(struct.pack('<3d', x, 0, y) for x, y in points)
        out += struct.pack('<I', 1) + bytes(64) + struct.pack('<2I', 0, 2) + bytes(40) + bytes(12)
    return out


class Map:
    """A sheet of bare ground cut in tiles, on which things are drawn in metres from the corner of the square."""

    def __init__(self):
        left, top = (int(v // tiles.TILE) for v in projection.to_pixels('Syria', GRID.north, WEST, ZOOM))
        self.frame = tiles.Frame(ZOOM, left - 1, top - 1, 4, 4)
        self.image = np.full((*self.frame.shape, 3), BARE, np.uint8)

    def pixels(self, points):
        column, row = projection.to_pixels('Syria', *np.array([at(*p) for p in points], float).T, ZOOM)
        return np.stack([column - self.frame.left * tiles.TILE, row - self.frame.top * tiles.TILE], 1).round().astype(np.int32)

    def road(self, *points, colour=RED, width=2):
        cv2.polylines(self.image, [self.pixels(points)], False, colour, width)

    def patch(self, colour, *points):
        cv2.fillPoly(self.image, [self.pixels(points)], colour)

    def save(self, directory):
        directory.mkdir()
        for i in range(self.frame.across):
            for j in range(self.frame.down):
                part = self.image[j * tiles.TILE:(j + 1) * tiles.TILE, i * tiles.TILE:(i + 1) * tiles.TILE]
                cv2.imwrite(str(directory / f'{ZOOM}_{self.frame.left + i}_{self.frame.top + j}.png'), part)
        return str(directory)


@pytest.fixture
def small(monkeypatch):
    """The theatre is the square."""
    monkeypatch.setitem(theatres.GRIDS, 'Syria', GRID)


@pytest.fixture
def inputs(tmp_path, small):
    """Every input of the tools, in files."""
    layers = tmp_path / 'layers'
    layers.mkdir()
    (layers / 'MANIFESTE.json').write_text('{"edition": "made-up"}')
    for name, shapes in LAYERS.items():
        write_layer(layers / f'{name}.geojson.gz', 'Polygon', [[to_degrees(ring) for ring in shape] for shape in shapes])
    for name, shapes in LINES.items():
        write_layer(layers / f'{name}.geojson.gz', 'LineString', [to_degrees(shape) for shape in shapes])
    with open(layers / 'noms.csv', 'w', encoding='utf-8', newline='') as f:
        (lon, lat), = to_degrees([at(500, 2700)])
        csv.writer(f).writerows([['nom', 'lat', 'lon', 'type'], ['Village%', lat, lon, '']])
    (tmp_path / 'taxiways').mkdir()
    (tmp_path / 'taxiways' / 'Somewhere.rn5').write_bytes(rn5(['taxiway_12_5m', 'runway_40m'], [(0, TAXIWAY), (1, TAXIWAY)]))
    (tmp_path / 'airfields.json').write_text(json.dumps({'source': 'made up', 'airdromes': [AIRFIELD]}))
    (tmp_path / 'shelters.json').write_text(json.dumps({'source': 'made up', 'airdromes': {'7': [3]}}))
    (tmp_path / 'bridges.json').write_text(json.dumps({'ponts': []}))
    ramp = np.tile(np.arange(32) * 20.0, (32, 1)).astype(np.float32)        # climbs eastwards by one in five, 11.3 degrees
    ramp[:5, :5] = np.nan
    np.save(tmp_path / 'elevation.npy', ramp)
    return tmp_path


# ---------------------------------------------------------------- the bricks

def test_the_projection_puts_an_airfield_where_the_game_does():
    assert np.hypot(*(projection.to_metres('Syria', 34.5692756, 36.5714537) - [-51906.965, 60013.205])) < 0.1
    lat, lon = projection.to_degrees('Syria', -51906.965, 60013.205)
    assert (round(float(lat), 6), round(float(lon), 6)) == (34.569276, 36.571454)


def test_whole_numbers_are_written_seven_bits_at_a_time():
    assert packing.varints([0, -1, 1, 63, 64, -65, 300]) == bytes([0, 1, 2, 126, 128, 1, 129, 1, 216, 4])


def test_a_grid_is_an_index_of_blocks_then_the_mixed_ones():
    cells = np.zeros((16, 32), np.uint8)
    cells[:, :16] = 3
    cells[0, 17] = 5
    data, meta = packing.pack_grid(cells, theatres.Grid(1600, 0, 16, 32))
    assert data == bytes([3, 255, 0x50]) + bytes(127)
    assert (meta['rows'], meta['columns']) == (16, 32)


def test_a_line_is_cut_and_crossed_at_a_distance_from_its_start():
    line = np.array([[0, 0], [0, 100], [100, 100]], float)
    assert [p.tolist() for p in lines.cut(line, [50, 150])] == [[[0, 0], [0, 50]], [[0, 50], [0, 100], [50, 100]], [[50, 100], [100, 100]]]
    assert lines.crossings([line], [np.array([[50, 0], [50, 200]], float)]) == [(0, 150.0, 0, 100.0)]
    assert lines.crossings([line]) == []


def test_a_loop_and_a_hairpin_are_kept_when_a_line_is_simplified():
    loop = np.array([[0, 0], [0, 100], [100, 100], [100, 3], [100, 0], [0, 0]], float)
    assert lines.simplify(loop, 5).tolist() == [[0, 0], [0, 100], [100, 100], [100, 0], [0, 0]]
    hairpin = np.array([[0, 0], [200, 2], [400, 0], [400, 20], [10, 20]], float)
    assert lines.simplify(hairpin, 5).tolist() == [[0, 0], [400, 0], [400, 20], [10, 20]]
    assert lines.simplify(np.array([[0, 0], [50, 2], [100, 0]], float), 5).tolist() == [[0, 0], [100, 0]]


def test_two_crossing_roads_make_one_node_and_four_edges():
    cross = [np.array([[0, -100], [0, 100]], float), np.array([[-100, 0], [100, 0]], float)]
    nodes, edges = graph.build(roads.main_network(cross), [True] * 4)
    assert (len(nodes), len(edges)) == (5, 4)
    label, size = graph.components(len(nodes), edges)
    assert size.tolist() == [400.0]


def test_a_road_that_stops_just_short_of_another_is_joined_to_it():
    short = [np.array([[0, -500], [0, 500]], float), np.array([[40, 0], [600, 0]], float)]
    nodes, edges = graph.build(roads.main_network(short), [True] * 4)
    assert (len(nodes), len(edges)) == (4, 3)


def test_a_taxiway_file_gives_the_middle_lines_and_the_widths():
    data = rn5(['taxiway_12_5m', 'runway_40m'], [(0, TAXIWAY), (1, TAXIWAY), (0, TAXIWAY[::-1])])
    found = taxiways.read_file(data, 'x.rn5')
    assert [(line.tolist(), width) for line, width in found] == [(TAXIWAY, 12.5), (TAXIWAY[::-1], 12.5)]
    with pytest.raises(ValueError, match='x.rn5'):
        taxiways.read_file(data[:-100], 'x.rn5')
    with pytest.raises(ValueError, match='not a .rn5'):
        taxiways.read_file(bytes(200), 'x.rn5')


def test_a_slope_and_an_altitude_are_those_of_the_ramp():
    ramp = np.tile(np.arange(20) * 20.0, (20, 1))
    assert np.allclose(slope.slope_deg(ramp)[:, 1:-1], 11.31, atol=0.01)
    ramp[0:5, 0:5] = np.nan
    steps = altitude.coarse(ramp)
    assert steps.tolist() == [[0, 15, 25, 35], [5, 15, 25, 35], [5, 15, 25, 35], [5, 15, 25, 35]]
    assert altitude.differences(steps)[1].tolist() == [5, 5, 5, 5]


# ---------------------------------------------------------------- what is read on the tiles

def test_roads_are_read_and_the_cut_of_a_bridge_is_closed(tmp_path, small):
    sheet = Map()
    sheet.road((1600, 200), (1600, 3000))
    sheet.road((300, 1500), (2900, 1500))
    sheet.patch(BARE, (1580, 2300), (1620, 2300), (1620, 2420), (1580, 2420))       # a bridge deck hides the road
    sheet.road((3000, 200), (3000, 500))                                            # too short an island
    found, zone = extract_roads.extract('Syria', sheet.save(tmp_path / 'tiles'), ZOOM)
    assert len(found) == 4
    assert sum(map(lines.length, found)) == pytest.approx(2800 + 2600, rel=0.01)
    ends = np.array([p for line in found for p in (line[0], line[-1])])
    assert (np.hypot(*(ends - at(1600, 1500)).T) < 10).sum() == 4
    assert zone[:, 0].min() < SOUTH and zone[:, 1].max() > GRID.east


def parts_of(directory):
    """The length of each connected part of the roads read on the tiles, the longest first."""
    found = extract_roads.extract('Syria', directory, ZOOM)[0]
    nodes, edges = graph.build(found, [False] * len(found))
    return sorted(graph.components(len(nodes), edges)[1].tolist(), reverse=True)


def test_a_road_is_followed_under_the_trees(tmp_path, small):
    sheet = Map()
    sheet.road((1600, -800), (1600, 1300))
    sheet.road((1600, 1800), (1600, 3900))
    sheet.road((2600, 200), (2600, 3000))
    sheet.patch(GREEN, (1200, 1300), (2000, 1300), (2000, 1800), (1200, 1800))
    assert parts_of(sheet.save(tmp_path / 'hidden')) == pytest.approx([2800, 2100, 2100], rel=0.02)
    sheet.road((1600, 1300), (1600, 1800), colour=SHADED)
    assert parts_of(sheet.save(tmp_path / 'shaded'))[0] > 4600


def test_a_border_is_not_a_road_but_a_road_may_follow_one(monkeypatch, tmp_path, small):
    sheet = Map()
    border = [(1000, -800), (1000, 2600), (3900, 2600)]
    sheet.road(*border, colour=BORDER)
    sheet.road((-800, 1600), (3900, 1600), colour=ROAD)                                                 # crosses it
    sheet.road((-800, 200), (900, 200), (1000, 300), (1000, 1300), (1100, 1400), (3900, 1400), colour=ROAD)     # follows it for 1 km
    sheet.road((1000, 1900), (1200, 2100), colour=SHADE)                                                # the shade of a slope, against it
    line = np.array([at(x, y) for x, y in ((-800, 200), (900, 200), (1000, 300), (1000, 1300), (1100, 1400), (3900, 1400))], float)
    others = [np.array([at(*a), at(*b)], float) for a, b in (((-800, 1600), (3900, 1600)), ((1000, 1900), (1200, 2100)))]
    read = [line, *others, np.array([at(*p) for p in border], float)]
    np.savez(tmp_path / 'read.npz', points=np.concatenate(read), counts=[len(r) for r in read], zone=[[0, 0]], source='made up')
    write_layer(tmp_path / 'autres_Undef.geojson.gz', 'LineString', [to_degrees([at(*p) for p in border])])
    run(monkeypatch, borders, '--borders', tmp_path / 'autres_Undef.geojson.gz', '--tiles', sheet.save(tmp_path / 'tiles'),
        '--roads', tmp_path / 'read.npz', '--out', tmp_path / 'roads.npz')
    with np.load(tmp_path / 'roads.npz') as f:
        kept = np.split(f['points'], np.cumsum(f['counts'])[:-1])
    assert sum(map(lines.length, kept)) == pytest.approx(lines.length(line) + 4700, rel=0.02)


def test_the_roads_are_the_same_when_the_tiles_are_worked_by_squares(tmp_path, small):
    sheet = Map()
    for k in range(-2, 9):
        sheet.road((400 * k, -900), (400 * k + 150, 4100))
        sheet.road((-900, 400 * k), (4100, 400 * k + 90))
    directory = sheet.save(tmp_path / 'tiles')
    (one, zone), (many, same) = (extract_roads.extract('Syria', directory, ZOOM, side) for side in (4, 1))
    assert len(one) == len(many) > 200
    assert sum(map(lines.length, many)) == pytest.approx(sum(map(lines.length, one)), rel=1e-3)
    assert np.array_equal(zone, same)


def test_a_road_goes_on_over_a_long_bridge_but_not_through_a_wide_gap(tmp_path, small):
    sheet = Map()
    sheet.road((1600, -800), (1600, 1000))
    sheet.road((1600, 1700), (1600, 3900))
    assert parts_of(sheet.save(tmp_path / 'cut')) == pytest.approx([2200, 1800], rel=0.02)
    sheet.road((1600, 1000), (1600, 1700), colour=DECK, width=3)
    assert parts_of(sheet.save(tmp_path / 'bridge')) == pytest.approx([4700], rel=0.02)
    sheet.road((1300, -800), (1300, 3900))
    sheet.road((-800, 1600), (4000, 1600))                                          # another passes under it, and does not meet it
    assert parts_of(sheet.save(tmp_path / 'above')) == pytest.approx([4800 + 4700, 4700], rel=0.02)


def test_the_sign_of_a_hospital_is_not_a_road(tmp_path, small):
    sheet = Map()
    sheet.road((1600, -800), (1600, 3900))
    (centre,) = sheet.pixels([(2300, 1500)])
    cv2.circle(sheet.image, centre.tolist(), 25, CROSS, 2)
    sheet.road((2200, 1500), (2400, 1500), colour=CROSS, width=6)
    assert parts_of(sheet.save(tmp_path / 'tiles')) == pytest.approx([4700], rel=0.02)


def test_over_green_fields_a_border_is_told_by_its_red(tmp_path, small):
    sheet = Map()
    sheet.road((1600, -800), (1600, 3900), colour=GREEN_ROAD)
    sheet.road((-800, 1500), (4000, 1500), colour=GREEN_ROAD)
    sheet.road((-800, 700), (4000, 2700), colour=LIGHT_BORDER)
    directory = sheet.save(tmp_path / 'tiles')
    found, _ = extract_roads.extract('Syria', directory, ZOOM)
    assert sum(map(lines.length, found)) == pytest.approx(4700 + 4800 + 5200, rel=0.02)
    kept = light_borders.without_borders(found, 'Syria', tiles.Tiles(directory, ZOOM))
    assert sum(map(lines.length, kept)) == pytest.approx(4700 + 4800, rel=0.02)
    pieces = [np.array([[0, y], [0, y + 400]], float) for y in (0, 900, 1800, 2700, 9000)]
    assert [piece[0, 1] for piece in light_borders.short_ones(pieces)] == [9000]


def test_railways_water_and_bridges_are_read(monkeypatch, tmp_path, small):
    monkeypatch.setitem(extract_cover.FLAT, 'Syria', {ground.TOWN: ORANGE, ground.WATER: BLUE})
    sheet = Map()
    sheet.road((-900, 1000), (4100, 1000), colour=BLUE, width=9)                    # a river that flows north, 70 m wide
    sheet.road((-900, 700), (4100, 700))                                            # a road along its bank
    sheet.road((1600, -900), (1600, 4100))
    for x in (600, 625):
        sheet.road((x, -900), (x, 4100), colour=BLACK)                              # a double track
    sheet.road((2600, 2000), (2600, 2300), colour=BLACK, width=6)                   # a name
    for y in (2460, 2740):
        sheet.patch(BLUE, (3000, y), (3150, y), (3150, y + 150), (3000, y + 150))
    sheet.road((-900, 2675), (4100, 2675))                                          # a road between two ponds
    directory = sheet.save(tmp_path / 'tiles')
    options = ['--tiles', directory, '--source', 'made up']
    run(monkeypatch, extract_roads, *options, '--out', tmp_path / 'roads.npz')
    run(monkeypatch, extract_railways, *options, '--out', tmp_path / 'rails.npz')
    run(monkeypatch, extract_bridges, *options, '--theatre', 'Syria', '--roads', tmp_path / 'roads.npz', '--rails', tmp_path / 'rails.npz',
        '--out', tmp_path / 'bridges.npz')
    run(monkeypatch, bridges, '--found', tmp_path / 'bridges.npz', '--out', tmp_path)
    found = json.loads((tmp_path / 'bridges.raw').read_text())
    assert [b['kind'] for b in found] == ['road', 'rail']
    for b, x in zip(found, (1600, 612)):
        assert np.hypot(b['x'] - SOUTH - x, b['y'] - WEST - 1000) < 15
        assert abs(b['headingDeg'] - 90) < 2 and 60 <= b['lengthM'] <= 110
    run(monkeypatch, railways, '--tiles', tmp_path / 'rails.npz', '--out', tmp_path)
    track, = json.loads((tmp_path / 'railways.raw').read_text())
    assert abs(np.array(track)[:, 0] - SOUTH - 612).max() < 10
    cover, grid = extract_cover.extract('Syria', directory, ZOOM)
    assert cover[(grid.north - SOUTH - 2500) // 25, (WEST + 1000 - grid.west) // 25] == ground.WATER


def game_roads(path, complete=True):
    """What the extraction from the road file of the game gives: a cross of two kinds of road, one unit being half a metre."""
    whole = {'arete_voie': np.array([0, 0, 1], 'u1'), 'arete_points': np.array([2, 3, 2], '<u4')}
    ends = [[at(1600, 100), at(1600, 1600)], [at(1600, 1600), at(1600, 2000), at(1600, 3100)], [at(1600, 1600), at(3000, 1600)]]
    steps = np.concatenate([np.diff(np.array([[0, 0], *line]) * 2, axis=0) for line in ends])
    whole |= {'point_x': steps[:, 0].astype('<i4'), 'point_z': steps[:, 1].astype('<i4')}
    meta = {'format': 'mg-reseau-v1', 'fichier': 'Square.rn4', 'sha256': 'ab' * 32, 'pas_m': 0.5, 'types_de_voie': ['highway', 'track'],
            'complet': complete, 'colonnes': {name: [column.dtype.str, len(column)] for name, column in whole.items()}}
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('meta.json', json.dumps(meta))
        for name, column in whole.items():
            z.writestr(name + '.bin', column.tobytes())
    return path


def test_the_road_file_of_the_game_gives_every_road_everywhere(monkeypatch, tmp_path, small):
    run(monkeypatch, roads, '--game', game_roads(tmp_path / 'reseau.zip'), '--main', 'highway', '--out', tmp_path)
    meta = json.loads((tmp_path / 'roads.json').read_text())['meta']
    assert (meta['nodes'], meta['edges'], meta['innerPoints']) == (4, 3, 0)
    assert meta['fineZones'] == [[[SOUTH, WEST], [GRID.north, WEST], [GRID.north, GRID.east], [SOUTH, GRID.east]]]
    with pytest.raises(SystemExit, match='highway, track'):
        run(monkeypatch, roads, '--game', tmp_path / 'reseau.zip', '--main', 'street', '--out', tmp_path)
    with pytest.raises(ValueError, match='stopped before the end'):
        run(monkeypatch, roads, '--game', game_roads(tmp_path / 'cut.zip', complete=False), '--out', tmp_path)


def test_a_building_is_read_with_its_size_and_heading(tmp_path, small):
    sheet = Map()
    along, across = np.array([np.cos(np.radians(30)), np.sin(np.radians(30))]) * 60, np.array([-0.5, np.sqrt(0.75)]) * 20
    middle = np.array([1000, 2000])
    sheet.patch(GREY, *(middle + s * along + t * across for s, t in ((1, 1), (1, -1), (-1, -1), (-1, 1))))
    sheet.patch(GREY, (2000, 2000), (2000, 2008), (2008, 2008), (2008, 2000))       # a hut
    (x, y, length, width, heading), = extract_buildings.extract('Syria', sheet.save(tmp_path / 'tiles'), ZOOM)
    assert np.hypot(x - SOUTH - 1000, y - WEST - 2000) < 8
    assert length == pytest.approx(120, abs=16) and width == pytest.approx(40, abs=16), 'two pixels'
    assert heading == pytest.approx(30, abs=4)


def test_woods_and_villages_are_read_and_bare_ground_is_not(tmp_path, small):
    sheet = Map()
    sheet.patch(GREEN, (0, 0), (1600, 0), (1600, 1600), (0, 1600))
    sheet.patch(ORANGE, (1600, 1600), (3200, 1600), (3200, 3200), (1600, 3200))
    cover, grid = extract_cover.extract('Syria', sheet.save(tmp_path / 'tiles'), ZOOM)
    top, left = (grid.north - GRID.north) // 25, (WEST - grid.west) // 25
    square = cover[top:top + 128, left:left + 128]
    assert square[8:56, 8:56].min() == square[8:56, 8:56].max() == 0
    assert square[8:56, 72:120].min() == square[8:56, 72:120].max() == ground.TOWN
    assert square[72:120, 8:56].min() == square[72:120, 8:56].max() == ground.FOREST


def test_beyond_the_edge_of_the_map_there_is_neither_railway_nor_ground():
    tile = np.dstack([np.full((256, 256, 3), BARE, np.uint8), np.full((256, 256), 255, np.uint8)])
    tile[:, 200:] = 0
    cover = extract_cover.covered(tile, extract_cover.FLAT['Syria'])
    assert (cover[:, 200:] == ground.UNSEEN).all() and (cover[:, :199] == ground.FREE).all()
    assert not tiles.drawn(tile)[:, 200:].any() and tiles.drawn(tile[:, :, :3]).all()


def test_nothing_is_placed_where_there_is_no_tile(monkeypatch, inputs, tmp_path):
    directory = tmp_path / 'tiles'
    Map().save(directory)
    west = min(int(f.name.split('_')[1]) for f in directory.iterdir())
    for f in directory.glob(f'{ZOOM}_{west + 1}_*.png'):
        f.unlink()
    run(monkeypatch, extract_cover, '--tiles', directory, '--source', 'made up', '--out', tmp_path / 'seen.npz')
    np.save(tmp_path / 'flat.npy', np.zeros((32, 32), np.float32))
    options = ['--elevation', tmp_path / 'flat.npy', '--source', 'made up', '--out', tmp_path]
    run(monkeypatch, slope, *options)
    assert (tmp_path / 'slope.raw').read_bytes() == bytes(4), 'flat everywhere'
    run(monkeypatch, slope, *options, '--cover', tmp_path / 'seen.npz')
    assert (tmp_path / 'slope.raw').read_bytes() != bytes(4)
    cells = slope.unseen(tmp_path / 'seen.npz', GRID)
    _, line = projection.to_pixels('Syria', GRID.north, WEST, ZOOM)
    edge = projection.from_pixels('Syria', (west + 2) * tiles.TILE, line, ZOOM)
    columns = int((edge[1] - WEST) // 100)
    assert cells[:, :columns - 1].all() and not cells[:, columns + 2:].any()


def test_the_roads_of_the_tiles_can_be_those_of_the_whole_map(monkeypatch, inputs):
    line = np.array([at(1600, 100), at(1604, 1000), at(1600, 3100), at(200, 100), at(200, 3000)], float)
    corners = np.array([at(0, 0), at(0, 3200), at(3200, 3200), at(3200, 0)], float)
    np.savez(inputs / 'all.npz', points=line, counts=[3, 2], zone=corners, source='made up')
    options = ['--layers', inputs / 'layers', '--fine', inputs / 'all.npz', '--everywhere', '--out', inputs]
    for tolerance, inner in ((2, 1), (10, 0)):
        run(monkeypatch, roads, *options, '--tolerance', tolerance)
        meta = json.loads((inputs / 'roads.json').read_text())['meta']
        assert (meta['edges'], meta['innerPoints']) == (2, inner)


# ---------------------------------------------------------------- the flat map of DCS Olympus, that of the Caucasus

MEADOW, WOODS, VILLAGE, SEA = (109, 157, 106), (93, 137, 91), (0, 131, 198), (197, 186, 126)      # blue, green, red
BROWN, TRACK, HOUSE, WIRE, CONTOUR = (0, 77, 168), (8, 12, 9), (37, 37, 37), (87, 120, 86), (86, 131, 98)


@pytest.fixture
def flat(small):
    """The square is drawn as DCS Olympus does."""
    theatres.DRAWN_FLAT.add('Syria')
    yield
    theatres.DRAWN_FLAT.discard('Syria')


class FlatMap(Map):
    def __init__(self):
        super().__init__()
        self.image[:] = MEADOW

    def line(self, colour, width, *points):
        self.road(*points, colour=colour, width=width)


def flat_sheet():
    """A village and a wood by a river, a main road that a bridge takes over it, a small road, a railway, a power line."""
    sheet = FlatMap()
    sheet.patch(VILLAGE, (200, 1800), (1200, 1800), (1200, 2900), (200, 2900))
    sheet.patch(WOODS, (2200, 1800), (3000, 1800), (3000, 2900), (2200, 2900))
    for y in (2000, 2200, 2400):
        sheet.line(CONTOUR, 1, (2200, y), (3000, y + 40))
    sheet.line(SEA, 9, (-900, 1000), (4100, 1000))
    sheet.line(SEA, 2, (2700, -900), (2700, 900))                                   # a stream, 16 m wide
    sheet.line(BROWN, 4, (1600, -900), (1600, 4100))                                # the main road
    sheet.line(HOUSE, 4, (1600, 950), (1600, 1050))                                 # its bridge
    sheet.line(BROWN, 1, (1600, 2350), (600, 2350), (600, 4100))                    # a small one, through the village
    sheet.line(TRACK, 1, (1900, -900), (1900, 4100))
    sheet.line(WIRE, 1, (-900, 3100), (4100, 1300))
    for x in range(300, 1100, 100):
        sheet.patch(HOUSE, (x, 2000), (x + 40, 2000), (x + 40, 2070), (x, 2070))
    sheet.patch(HOUSE, (2450, 510), (2456, 510), (2456, 516), (2450, 516))          # a house alone in the fields
    return sheet


def test_on_a_flat_map_each_colour_is_told(tmp_path, flat):
    directory = flat_sheet().save(tmp_path / 'tiles')
    cover, grid = extract_cover.extract('Syria', directory, ZOOM)

    def at_place(x, y):
        return cover[int(grid.north - SOUTH - x) // 25, int(WEST + y - grid.west) // 25]
    assert at_place(1000, 2600) == at_place(600, 2700) == ground.TOWN
    assert at_place(2600, 2600) == at_place(2600, 2210) == ground.FOREST, 'a contour does not cut a wood'
    assert at_place(1000, 1000) == at_place(3000, 1000) == ground.WATER
    assert at_place(2300, 300) == at_place(3150, 2600) == ground.FREE, 'nor is the power line anything'
    assert (cover[int(grid.north - SOUTH - 2700) // 25 - 1:][:3, int(WEST - grid.west) // 25:][:, :30] == ground.WATER).any(0).all(), 'a stream'
    assert (cover[int(grid.north - SOUTH - 2475) // 25:][:3, int(WEST + 500 - grid.west) // 25:][:, :2] == ground.TOWN).any(), 'a house'
    found = extract_buildings.extract('Syria', directory, ZOOM)
    assert len(found) == 8 and np.ptp(found[:, 1]) < 12, 'neither the bridge nor the railway is a building'


def test_on_a_flat_map_the_roads_the_railways_and_the_bridges_are_read(monkeypatch, tmp_path, flat):
    directory = flat_sheet().save(tmp_path / 'tiles')
    options = ['--theatre', 'Syria', '--tiles', directory, '--source', 'made up']
    for tool, name in ((extract_roads, 'roads'), (extract_railways, 'rails')):
        run(monkeypatch, tool, *options, '--out', tmp_path / f'{name}.npz')
    with np.load(tmp_path / 'roads.npz') as f:
        lines, main = np.split(f['points'], np.cumsum(f['counts'])[:-1]), f['main']
    nodes, edges = graph.build(lines, main.tolist())
    assert len(graph.components(len(nodes), edges)[1]) == 1, 'the bridge joins the two sides of the river'
    wide = np.concatenate([line for line, is_main in zip(lines, main) if is_main])
    assert main.sum() == 2 and abs(wide[:, 0] - SOUTH - 1600).max() < 15, 'the main road is the wide one, as long as it goes'
    with np.load(tmp_path / 'rails.npz') as f:
        assert abs(f['points'][:, 0] - SOUTH - 1900).max() < 12
    run(monkeypatch, extract_bridges, *options, '--roads', tmp_path / 'roads.npz', '--rails', tmp_path / 'rails.npz',
        '--out', tmp_path / 'bridges.npz')
    found = np.load(tmp_path / 'bridges.npz')['bridges']
    assert sorted(found[:, 4]) == [0, 1], 'one for the road, one for the railway'
    for x, y, heading, _, kind in found:
        assert np.hypot(x - SOUTH - (1900 if kind else 1600), y - WEST - 1000) < 15 and abs(heading - 90) < 3


def test_the_missing_tiles_come_from_the_zoom_below(tmp_path):
    for name in ('fine', 'below'):
        (tmp_path / name).mkdir()
    image = np.zeros((tiles.TILE, tiles.TILE, 4), np.uint8)
    image[:128, 128:] = (*WOODS, 255)
    cv2.imwrite(str(tmp_path / 'below' / '13_4_7.png'), image)
    here = np.full((tiles.TILE, tiles.TILE, 4), 255, np.uint8)
    cv2.imwrite(str(tmp_path / 'fine' / '14_8_14.png'), here)
    assert fill_tiles.fill(tmp_path / 'fine', tmp_path / 'below', 14) == 3
    names = {f.name: cv2.imread(str(f), cv2.IMREAD_UNCHANGED) for f in (tmp_path / 'fine').iterdir()}
    assert sorted(names) == ['14_8_14.png', '14_8_15.png', '14_9_14.png', '14_9_15.png']
    assert (names['14_8_14.png'] == here).all() and (names['14_9_14.png'] == (*WOODS, 255)).all() and not names['14_9_15.png'].any()


def test_a_coarser_cover_only_says_what_the_finer_one_has_not_seen(tmp_path, small):
    fine = np.full((64, 64), ground.UNSEEN, np.uint8)
    fine[:, :32] = ground.FREE
    np.savez(tmp_path / 'fine.npz', cover=fine, north=GRID.north, west=GRID.west, source='made up')
    cover = np.full((GRID.rows * 4, GRID.columns * 4), ground.FOREST, np.uint8)
    extract_cover.hide(cover, GRID, tmp_path / 'fine.npz')
    assert (cover[:64, :32] == ground.UNSEEN).all()
    assert (cover[:64, 32:] == ground.FOREST).all() and (cover[64:] == ground.FOREST).all()


def test_a_cell_is_free_when_as_much_of_it_is_bare_as_one_asks():
    fine = np.zeros((4, 4), np.uint8)
    fine[0, 0] = ground.FOREST
    assert ground.classify(fine) == ground.FREE and ground.classify(fine, 1) == ground.FOREST


# ---------------------------------------------------------------- all together



def run(monkeypatch, tool, *args):
    monkeypatch.setattr(sys, 'argv', [tool.__name__, *map(str, args)])
    tool.main()


def make(monkeypatch, inputs, out):
    """All the sections and the file, from the inputs."""
    layers = ['--layers', inputs / 'layers', '--out', out]
    field = ['--airfields', inputs / 'airfields.json']
    relief = ['--elevation', inputs / 'elevation.npy', '--source', 'made up', '--out', out]
    np.savez(inputs / 'buildings.npz', buildings=np.array([[SOUTH + 1050, WEST + 2050, 40, 20, 0]]), source='made up')
    cover = np.zeros((40, 40), np.uint8)
    cover[8:24, 8:24] = ground.TOWN                                 # 400 m square, its north-west corner 1,000 m in from both sides
    np.savez(inputs / 'cover.npz', cover=cover, north=GRID.north - 800, west=WEST + 800, source='made up')
    square = np.array([at(0, 0), at(0, 3200), at(1500, 3200), at(1500, 0)], float)
    fine = np.array([at(100, 1200), at(1490, 1200), at(800, 200), at(800, 1200)], float)
    np.savez(inputs / 'fine.npz', points=np.array([fine[0], fine[3], fine[3], fine[1], fine[2], fine[3]]), counts=[2, 2, 2], zone=square,
             source='made up')
    run(monkeypatch, ground, *layers, *field, '--taxiways', inputs / 'taxiways', '--buildings', inputs / 'buildings.npz',
        '--cover', inputs / 'cover.npz')
    run(monkeypatch, slope, *relief)
    run(monkeypatch, altitude, *relief)
    run(monkeypatch, roads, *layers, '--fine', inputs / 'fine.npz')
    run(monkeypatch, railways, *layers)
    run(monkeypatch, bridges, *layers, '--surveyed', inputs / 'bridges.json')
    run(monkeypatch, buildings, '--buildings', inputs / 'buildings.npz', '--out', out)
    run(monkeypatch, airfields, *field, '--shelters', inputs / 'shelters.json', '--out', out)
    run(monkeypatch, towns, *layers)
    file = out / 'square.mgt'
    run(monkeypatch, assemble, '--sections', out, '--edition', 'made-up', '--file', file)
    return file


READ = '''
import { readFileSync } from 'node:fs';
import { openTerrain } from './src/terrain/terrain.js';
const t = await openTerrain(new Uint8Array(readFileSync(process.argv[1])));
const { minX, minY } = t.bounds;
const at = (x, y) => ({ x: minX + x, y: minY + y });
const letters = { free: '.', water: '~', forest: 'f', town: 't', airfield: 'a' };
const row = (r) => Array.from({ length: 32 }, (_, c) => letters[t.ground(at(3150 - 100 * r, 50 + 100 * c))]).join('');
const rows = Array.from({ length: 32 }, (_, r) => row(r));
console.log(JSON.stringify({
  rows, slope: t.slopeDeg(at(1000, 1000)), altitude: t.altitudeM(at(1000, 1650)),
  unknown: [t.slopeDeg(at(3150, 50)), t.altitudeM(at(3150, 50))],
  path: t.roads.path(at(800, 250), at(3000, 1250)), coverage: [t.roads.coverage(at(100, 100)), t.roads.coverage(at(3000, 100))],
  bridges: t.bridges, railways: t.railways, buildings: t.buildings.near(at(1050, 2050), 10), airfields: t.airfields, towns: t.towns,
}));
'''


def test_the_whole_chain_gives_a_file_that_says_what_was_put_in(monkeypatch, inputs):
    file = make(monkeypatch, inputs, inputs / 'one')
    assert make(monkeypatch, inputs, inputs / 'two').read_bytes() == file.read_bytes()

    said = subprocess.run(['node', '--input-type=module', '-e', READ, str(file)], cwd=ROOT, capture_output=True, text=True, check=True)
    t = json.loads(said.stdout)
    cells = {(x, y): t['rows'][31 - x][y] for x in range(32) for y in range(32)}     # in hundreds of metres from the south-west corner

    def alike(x0, y0, x1, y1):
        return {cells[x, y] for x in range(x0, x1) for y in range(y0, y1)}

    assert alike(0, 0, 4, 4) == {'~'}
    assert alike(0, 24, 8, 32) == {'t'}
    assert alike(27, 3, 29, 5) == {'.'}, 'the clearing'
    assert alike(24, 0, 27, 8) == alike(29, 0, 32, 8) == {'f'}
    assert alike(18, 10, 22, 14) == {'t'}, 'the village read on the tiles'
    assert cells[10, 20] == 't' and cells[10, 21] == cells[11, 20] == '.', 'the building'
    assert alike(20, 20, 21, 30) == {'a'}, 'the taxiway'
    assert alike(23, 21, 25, 27) == {'a'}, 'the runway'
    assert alike(5, 5, 15, 20) == {'.'}

    assert (t['slope'], t['unknown']) == (15, [90, None])
    assert t['altitude'] == pytest.approx(320, abs=10)
    assert t['coverage'] == ['fine', 'main']
    assert t['path']['lengthM'] == pytest.approx(950 + 2200, abs=5)
    assert [(b['kind'], b['lengthM'], b['measured'], round(b['x'] - SOUTH), round(b['y'] - WEST)) for b in t['bridges']] == [
        ('road', 46, False, 1600, 1050), ('rail', 96, False, 600, 1050)]
    assert [(p['x'] - SOUTH, p['y'] - WEST) for p in t['railways'][0]] == [(600, 100), (600, 3100)]
    assert t['buildings'][0] == {'x': SOUTH + 1050, 'y': WEST + 2050, 'lengthM': 40, 'widthM': 20, 'headingDeg': 0, 'distanceM': 0}
    field, = t['airfields']
    assert field['runways'] == [{'name': '09-27', 'ends': ['09', '27'], 'x': SOUTH + 2400, 'y': WEST + 2400, 'headingDeg': 90,
                                 'lengthM': 500, 'widthM': 40}]
    assert (field['stands'][0]['id'], field['stands'][0]['helicopter'], field['stands'][0]['sheltered']) == (3, True, True)
    assert t['towns'] == [{'name': 'Village', 'x': SOUTH + 500, 'y': WEST + 2700}]
