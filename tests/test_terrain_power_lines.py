"""The power lines of the map file of the game: how it is read, and what the terrain file says of them. Everything is made up here."""
import json
import struct
import subprocess
import zlib

import pytest

from common import ROOT
from test_terrain_tools import GRID, SOUTH, WEST, assemble, inputs, make, np, run, small  # noqa: F401
import map_file
import power_lines

NOTHING = (3.4e38,) * 3 + (-3.4e38,) * 3


def text(word):
    return struct.pack('<I', len(word)) + word.encode()


def place(size, at):
    return struct.pack('<QIH', size, at & 0xffffffff, at >> 32)


class MapFile:
    """Writes a map file as the game does: layers of groups of blocks, then the pool of their points."""

    def __init__(self):
        self.pool, self.layers = b'', []

    def keep(self, data):
        at = len(self.pool)
        self.pool += data + bytes(-len(data) % 8)
        return place(len(data), at)

    def lines(self, name, points):
        """A block of lines that follow each other: north, altitude, east, from the corner of its group."""
        pairs = [(i, i + 1) for i in range(len(points) - 1)]
        vertices = self.keep(np.array(points, '<f4').tobytes())
        indices = self.keep(np.array(pairs, '<u4').tobytes())
        return (struct.pack('<5I', 2, len(points), 2, 1, 1) + b'\x50\x02\x00\x0c' + bytes(5) + vertices + struct.pack('<I', 1)
                + text('LINELIST') + b'\x05\x00\x08\x00' + struct.pack('<I', 1) + indices + struct.pack('<I', 0)
                + self.called('Map4.0', name))

    def land(self):
        """The block that Nevada has, without points of its own."""
        return (struct.pack('<3I', 2, 17, 1) + struct.pack('<I', 1) + text('TRI') + b'\x06\x00\x0c\x00' + struct.pack('<I', 1)
                + self.keep(bytes(216)) + struct.pack('<I', 0) + self.called('Surface5.0', 'Land'))

    def called(self, family, name):
        return (struct.pack('<I', 2) + text(family) + text(name) + struct.pack('<I', 1) + text('colorIndex') + struct.pack('<2I', 0, 1)
                + text('7') + struct.pack('<2I', 0xffffffff, 0))

    def layer(self, *groups):
        """`groups`: (north, east, blocks)."""
        head = struct.pack('<3I', len(self.layers), len(groups), 0)
        for north, east, blocks in groups:
            head += struct.pack('<16f', 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, north, 0, east, 1) + struct.pack('<6f', *NOTHING)
            head += struct.pack('<2I', len(blocks), 0) + b''.join(blocks)
        self.layers.append(head + place(0, 0) * 3 + struct.pack('<I', 0))

    def write(self, path):
        body = struct.pack('<2I', len(self.layers), 0) + b''.join(self.layers)
        size = 0x54 + len(body)
        pool = size + -size % 8
        head = struct.pack('<3I20x', 2, 48, pool) + text('landscape5::sup5File') + struct.pack('<I6f', 0, *NOTHING)
        path.write_bytes(head + body + bytes(pool - size) + self.pool)
        return path


def made_up(path):
    """A line in two groups, with a pylon at each place of the second; a road; and the same line, whole, in a layer above."""
    m = MapFile()
    west = m.lines('ELT', [(100, 0, 200), (100, 0, 1000)])
    east = m.lines('ELT', [(100, 50, 0), (100, 50, 300), (400, 50, 600)])
    m.layer((SOUTH, WEST, [m.lines('Road', [(0, 0, 0), (900, 0, 900)]), west, m.land()]), (SOUTH, WEST + 1000, [east]))
    m.layer((SOUTH, WEST, [m.lines('ELT', [(100, 0, 200), (100, 0, 1000), (100, 50, 1300), (400, 50, 1600)])]))
    return m.write(path)


def raw(path):
    lines = json.loads((path / 'lines.raw').read_text())
    return [[[x - SOUTH, y - WEST, *height] for x, y, *height in line] for line in lines]


