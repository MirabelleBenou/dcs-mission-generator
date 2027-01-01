"""What the relecture of Nevada and of Normandy found: railways of one pixel, bridges drawn by their two ends, stands drawn on a slope."""
import json

import pytest

from test_terrain_contours import desert, hill, world_lines  # noqa: F401
from test_terrain_sand import sand  # noqa: F401
from test_terrain_tools import GRID, SOUTH, WEST, ZOOM, Map, run, small  # noqa: F401

cv2 = pytest.importorskip('cv2')
np = pytest.importorskip('numpy')

import drawn_relief  # noqa: E402
import extract_bridges  # noqa: E402
import extract_contours  # noqa: E402
import extract_cover  # noqa: E402
import extract_railways  # noqa: E402
import extract_roads  # noqa: E402
import flat_map  # noqa: E402
import tiles  # noqa: E402

# blue, green, red
DESERT_GROUND, TRACK, GRID_LINE = (76, 138, 178), (45, 59, 65), (70, 118, 149)
MEADOW_GROUND, RIVER, ROAD, PALE = (107, 156, 104), (197, 186, 126), (20, 84, 158), (173, 195, 197)
HIGH_GROUND, THIN_DECK = (99, 162, 200), (70, 100, 115)      # one pixel of the deck of a small road
TOWN, QUAY = (0, 131, 198), (142, 170, 147)


def blend(under, over, share):
    return tuple(int(round(a + (b - a) * share)) for a, b in zip(under, over))


