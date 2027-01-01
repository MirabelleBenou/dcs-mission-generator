"""The road network of the game's own road file: what is read, where the lines are cut, and the file made onto another one. Made up here."""
import json
import subprocess
import zipfile

import pytest

from common import ROOT
from test_terrain_tools import (  # noqa: F401
    GRID, SOUTH, WEST, assemble, at, bridges, graph, inputs, lines, make, np, railways, roads, run, small, theatres)
from game_roads import is_road, is_track


def game_roads(path, complete=True):
    """What the extraction from the road file of the game gives: a cross of two kinds of road, one unit being half a metre."""
    whole = {'arete_voie': np.array([0, 0, 1], 'u1'), 'arete_points': np.array([2, 3, 2], '<u4')}
    ends = [[at(1600, 100), at(1600, 1600)], [at(1600, 1600), at(1600, 2000), at(1600, 3100)], [at(1600, 1600), at(3000, 1600)]]
    whole |= {'arete_a': np.array([0, 1, 1], '<u4'), 'arete_b': np.array([1, 2, 3], '<u4')}
    whole |= {name: np.array([1500, 1500, 1400], '<u4') for name in ('cout_ab', 'cout_ba')}
    return write_game_roads(path, ends, whole, format='mg-reseau-v1', pas_m=0.5, types_de_voie=['highway', 'track'], complet=complete)


def write_game_roads(path, ends, columns, **meta):
    steps = np.concatenate([np.diff(np.array([[0, 0], *line]) / meta['pas_m'], axis=0) for line in ends])
    whole = {**columns, 'point_x': steps[:, 0].astype('<i4'), 'point_z': steps[:, 1].astype('<i4')}
    meta |= {'fichier': 'Square.rn4', 'sha256': 'ab' * 32}
    meta['colonnes'] = {name: [column.dtype.str, len(column)] for name, column in whole.items()}
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('meta.json', json.dumps(meta))
        for name, column in whole.items():
            z.writestr(name + '.bin', column.tobytes())
    return path


def overlapping_roads(path):
    """As the game writes them: lines that run past their nodes, no place for a node, and a node that is none.

    A road goes east at x = 1600 through three nodes, y = 100, 1100 and 2100; past the second, it is one-way. A track leaves it there to the
    north, up to a node that also holds the end of a lone piece of road, 2 km away. A viaduct goes on from the third, and a railway passes.
    """
    kinds = ['primary', 'track', 'viaduct_primary', 'rail_main', 'taxiway']
    edges = [  # kind, first node, last node, the metres driven there and back, the points
        (0, 0, 1, 995, 995, [at(1600, 100), at(1600, 700), at(1600, 1140)]),
        (0, 1, 2, 990, 0, [at(1600, 1060), at(1600, 2130)]),
        (1, 1, 9, 995, 995, [at(1550, 1100), at(2600, 1100)]),
        (2, 2, 3, 195, 195, [at(1600, 2070), at(1600, 2300)]),
        (0, 9, 0xffffffff, 100, 100, [at(200, 3000), at(100, 3000)]),
        (3, 4, 5, 1500, 1500, [at(400, 100), at(400, 1600)]),
        (4, 0, 3, 2500, 2500, [at(1000, 100), at(1000, 2600)])]
    column = {'arete_voie': 'u1', 'arete_a': '<u4', 'arete_b': '<u4', 'cout_ab': '<u4', 'cout_ba': '<u4'}
    whole = {name: np.array([e[k] for e in edges], kind) for k, (name, kind) in enumerate(column.items())}
    whole['arete_points'] = np.array([len(e[5]) for e in edges], '<u4')
    return write_game_roads(path, [e[5] for e in edges], whole, format='mg-reseau-v2', pas_m=1.0, types_de_voie=kinds, complet=False,
                            **{'arêtes complètes': True, 'arret': 'nœuds : not read'})


