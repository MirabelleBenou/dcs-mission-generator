"""Makes data/tables/bare_maps.json: the maps of DCS whose ground we do not have, with their airfields, their stands and their sea; and the
open sea of those that have a terrain file, whose tiles do not go as far.

    python3 -B tools/tables/build_bare_maps.py --pydcs FOLDER --retribution FOLDER --mission-plan CLONE [--check]

FOLDER holds the package `dcs` of pydcs 1.0.0 (LGPL-3.0-or-later), which needs pyproj: airfields, runways, stands, first view and bullseyes.
CLONE is a checkout of DCS Mission Plan: `data/coast.json` (the 1:10m coastline of Natural Earth, public domain; for Syria, the edge of the
sea of DCS World) and `data/parkings.json`, whose stands of these maps were taken from pydcs too: the two must say the same, or nothing is
written.
The second source is for the maps whose projection pydcs does not have: --retribution is a checkout of dcs-retribution/pydcs (LGPL-3.0),
https://github.com/dcs-retribution/pydcs at commit 4d09061161ab4ad232588a49cc867e3f852b7544. Mission Plan has no stands of these maps.
Needs numpy and scipy. The same input always gives the same bytes; --check fails if the table in the repository is not those bytes.
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage

TABLES = Path(__file__).resolve().parents[2] / 'data' / 'tables'

NOTE = (
    'The maps without a terrain file. airports: by DCS id, x and y (metres), the runways by their two ends, and the stands, packed: '
    '« id,name,kind,dx,dy » one after the other, parted by « ; ». An id left out is the one before plus one, a kind left out is the one '
    'before; dx and dy are decimetres from the stand before, or from the airfield. kinds: plane, helicopter, sheltered (0 or 1), length, '
    'width and height (metres). sea: squares of `cellM`, from the south-west corner (`minX`, `minY`), a row from west to east, parted by '
    '« ; »: how many squares of each kind, in base 36; w open water, l land, s near the coast or not known. A row that is empty is the one '
    'before. sea null: no coast on this map, it is all land. seas: the open sea of the maps that have a terrain file, w or s only, with '
    'its `source` when the page has to tell it. '
    'From pydcs 1.0.0 (LGPL-3.0-or-later); the sea, from the 1:10m coastline of Natural Earth (public domain), that of Syria from '
    'DCS World. '
    'Iraq: airfields, runways, stands, view and bullseyes from dcs-retribution/pydcs (LGPL-3.0), commit '
    '4d09061161ab4ad232588a49cc867e3f852b7544.'
)

# the class of pydcs, by the name that a mission file gives to the map
MAPS = {
    'Afghanistan': 'Afghanistan', 'Falklands': 'Falklands', 'Kola': 'Kola',
    'SinaiMap': 'Sinai', 'TheChannel': 'TheChannel',
}
# those of dcs-retribution/pydcs
RETRIBUTION = {'Iraq': 'Iraq'}
# a map that shares the coast of another
SAME_COAST = {'MarianaIslandsWWII': 'MarianaIslands'}
# those that have a terrain file
SEAS = {
    'Caucasus': 'Caucasus', 'GermanyCW': 'Germany', 'MarianaIslands': 'MarianaIslands', 'Normandy': 'Normandy',
    'PersianGulf': 'PersianGulf', 'Syria': 'Syria',
}
SEAS_OF_RETRIBUTION = {'MarianaIslandsWWII': 'MarianaIslandsWWII'}
# what Mission Plan kept of the coast of each map: south, west, north, east (tools/gen_coast.py)
FRAMES = {
    'Caucasus': (40, 36, 46.5, 46.5), 'Falklands': (-56, -68, -48, -54), 'GermanyCW': (47.5, 4.5, 56.5, 17.7), 'Kola': (64, 14, 71.5, 42),
    'MarianaIslands': (12.5, 143, 21, 147.5), 'Normandy': (48, -3.5, 51.8, 3.5), 'PersianGulf': (22.5, 50.5, 30.5, 60.5),
    'SinaiMap': (27, 29, 32.5, 36.5), 'TheChannel': (49.5, -0.5, 51.8, 3.5),
    'Iraq': (28.5, 38, 38, 49), 'MarianaIslandsWWII': (12.5, 143, 21, 147.5),
}
SAME_M = 0.02                       # Mission Plan rounds to a centimetre
CELL_M = 2000
FINE = 4                            # squares of 500 m to follow the coast
FAR_M = 2000                        # so far from the coast, nobody can take the water for the land
SIDE_M = 800                        # where to look on each side of the coast
GAP_DEG = 0.15                      # from the end of a coast line to the frame that cut it, or to the line that goes on
AIRFIELD_M = 5000                   # around an airfield, it is not water, whatever the coastline says: small islands are not in it
WATER, LAND, SHORE = 'w', 'l', 's'
# what the page says of it, as src/terrain/bare.js does
COAST = 'Open sea: 1:10m coastline of Natural Earth (public domain)'


def of_pydcs(folder, maps=MAPS):
    """The terrain of pydcs of each map."""
    sys.path.insert(0, str(folder))
    from dcs import terrain
    return {name: getattr(terrain, kind)() for name, kind in maps.items()}


def of_retribution(folder, maps=RETRIBUTION):
    """The same from dcs-retribution/pydcs, whose package is called `dcs` too: the other is set aside meanwhile."""
    ours = lambda: {key: sys.modules.pop(key) for key in list(sys.modules) if key == 'dcs' or key.startswith('dcs.')}
    before = ours()
    try:
        return of_pydcs(folder, maps)
    finally:
        sys.path.remove(str(folder))
        ours()
        sys.modules.update(before)


def frame_of(name, lines):
    """What the coast lines of a map were cut by. The sea of Syria is the whole of what DCS draws of it, cut along its own box."""
    lat, lon = zip(*(point for line in lines for point in line))
    return FRAMES.get(name, (min(lat), min(lon), max(lat), max(lon)))


def same_as_mission_plan(name, ports, theirs):
    """Stops when Mission Plan does not have the same airfields and the same stands."""
    known = {port[0]: port for port in theirs}
    if set(known) != {port.id for port in ports}:
        sys.exit('%s: not the airfields of Mission Plan' % name)
    for port in ports:
        _, title, x, y, stands = known[port.id]
        ours = {s.crossroad_idx: (s.slot_name, s.position.x, s.position.y, s.helicopter + 2 * s.airplanes) for s in port.parking_slots}
        same = title == port.name and abs(x - port.position.x) < SAME_M and abs(y - port.position.y) < SAME_M
        same = same and set(ours) == {s[0] for s in stands} and all(
            ours[s[0]][0] == s[1] and abs(ours[s[0]][1] - s[2]) < SAME_M and abs(ours[s[0]][2] - s[3]) < SAME_M and ours[s[0]][3] == s[4]
            for s in stands)
        if not same:
            sys.exit('%s, %s: not what Mission Plan has' % (name, port.name))


def kind_of(stand):
    number = lambda value: round(value or 0, 1)
    return (*(int(flag) for flag in (stand.airplanes, stand.helicopter, stand.shelter)),
            *(number(size) for size in (stand.length, stand.width, stand.height)))


def packed_stands(port, kinds):
    """« id,name,kind,dx,dy;… »"""
    x, y, before, last, out = round(port.position.x * 10), round(port.position.y * 10), -1, None, []
    for stand in sorted(port.parking_slots, key=lambda s: s.crossroad_idx):
        name, kind = str(stand.slot_name), kinds.index(kind_of(stand))
        if set(name) & set(',;'):
            sys.exit('%s: a stand is called %s' % (port.name, name))
        to_x, to_y = round(stand.position.x * 10), round(stand.position.y * 10)
        out.append(','.join(['' if stand.crossroad_idx == before + 1 else str(stand.crossroad_idx), name,
                             '' if kind == last else str(kind), str(to_x - x), str(to_y - y)]))
        x, y, before, last = to_x, to_y, stand.crossroad_idx, kind
    return ';'.join(out)


def kinds_of_parts(facing, land, count):
    """By part, is it land? From the one with the most airfields, across the coast each time, the longest coast first; None: not known."""
    is_land = [None] * (count + 1)
    is_land[land] = True
    while True:
        next_ones = [(metres, part, not is_land[known]) for known, near in facing.items() if is_land[known] is not None
                     for part, metres in near.items() if is_land[part] is None]
        if not next_ones:
            return is_land
        _, part, kind = max(next_ones)
        is_land[part] = kind


def closed(lines, frame):
    """The coast lines, each open end joined to the frame that cut it, or to the line that goes on: short pieces were left out."""
    south, west, north, east = frame
    ends = [(i, end) for i, line in enumerate(lines) if line[0] != line[-1] for end in (line[0], line[-1])]
    out = [list(line) for line in lines]
    for i, (lat, lon) in ends:
        edges = [(abs(lat - south), (south, lon)), (abs(lat - north), (north, lon)), (abs(lon - west), (lat, west)),
                 (abs(lon - east), (lat, east))]
        others = [(max(abs(lat - end[0]), abs(lon - end[1])), tuple(end)) for k, end in ends if k != i]
        far, there = min(edges + others)
        if far > GAP_DEG:
            sys.exit('a coast line ends at %s, %s, and nothing goes on' % (lat, lon))
        out.append([(lat, lon), there])
    return out


def sea_of(terrain, frame, lines, ports, only_water=False):
    """The squares of the map that are surely water, or surely land; or the first only, the rest then being told like the shore."""
    to_dcs = terrain._ll_to_point_transformer
    south, west, north, east = frame
    lat, lon = np.meshgrid(np.linspace(south, north, 60), np.linspace(west, east, 60))
    x, y = to_dcs.transform(lat.ravel(), lon.ravel())
    min_x, min_y = (int(np.floor(v.min() / CELL_M)) * CELL_M for v in (x, y))
    step = CELL_M / FINE
    rows, columns = (int(np.ceil((v.max() - low) / CELL_M)) * FINE for v, low in ((x, min_x), (y, min_y)))
    mid_x, mid_y = np.meshgrid(min_x + (np.arange(rows) + 0.5) * step, min_y + (np.arange(columns) + 0.5) * step, indexing='ij')
    lat, lon = to_dcs.transform(mid_x.ravel(), mid_y.ravel(), direction='INVERSE')
    inside = ((lat > south) & (lat < north) & (lon > west) & (lon < east)).reshape(rows, columns)

    def cells(px, py):
        i, j = ((np.asarray(v) - low) // step for v, low in ((px, min_x), (py, min_y)))
        kept = (i >= 0) & (i < rows) & (j >= 0) & (j < columns)
        return i[kept].astype(int), j[kept].astype(int)

    coast, sides = np.zeros((rows, columns), bool), []
    for line in closed(lines, frame):
        px, py = to_dcs.transform(*np.array(line).T)
        for (ax, ay), (bx, by) in zip(zip(px, py), list(zip(px, py))[1:]):
            long = np.hypot(bx - ax, by - ay)
            along = np.linspace(0, 1, int(long / (step / 4)) + 2)
            coast[cells(ax + along * (bx - ax), ay + along * (by - ay))] = True
            if long:
                sides.append(((ax + bx) / 2, (ay + by) / 2, (by - ay) / long, (bx - ax) / long))
    parts, count = ndimage.label(inside & ~coast)
    facing = {}                                      # how much coast there is between two parts
    for x, y, east_by, north_by in sides:            # x goes north and y goes east
        hands = [parts[cells([x - sign * east_by * SIDE_M], [y + sign * north_by * SIDE_M])] for sign in (1, -1)]
        if all(len(hand) and hand[0] for hand in hands) and hands[0][0] != hands[1][0]:
            for one, other in (hands, hands[::-1]):
                near = facing.setdefault(int(one[0]), {})
                near[int(other[0])] = near.get(int(other[0]), 0) + 1
    at = parts[cells([p.position.x for p in ports], [p.position.y for p in ports])]
    is_land = kinds_of_parts(facing, int(np.bincount(at[at > 0]).argmax()), count)
    is_known = np.array([kind is not None for kind in is_land])[parts]
    is_land = np.array([bool(kind) for kind in is_land])
    away = ndimage.distance_transform_edt(~coast & inside) * step
    sure = is_known & (away - step > FAR_M)
    water, land = sure & ~is_land[parts], sure & is_land[parts]
    for port in ports:
        water &= np.hypot(mid_x - port.position.x, mid_y - port.position.y) > AIRFIELD_M
    whole = lambda grid: grid.reshape(rows // FINE, FINE, columns // FINE, FINE).all(axis=(1, 3))
    kinds = np.where(whole(water), WATER, np.where(whole(land), LAND, SHORE))
    kinds[(kinds == LAND) & only_water] = SHORE
    print('   sea: %d squares of water, %d of land, %d not known; %d parts, %d not known; %d airfields out of the land' % (
        *((kinds == kind).sum() for kind in (WATER, LAND, SHORE)), count, (~is_known[parts > 0]).any() and
        sum(1 for part in range(1, count + 1) if not is_known[parts == part].any()), (~is_land[at[at > 0]]).sum()))
    return {'cellM': CELL_M, 'minX': min_x, 'minY': min_y, 'rows': ';'.join(packed_rows(kinds))}


def packed_rows(kinds):
    before = None
    for row in kinds:
        ends = [0, *(np.flatnonzero(row[1:] != row[:-1]) + 1), len(row)]
        text = ''.join(np.base_repr(b - a, 36) + row[a] for a, b in zip(ends, ends[1:]))
        yield '' if text == before else text
        before = text


def table(terrains, others, seas, plan):
    read = lambda name: json.loads((plan / 'data' / name).read_text(encoding='utf-8'))
    theirs, coast = read('parkings.json')['theatres'], read('coast.json')['lines']
    ports = {name: sorted(terrain.airports.values(), key=lambda port: port.id) for name, terrain in terrains.items()}
    kinds_in = lambda some: {kind_of(stand) for each in some for port in each for stand in port.parking_slots}
    kinds = sorted(kinds_in(ports.values()))
    ports.update({name: sorted(terrain.airports.values(), key=lambda port: port.id) for name, terrain in others.items()})
    kinds += sorted(kinds_in(ports[name] for name in others) - set(kinds))     # at the end: the stands of the others keep their numbers
    maps = {}
    for name, terrain in {**terrains, **others}.items():
        if name not in others:
            same_as_mission_plan(name, ports[name], theirs[name])
        print('%s: %d airfields, %d stands' % (name, len(ports[name]), sum(len(port.parking_slots) for port in ports[name])))
        its_coast = SAME_COAST.get(name, name)
        if (name in FRAMES) != (its_coast in coast):
            sys.exit('%s: a frame without a coast, or a coast without its frame' % name)
        maps[name] = {
            'sea': sea_of(terrain, FRAMES[name], coast[its_coast], ports[name]) if name in FRAMES else None,
            'airports': {str(port.id): [round(port.position.x, 1), round(port.position.y, 1), [runway.name for runway in port.runways],
                                        packed_stands(port, kinds)] for port in ports[name]},
        }
    open_sea = {}
    for name, terrain in seas.items():
        print('%s, which has a terrain file:' % name)
        its, its_coast = list(terrain.airports.values()), coast[SAME_COAST.get(name, name)]
        open_sea[name] = {**({'source': COAST} if name in FRAMES else {}),
                          **sea_of(terrain, frame_of(name, its_coast), its_coast, its, only_water=True)}
    return {'note': NOTE, 'kinds': [list(kind) for kind in kinds], 'seas': open_sea, 'maps': maps}


def text_of(content):
    """One line for each airfield."""
    write = lambda value: json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    maps = ',\n'.join('%s:{"sea":%s,"airports":{\n%s\n}}' % (write(name), write(one['sea']), ',\n'.join(
        '%s:%s' % (write(key), write(port)) for key, port in one['airports'].items())) for name, one in content['maps'].items())
    seas = ',\n'.join('%s:%s' % (write(name), write(sea)) for name, sea in content['seas'].items())
    return '{\n"note":%s,\n"kinds":%s,\n"seas":{\n%s\n},\n"maps":{\n%s\n}\n}\n' % (
        write(content['note']), write(content['kinds']), seas, maps)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--pydcs', type=Path, required=True)
    parser.add_argument('--retribution', type=Path, required=True)
    parser.add_argument('--mission-plan', type=Path, required=True)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    path, text = TABLES / 'bare_maps.json', text_of(table(
        of_pydcs(args.pydcs), of_retribution(args.retribution),
        {**of_pydcs(args.pydcs, SEAS), **of_retribution(args.retribution, SEAS_OF_RETRIBUTION)}, args.mission_plan))
    if not args.check:
        path.write_text(text, encoding='utf-8')
        print('%s %d bytes' % (path.name, len(text.encode())))
    elif not path.exists() or path.read_text(encoding='utf-8') != text:
        sys.exit('not up to date: ' + path.name)


if __name__ == '__main__':
    main()
