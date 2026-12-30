"""The tools of the terrain on the flat map of DCS Olympus, that of the Caucasus: a sheet drawn here with its colours."""
import pytest

from test_terrain_tools import GRID, SOUTH, WEST, ZOOM, Map, run, small  # noqa: F401

cv2 = pytest.importorskip('cv2')
np = pytest.importorskip('numpy')

import extract_bridges  # noqa: E402
import extract_buildings  # noqa: E402
import extract_cover  # noqa: E402
import extract_railways  # noqa: E402
import extract_roads  # noqa: E402
import fill_tiles  # noqa: E402
import graph  # noqa: E402
import ground  # noqa: E402
import theatres  # noqa: E402
import tiles  # noqa: E402

MEADOW, WOODS, VILLAGE, SEA = (109, 157, 106), (93, 137, 91), (0, 131, 198), (197, 186, 126)      # blue, green, red
BROWN, TRACK, HOUSE, WIRE, CONTOUR, BORDER = (0, 77, 168), (8, 12, 9), (37, 37, 37), (87, 120, 86), (86, 131, 98), (40, 72, 142)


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
    """A village and a wood by a river, a main road that a bridge takes over it, a small road, a railway,
    a power line, a border and the sea."""
    sheet = FlatMap()
    sheet.patch(VILLAGE, (200, 1800), (1200, 1800), (1200, 2900), (200, 2900))
    sheet.patch(WOODS, (2200, 1800), (3000, 1800), (3000, 2900), (2200, 2900))
    for y in (2000, 2200, 2400):
        sheet.line(CONTOUR, 1, (2200, y), (3000, y + 40))
    sheet.line(SEA, 9, (-900, 1000), (4100, 1000))
    sheet.line(SEA, 2, (2700, -900), (2700, 900))                                   # a stream, 16 m wide
    sheet.line(BROWN, 5, (-900, 4000), (4100, 4000))                                # the coast
    for x in (1600, 1608):                                                          # two pixels, where OpenCV would draw three
        sheet.line(BROWN, 1, (x, -900), (x, 3900))                                  # the main road
        sheet.line(HOUSE, 1, (x, 950), (x, 1050))                                   # its bridge
    sheet.line(BROWN, 1, (1600, 2350), (600, 2350), (600, 3900))                    # a small one, through the village
    sheet.line(TRACK, 1, (1900, -900), (1900, 4100))
    sheet.line(WIRE, 1, (-900, 3100), (4100, 1300))
    sheet.line(BORDER, 2, (-900, 3300), (4100, 3300))                               # as zoom 13 draws one between two countries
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
    stream = cover[int(grid.north - SOUTH - 2700) // 25 - 1:, int(WEST - grid.west) // 25:][:3, :30]
    assert (stream == ground.WATER).any(0).all(), 'a stream is cut nowhere'
    assert (cover[int(grid.north - SOUTH - 2475) // 25:][:3, int(WEST + 500 - grid.west) // 25:][:, :2] == ground.TOWN).any(), 'a house'
    edge = [cover[int(grid.north - SOUTH - 2600) // 25, int(WEST + y - grid.west) // 25] for y in range(1650, 1800, 25)]
    assert edge[-1] == ground.FOREST and edge[0] == ground.FREE, 'the wood reaches the cells that its edge only touches, and no further'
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
    assert np.concatenate(lines)[:, 1].max() < WEST + 3930, 'the coast is no road'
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