def test_the_road_file_of_the_game_gives_every_road_everywhere(monkeypatch, tmp_path, small):
    run(monkeypatch, roads, '--game', game_roads(tmp_path / 'reseau.zip'), '--main', 'highway', '--out', tmp_path)
    meta = json.loads((tmp_path / 'roads.json').read_text())['meta']
    assert (meta['nodes'], meta['edges'], meta['innerPoints']) == (4, 3, 0)
    assert meta['fineZones'] == [[[SOUTH, WEST], [GRID.north, WEST], [GRID.north, GRID.east], [SOUTH, GRID.east]]]
    with pytest.raises(SystemExit, match='highway, track'):
        run(monkeypatch, roads, '--game', tmp_path / 'reseau.zip', '--main', 'street', '--out', tmp_path)
    with pytest.raises(ValueError, match='stopped before the end'):
        run(monkeypatch, roads, '--game', game_roads(tmp_path / 'cut.zip', complete=False), '--out', tmp_path)


GAME_READ = '''
import { readFileSync } from 'node:fs';
import { openTerrain } from './src/terrain/terrain.js';
const t = await openTerrain(new Uint8Array(readFileSync(process.argv[1])));
const at = (x, y) => ({ x: t.bounds.minX + x, y: t.bounds.minY + y });
const [west, middle, east, north] = [at(1600, 200), at(1600, 1300), at(1600, 1900), at(2500, 1100)];
console.log(JSON.stringify({
  there: t.roads.path(west, east), back: t.roads.path(east, west), along: t.roads.path(middle, east), against: t.roads.path(east, middle),
  north: t.roads.path(west, north), track: t.roads.nearest(north), road: t.roads.nearest(at(1800, 1110), 4000, { tracks: false }),
  near: t.roads.near(north, 50), coverage: t.roads.coverage(at(3000, 100)), bridges: t.bridges, railways: t.railways, sources: t.sources,
}));
'''


def test_the_lines_of_the_game_are_cut_where_they_meet_and_go_onto_a_file(monkeypatch, inputs, tmp_path):
    old = make(monkeypatch, inputs, inputs / 'one')
    game, out = overlapping_roads(tmp_path / 'reseau.zip'), tmp_path / 'game'
    run(monkeypatch, roads, '--game', game, '--out', out)
    run(monkeypatch, railways, '--game', game, '--out', out)
    run(monkeypatch, bridges, '--game', game, '--onto', old, '--out', out)
    run(monkeypatch, assemble, '--sections', out, '--onto', old, '--edition', 'made-up', '--file', tmp_path / 'new.mgt')
    (_, before), (_, after) = (assemble.open_file(path) for path in (old, tmp_path / 'new.mgt'))
    assert {name for name in before if before[name] != after[name]} == {'roads', 'railways', 'bridges'}

    places, edges = roads.decode(*assemble.read_section(tmp_path / 'new.mgt', 'roads'))
    found = [(p - [SOUTH, WEST]).round(-1).tolist() for p in places]
    assert [1600, 1100] in found, 'the node is where the three lines meet'
    assert [200, 3000] in found and [2600, 1100] in found, 'an end that has nothing to do with the others stands alone'
    assert all(length > 90 for length in map(lines.length, (e[2] for e in edges)))

    said = subprocess.run(['node', '--input-type=module', '-e', GAME_READ, str(tmp_path / 'new.mgt')], cwd=ROOT, capture_output=True,
                          text=True, check=True)
    t = json.loads(said.stdout)
    assert t['there']['lengthM'] == pytest.approx(1700, abs=3), 'the metres where two lines lie over each other count once'
    assert t['along']['lengthM'] == pytest.approx(600, abs=3)
    assert t['back'] is None and t['against'] is None, 'nobody drives against a one-way road'
    assert t['north']['lengthM'] == pytest.approx(900 + 900, abs=5)
    assert t['track']['track'] is True and 'track' not in t['road'] and t['road']['distanceM'] == pytest.approx(200, abs=3)
    assert [road.get('track') for road in t['near']] == [True]
    assert t['coverage'] == 'fine'
    kept, viaduct = t['bridges']
    assert (kept['id'], kept['kind'], kept['measured']) == (1, 'road', False), 'its number stays; that of the railway has no railway now'
    assert (viaduct['id'], viaduct['kind'], viaduct['measured'], viaduct['headingDeg']) == (3, 'road', True, 90)
    assert viaduct['y'] - WEST == pytest.approx(2200, abs=20) and viaduct['lengthM'] == pytest.approx(200, abs=10)
    assert [[(p['x'] - SOUTH, p['y'] - WEST) for p in line] for line in t['railways']] == [[(400, 100), (400, 1600)]]
    assert t['sources'][-1].startswith('DCS World road file Square.rn4') and 'made up' in t['sources']