def test_a_railway_of_less_than_a_pixel_is_one_and_the_line_of_a_grid_is_not():
    image = np.full((90, 90, 4), (*DESERT_GROUND, 255), np.uint8)
    for i in range(5, 85):
        for column, share in ((20 + i // 3, 0.64), (60, 1)) if i % 3 else ((20 + i // 3, 0.46), (19 + i // 3, 0.42), (60, 1)):
            image[i, column, :3] = blend(DESERT_GROUND, TRACK, share) if column != 60 else GRID_LINE
    track = flat_map.DESERT.track(image)
    assert all(track[i, 20 + i // 3] for i in range(5, 85)) and not track[:, 55:].any()
    assert cv2.connectedComponents(track.astype(np.uint8))[0] == 2, 'in one piece, though it leans'


def test_a_short_railway_is_kept_where_it_is_asked(monkeypatch, tmp_path, desert):
    sheet = Map()
    sheet.image[:] = DESERT_GROUND
    sheet.road((300, 500), (2400, 1100), colour=TRACK, width=2)
    sheet.road((3000, -900), (3000, 4100), colour=TRACK, width=2)
    options = ['--theatre', 'Syria', '--tiles', sheet.save(tmp_path / 'tiles'), '--source', 'made up', '--out', tmp_path / 'rails.npz']
    for more, count in (([], 1), (['--island', '800'], 2)):
        run(monkeypatch, extract_railways, *options, *more)
        with np.load(tmp_path / 'rails.npz') as f:
            assert len(f['counts']) == count


def test_a_railway_that_is_seen_by_pieces_is_one_and_the_houses_of_a_suburb_are_none(monkeypatch, tmp_path, desert):
    sheet = Map()
    sheet.image[:] = DESERT_GROUND
    for x in range(0, 3200, 70):
        sheet.road((x, 800), (x + 45, 800), colour=blend(DESERT_GROUND, TRACK, 0.6), width=1)
        for y in range(1600, 2400, 50):
            sheet.road((x, y), (x + 5, y), colour=TRACK, width=2)
    options = ['--theatre', 'Syria', '--tiles', sheet.save(tmp_path / 'tiles'), '--source', 'made up', '--island', '800']
    run(monkeypatch, extract_railways, *options, '--out', tmp_path / 'rails.npz')
    with np.load(tmp_path / 'rails.npz') as f:
        assert len(f['counts']) == 1 and abs(f['points'][:, 1] - WEST - 800).max() < 15 and np.ptp(f['points'][:, 0]) > 2900


def test_a_shade_as_dark_as_half_a_railway_is_no_building():
    image = np.full((60, 60, 4), (*DESERT_GROUND, 255), np.uint8)
    image[20:24, 20:30, :3] = blend(DESERT_GROUND, TRACK, 0.5)
    assert flat_map.DESERT.track(image)[21, 25] and not flat_map.DESERT.dark(image).any()


@pytest.fixture
def meadow(sand, monkeypatch):
    monkeypatch.setattr(flat_map, 'drawing_of', lambda theatre: flat_map.MEADOW)


def test_two_roads_that_stop_at_a_river_are_one_when_the_ends_of_a_bridge_are_drawn(monkeypatch, tmp_path, meadow):
    sheet = Map()
    sheet.image[:] = MEADOW_GROUND
    sheet.road((-900, 1500), (4100, 1500), colour=RIVER, width=5)
    for x in (600, 1400, 2200):
        sheet.road((x, -900), (x, 1425), colour=ROAD, width=3)
        sheet.road((x, 1575), (x, 4000), colour=ROAD, width=3)
    for y in (1445, 1555):                          # of the first one alone, the two ends of a bridge
        sheet.road((600, y), (600, y), colour=PALE, width=1)
    sheet.road((1400, 1445), (1400, 1445), colour=PALE, width=1)         # of the second, one end
    for bank, edge in ((1425, 1462), (1575, 1538)):                      # of the third, the quays of a town
        sheet.road((2000, bank), (2400, bank), colour=TOWN, width=11)
        sheet.road((2000, edge), (2400, edge), colour=QUAY, width=1)
        sheet.road((2200, bank), (2200, 2 * bank - 1500), colour=ROAD, width=3)
    options = ['--theatre', 'Syria', '--tiles', sheet.save(tmp_path / 'tiles'), '--source', 'made up']
    run(monkeypatch, extract_roads, *options, '--out', tmp_path / 'roads.npz')
    with np.load(tmp_path / 'roads.npz') as f:
        lines, spans = np.split(f['points'], np.cumsum(f['counts'])[:-1]), f['spans']
    across = [round(line[:, 0].mean() - SOUTH, -2) for line in lines if line[:, 1].min() < WEST + 1400 and line[:, 1].max() > WEST + 1600]
    assert across == [600] and len(lines) == 5
    assert spans.shape == (1, 2, 2) and abs(spans.mean((0, 1)) - [SOUTH + 600, WEST + 1500]).max() < 15
    empty = tmp_path / 'rails.npz'
    np.savez(empty, points=lines[0], counts=[len(lines[0])])
    run(monkeypatch, extract_bridges, *options, '--roads', tmp_path / 'roads.npz', '--rails', empty, '--out', tmp_path / 'bridges.npz')
    [(x, y, heading, length, kind)] = np.load(tmp_path / 'bridges.npz')['bridges']
    assert np.hypot(x - SOUTH - 600, y - WEST - 1500) < 15 and abs(heading - 90) < 5 and 120 <= length <= 200 and kind == 0


def test_a_deck_in_black_joins_two_roads_and_a_mark_further_on_their_way_does(monkeypatch, tmp_path, meadow):
    sheet = Map()
    sheet.image[:] = MEADOW_GROUND
    sheet.road((-900, 1500), (4100, 1500), colour=RIVER, width=5)
    for x, stop in ((600, 1425), (1400, 1395), (2200, 1395)):
        sheet.road((x, -900), (x, stop), colour=ROAD, width=3)
        sheet.road((x, 1575), (x, 4000), colour=ROAD, width=3)
    sheet.road((600, 1455), (600, 1545), colour=(30, 30, 30), width=2)
    for y in (1470, 1550):                          # that of the near bank is ten pixels from the end of its road
        sheet.road((1400, y), (1400, y), colour=PALE, width=1)
    options = ['--theatre', 'Syria', '--tiles', sheet.save(tmp_path / 'tiles'), '--source', 'made up', '--out', tmp_path / 'roads.npz']
    run(monkeypatch, extract_roads, *options)
    with np.load(tmp_path / 'roads.npz') as f:
        lines, spans = np.split(f['points'], np.cumsum(f['counts'])[:-1]), f['spans']
    across = sorted(round(line[:, 0].mean() - SOUTH, -2) for line in lines if np.ptp(line[:, 1]) > 3000)
    assert across == [600, 1400] and len(lines) == 4
    assert [round(x - SOUTH, -2) for x in spans[:, :, 0].mean(1)] == [1400], 'the deck is read as the others are'


def test_the_ground_of_the_stands_is_level_whatever_is_drawn_there(tmp_path, monkeypatch, desert):
    sheet = hill()
    stands = [{'x': SOUTH + 2350, 'z': WEST + 1600}, {'x': SOUTH + 3190, 'z': WEST + 10}]           # one on the slope, one at the edge
    (tmp_path / 'airfields.json').write_text(json.dumps({'airdromes': [{'stands': stands}]}))
    np.savez(tmp_path / 'contours.npz', **extract_contours.extract('Syria', [tiles.Tiles(sheet.save(tmp_path / 'tiles'), ZOOM)]))
    run(monkeypatch, extract_cover, '--theatre', 'Syria', '--tiles', tmp_path / 'tiles', '--source', 'made up',
        '--out', tmp_path / 'cover.npz')
    monkeypatch.setitem(drawn_relief.GRIDS, 'Syria', GRID)
    monkeypatch.setattr(drawn_relief, 'real_lines', lambda path, theatre: world_lines())
    options = ['--theatre', 'Syria', '--contours', tmp_path / 'contours.npz', '--cover', tmp_path / 'cover.npz', '--basemap', 'none',
               '--out', tmp_path / 'elevation.npy', '--steepness', tmp_path / 'steepness.npy']
    row, column = int((GRID.north - stands[0]['x']) // 100), 16
    for more, least, most in (([], 8, 15), (['--airfields', tmp_path / 'airfields.json'], 0, 0)):
        run(monkeypatch, drawn_relief, *options, *more)
        steep = np.load(tmp_path / 'steepness.npy')
        assert least <= steep[row, column] <= most and steep[row, column + 3] > 7


def test_the_deck_of_a_road_is_no_railway_of_the_desert():
    image = np.full((90, 90, 4), (*HIGH_GROUND, 255), np.uint8)
    image[41] = (*THIN_DECK, 255)
    assert flat_map.DESERT.deck(image)[41, 20:70].all()