def test_the_lines_of_the_map_file_and_their_pylons(monkeypatch, tmp_path, small):
    source = made_up(tmp_path / 'Square.sup5')
    assert sorted(map_file.read_lines(source, 'ELT')) == [0, 1] and sorted(map_file.read_lines(source, 'Road')) == [0]
    run(monkeypatch, power_lines, '--map', source, '--out', tmp_path)
    whole = [[100, 200], [100, 1000], [100, 1300, 0], [400, 1600, 0]]
    assert raw(tmp_path) == [whole], 'the line in one piece, and a pylon where a place has an altitude'
    about = json.loads((tmp_path / 'lines.json').read_text())
    assert about == {'meta': {}, 'sources': ['DCS World map file Square.sup5, layer ELT']}


def test_the_pieces_are_joined_and_a_survey_says_where_the_pylons_are(monkeypatch, tmp_path, small):
    m = MapFile()
    west, east = m.lines('ELT', [(100, 0, 200), (100, 0, 1000)]), m.lines('ELT', [(100, 0, 0), (100, 0, 800)])
    m.layer((SOUTH, WEST, [west]), (SOUTH, WEST + 1000, [east]))
    source, survey = m.write(tmp_path / 'Square.sup5'), tmp_path / 'pylons.txt'
    places = [(110, 600, 56), (99, 1000.5, 52), (600, 600, 56)]
    survey.write_text('\n'.join(f'{SOUTH + x};{WEST + y};{h}' for x, y, h in places) + '\n')
    run(monkeypatch, power_lines, '--map', source, '--pylons', survey, '--height', 56, '--out', tmp_path)
    assert raw(tmp_path) == [[[100, 200], [100, 600, 56], [100, 1000, 52], [100, 1800]]], 'one that is far from any line is left out'
    assert json.loads((tmp_path / 'lines.json').read_text())['meta'] == {'heightM': 56}


def test_a_map_without_that_layer_says_nothing_of_its_lines(monkeypatch, tmp_path, small):
    m = MapFile()
    m.layer((SOUTH, WEST, [m.lines('Road', [(0, 0, 0), (900, 0, 900)])]))
    with pytest.raises(SystemExit, match='no layer ELT'):
        run(monkeypatch, power_lines, '--map', m.write(tmp_path / 'Square.sup5'), '--out', tmp_path)
    (tmp_path / 'cut.sup5').write_bytes((tmp_path / 'Square.sup5').read_bytes()[:200])
    with pytest.raises(ValueError, match='the file is cut'):
        run(monkeypatch, power_lines, '--map', tmp_path / 'cut.sup5', '--out', tmp_path)


READ = '''
import { readFileSync } from 'node:fs';
import { openTerrain } from './src/terrain/terrain.js';
const open = async (path) => (await openTerrain(new Uint8Array(readFileSync(path)))).powerLines;
const [before, after] = [await open(process.argv[1]), await open(process.argv[2])];
console.log(JSON.stringify({ before, heightM: after.heightM, places: after.all.flat().length, near: after.nearest(after.all[0][0], 1) }));
'''


def test_a_file_may_lack_them_and_takes_them_later(monkeypatch, inputs, tmp_path):
    old = make(monkeypatch, inputs, inputs / 'one')
    assert 'lines' not in assemble.open_file(old)[1]
    out, new = tmp_path / 'lines', tmp_path / 'new.mgt'
    run(monkeypatch, power_lines, '--map', made_up(tmp_path / 'Square.sup5'), '--height', 56, '--out', out)
    run(monkeypatch, assemble, '--sections', out, '--onto', old, '--edition', 'made-up', '--file', new)
    (_, before), (header, after) = assemble.open_file(old), assemble.open_file(new)
    assert {name: after[name] for name in before} == before, 'the other sections stay as they were'
    assert json.loads(zlib.decompress(after['lines'], -zlib.MAX_WBITS)) and header['sources'][-1].endswith('layer ELT')
    command = ['node', '--input-type=module', '-e', READ, str(old), str(new)]
    said = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, check=True)
    found = json.loads(said.stdout)
    assert found['before'] is None, 'nobody knows: it is not that there are none'
    assert (found['heightM'], found['places'], found['near']['distanceM']) == (56, 4, 0)