def test_the_zone_of_the_roads_goes_round_them_and_has_no_hole():
    ring = [np.array([at(200, 200), at(200, 3000), at(3000, 3000), at(3000, 200), at(200, 200)], float)]
    zone, = roads.around(ring, 1, GRID)
    assert zone.min(0).tolist() == [SOUTH, WEST] and zone.max(0).tolist() == [GRID.north, GRID.east], 'never past the edge of the map'
    assert roads.inside(np.array([at(1600, 1600)], float), [zone]).all()
    wide = theatres.Grid(north=60000, west=0, rows=600, columns=600)
    two = roads.around([np.array([[10000, 10000], [10000, 14000]]), np.array([[45000, 45000], [48000, 45000]])], 5000, wide)
    asked = np.array([[10000, 12000], [13000, 12000], [46000, 47000], [30000, 30000], [22000, 12000]], float)
    assert roads.inside(asked, two).tolist() == [True, True, True, False, False]


def test_edges_that_only_follow_each_other_are_one():
    kind, one_way = np.array([0, 0, 0, 1, 0, 0]), np.array([False, False, False, False, True, True])
    a, b = np.array([0, 2, 2, 3, 5, 7]), np.array([1, 1, 3, 4, 6, 6])
    chains = [sorted(chain) for chain in graph.chains(a, b, kind, one_way)]
    assert chains == [[(0, False), (1, True), (2, False)], [(3, False)], [(4, False)], [(5, False)]], 'nor two ends of one-way roads'
    ring = graph.chains(np.array([0, 1, 2]), np.array([1, 2, 0]), np.zeros(3), np.zeros(3, bool))
    assert ring == [[(0, False), (1, False), (2, False)]]


def turns_of(path, turns):
    """The turns that the game does not take, as the extraction gives them: at a node, from an edge to another."""
    columns = dict(zip(('noeud', 'de', 'vers'), np.array(turns, '<u4').T))
    meta = {'format': 'mg-virages-v1', 'theatre': 'Square', 'colonnes': {name: ['<u4', len(turns)] for name in columns}}
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('meta.json', json.dumps(meta))
        for name, column in columns.items():
            z.writestr(name + '.bin', column.tobytes())
    return path


def crossing(path):
    """Two roads that cross at node 0, in four edges, the first two west and east; a ramp goes from the east end to the north end, one-way.

    And a road of two edges, south of it all, whose second edge is one that nobody enters from the first.
    """
    ends = [(1, 0), (0, 2), (3, 0), (0, 4), (2, 4), (5, 6), (6, 7)]
    places = {0: at(1600, 1600), 1: at(1600, 100), 2: at(1600, 3000), 3: at(700, 1600), 4: at(3000, 1600),
              5: at(300, 100), 6: at(300, 1500), 7: at(300, 3000)}
    points = [[places[a], places[b]] for a, b in ends]
    long = np.array([np.hypot(*np.subtract(*pair)) for pair in points]).round().astype('<u4')
    columns = {'arete_voie': np.zeros(7, 'u1'), 'arete_points': np.full(7, 2, '<u4'), 'cout_ab': long, 'cout_ba': long.copy()}
    columns['cout_ba'][4] = 0
    columns |= {name: np.array([pair[k] for pair in ends], '<u4') for k, name in enumerate(('arete_a', 'arete_b'))}
    return write_game_roads(path, points, columns, format='mg-reseau-v1', pas_m=1.0, types_de_voie=['highway'], complet=True)


WAYS = '''
import { readFileSync } from 'node:fs';
import { openTerrain } from './src/terrain/terrain.js';
const t = await openTerrain(new Uint8Array(readFileSync(process.argv[1])));
const at = (x, y) => ({ x: t.bounds.minX + x, y: t.bounds.minY + y });
const places = { west: at(1600, 300), east: at(1600, 2800), south: at(900, 1600), north: at(2800, 1600), left: at(300, 300),
  right: at(300, 2800) };
const length = (a, b) => { const way = t.roads.path(places[a], places[b]); return way && Math.round(way.lengthM / 10) * 10; };
console.log(JSON.stringify(Object.fromEntries(process.argv.slice(2).map((pair) => [pair, length(...pair.split('-'))]))));
'''


