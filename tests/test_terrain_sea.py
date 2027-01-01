"""The sea of a terrain file, on a few made-up tiles and cells."""
import json
import os
import sys

import cv2
import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'tools', 'terrain'))

import extract_cover  # noqa: E402
from assemble import SECTIONS, guard, sea_faults  # noqa: E402
from ground import AIRFIELD, FREE, TOWN, UNSEEN, WATER, sea_cells, unseen_cells, without_words  # noqa: E402
from packing import pack_grid, unpack_grid  # noqa: E402
from theatres import Grid  # noqa: E402


def test_no_square_of_tiles_is_lost(tmp_path, monkeypatch):
    """The squares that the tiles are worked by have a margin, which sticks out of the whole on its north and west sides."""
    sea = np.full((256, 256, 4), (197, 186, 126, 255), np.uint8)
    for column in range(1254, 1258):
        for row in range(754, 758):
            cv2.imwrite(str(tmp_path / f'11_{column}_{row}.png'), sea)
    monkeypatch.setattr(extract_cover, 'SIDE', 2)
    cover, grid = extract_cover.extract('Caucasus', str(tmp_path), 11)
    monkeypatch.setattr(extract_cover, 'SIDE', 40)
    whole, _ = extract_cover.extract('Caucasus', str(tmp_path), 11)
    assert np.count_nonzero(whole == WATER) > 0
    # the same, in one square without margin or in four with one
    assert np.count_nonzero(cover != whole) < 0.001 * cover.size


def test_a_cell_of_the_sea_is_not_free_and_has_no_slope(tmp_path):
    grid = Grid(north=1600, west=0, rows=16, columns=16)
    fine = np.zeros((64, 64), np.uint8)
    fine[:, :32] = WATER
    fine[0, 0] = 0
    sea = sea_cells((fine, 1600, 0), grid)
    assert sea.sum() == 16 * 8 - 1 and not sea[0, 0]
    ground = np.where(sea, WATER, FREE).astype(np.uint8)
    slope = np.where(sea, 0, 5).astype(np.uint8)
    assert sea_faults(ground, slope, sea) == (0, 0)
    ground[3, 3], slope[4, 4] = FREE, 5
    ground[5, 5] = TOWN
    assert sea_faults(ground, slope, sea) == (1, 1)

    np.savez(tmp_path / 'sea.npz', cover=fine, north=1600, west=0, source='made up')
    for name, cells in (('ground', ground), ('slope', slope)):
        data, meta = pack_grid(cells, grid)
        assert np.array_equal(unpack_grid(data, meta), cells)
        (tmp_path / f'{name}.raw').write_bytes(data)
        (tmp_path / f'{name}.json').write_text(json.dumps({'meta': meta, 'sources': []}))
    for name in SECTIONS:
        if name not in ('ground', 'slope'):
            (tmp_path / f'{name}.raw').write_bytes(b'')
            (tmp_path / f'{name}.json').write_text(json.dumps({'meta': {}, 'sources': []}))
    with pytest.raises(SystemExit, match='1 cells left free, 1 with a slope'):
        guard(str(tmp_path), str(tmp_path / 'sea.npz'))

    # a tile that was never read is no bare ground, whether it is missing in the cover or beyond its edge
    fine[40:44, 60:64] = UNSEEN
    np.savez(tmp_path / 'sea.npz', cover=fine, north=1600, west=0, source='made up')
    with pytest.raises(SystemExit, match='16 cells of 25 m are on no tile'):
        guard(str(tmp_path), str(tmp_path / 'sea.npz'))
    with pytest.raises(SystemExit, match='1 cells left free, 1 with a slope'):
        guard(str(tmp_path), str(tmp_path / 'sea.npz'), some_unread=True)
    assert unseen_cells((fine[4:, 8:], 1500, 200), grid) == 16 + 4 * 64 + 60 * 8
    assert unseen_cells((np.pad(fine, 12), 1900, -300), grid) == 16


def test_a_name_written_on_the_sea_is_no_airfield():
    drawn = np.full((200, 200), WATER, np.uint8)
    drawn[20:30, 20:80] = AIRFIELD                                  # a name
    drawn[120:160, 100:180], drawn[130:134, 110:170] = FREE, AIRFIELD      # an island and its runway
    drawn[165:168, 140:150] = AIRFIELD                              # a quay
    read = without_words(drawn.copy())
    assert (read[:60] == WATER).all() and np.array_equal(read[60:], drawn[60:])