def ways(path, *pairs):
    command = ['node', '--input-type=module', '-e', WAYS, str(path), *pairs]
    said = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(said.stdout)


def with_roads(monkeypatch, tmp_path, old, turns):
    game, out, new = crossing(tmp_path / 'reseau.zip'), tmp_path / 'roads', tmp_path / 'new.mgt'
    run(monkeypatch, roads, '--game', game, *(['--turns', turns_of(tmp_path / 'virages.zip', turns)] if turns else []), '--out', out)
    run(monkeypatch, assemble, '--sections', out, '--onto', old, '--edition', 'made-up', '--file', new)
    return new


def test_nobody_takes_a_turn_that_the_game_refuses(monkeypatch, inputs, tmp_path):
    old = make(monkeypatch, inputs, inputs / 'one')
    asked = ('west-north', 'north-west', 'west-east', 'south-north', 'left-right', 'right-left')
    free = with_roads(monkeypatch, tmp_path, old, [])
    assert ways(free, *asked) == {'west-north': 2500, 'north-west': 2500, 'west-east': 2500, 'south-north': 1900, 'left-right': 2500,
                                  'right-left': 2500}
    # from the west to the north, there only; from the left to the right, there only
    some = with_roads(monkeypatch, tmp_path, old, [(0, 0, 3), (6, 5, 6)])
    data, meta = assemble.read_section(some, 'roads')
    assert meta['turns'] == 2 and len(roads.decode(data, meta)[1]) == 7
    assert meta['edges'] == 7, 'two edges do not make one where a turn is refused'
    round_by_the_ramp = round(1300 + 1400 + np.hypot(1400, 1400) + 200, -1)
    assert ways(some, *asked) == {'west-north': round_by_the_ramp, 'north-west': 2500, 'west-east': 2500, 'south-north': 1900,
                                  'left-right': None, 'right-left': 2500}


def test_roads_that_cross_without_a_turn_are_not_at_one_node(monkeypatch, inputs, tmp_path):
    old = make(monkeypatch, inputs, inputs / 'one')
    over = [(0, i, j) for i in (0, 1) for j in (2, 3)]
    apart = with_roads(monkeypatch, tmp_path, old, over + [(node, j, i) for node, i, j in over] + [(6, 5, 6), (6, 6, 5)])
    data, meta = assemble.read_section(apart, 'roads')
    assert 'turns' not in meta, 'what is taken apart needs no word'
    assert meta['edges'] == 2 + 1 + 2, 'each road goes on over the other in one piece; the one of two edges is cut'
    found = ways(apart, 'west-east', 'south-north', 'west-south', 'left-right', 'south-west')
    assert found == {'west-east': 2500, 'south-north': 1900, 'west-south': round(2700 + np.hypot(1400, 1400) + 2100, -1),
                     'left-right': None, 'south-west': None}


def test_the_turns_of_another_network_are_refused(monkeypatch, tmp_path):
    game = crossing(tmp_path / 'reseau.zip')
    for turns in ([(0, 0, 99)], [(5, 0, 1)]):
        with pytest.raises(ValueError, match='another network'):
            run(monkeypatch, roads, '--game', game, '--turns', turns_of(tmp_path / 'virages.zip', turns), '--out', tmp_path)


@pytest.mark.parametrize('kind, road, track', [
    ('asphalt_6l_m', True, False), ('viaduc_primary', True, False), ('transparent_2_sidewalk', True, False), ('sidewalks', True, False),
    ('cart', True, True), ('cart_ground', True, True), ('ground', True, True), ('dirt_2l', True, True), ('track', True, True),
    ('metro', False, False), ('rail_main', False, False), ('pre_stopline', False, False), ('taxiway', False, False)])
def test_the_name_of_a_kind_says_whether_a_column_takes_it(kind, road, track):
    assert (is_road(kind), is_road(kind) and is_track(kind)) == (road, track), kind
