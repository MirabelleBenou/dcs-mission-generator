"""Puts the sections of a theatre in one terrain file, and its name in the index.

The file: `DMGT`, version (2 bytes), 2 bytes at zero, length of the header (4), CRC-32 of the header (4), the header in JSON,
then the sections one after the other, each compressed alone (deflate, no wrapper). All numbers are little-endian.

    python3 assemble.py --sections <sections> --theatre Syria --edition syria-20261226 --out data/terrain
    python3 assemble.py --sections <sections> --theatre Syria --edition syria-20261226 --file tests/fixtures/terrain/homs.mgt

When only some sections are made again, the others are taken from a file made before, byte for byte:

    python3 assemble.py --sections <sections> --onto <Syria-….mgt> --theatre Syria --edition syria-20261231 --out data/terrain
"""
import argparse
import hashlib
import json
import os
import struct
import zlib

import numpy as np

from ground import FREE, read_cover, sea_cells, unseen_cells
from packing import unpack_grid
from theatres import CELL_M, GRIDS, Grid

MAGIC = b'DMGT'
VERSION = 2
SECTIONS = ['ground', 'slope', 'altitude', 'roads', 'railways', 'bridges', 'buildings', 'airfields', 'towns']


def deflate(data):
    packer = zlib.compressobj(9, zlib.DEFLATED, -zlib.MAX_WBITS, 9)
    return packer.compress(data) + packer.flush()


def read_sections(directory, wanted=SECTIONS):
    """Yields (name, raw bytes, meta, sources) in the order of the file."""
    for name in wanted:
        with open(os.path.join(directory, name + '.raw'), 'rb') as f:
            data = f.read()
        with open(os.path.join(directory, name + '.json'), encoding='utf-8') as f:
            about = json.load(f)
        yield name, data, about['meta'], about['sources']


def assemble(directory, theatre, edition, onto=None):
    """The bytes of a terrain file, and the header alone. `onto`: the file that has the sections which the directory has not."""
    before, bodies = open_file(onto) if onto else ({'sections': [], 'sources': []}, {})
    made = {name: rest for name, *rest in read_sections(directory, [s for s in SECTIONS if not onto or has(directory, s)])}
    sections, packed, sources = [], [], list(before['sources'])
    for name in SECTIONS:
        if name in made:
            data, meta, origin = made[name]
            body = deflate(data)
            sources += [s for s in origin if s not in sources]
            sections.append({'name': name, 'bytes': len(body), 'rawBytes': len(data), 'crc32': zlib.crc32(body), **meta})
        else:
            body = bodies[name]
            sections.append(next(s for s in before['sections'] if s['name'] == name))
        packed.append(body)
    ground = sections[0]
    north, west, cell = ground['north'], ground['west'], ground['cellM']
    header = {
        'theatre': theatre, 'edition': edition,
        'bounds': {'minX': north - ground['rows'] * cell, 'maxX': north, 'minY': west, 'maxY': west + ground['columns'] * cell},
        'credits': 'Drawn from DCS World, Eagle Dynamics SA. Non-commercial use.', 'sources': sources, 'sections': sections,
    }
    text = json.dumps(header, ensure_ascii=False, separators=(',', ':')).encode()
    return MAGIC + struct.pack('<HHII', VERSION, 0, len(text), zlib.crc32(text)) + text + b''.join(packed), header


def has(directory, name):
    return os.path.exists(os.path.join(directory, name + '.raw'))


def open_file(path):
    """The header of a terrain file, and the bytes of each of its sections as they are written."""
    with open(path, 'rb') as f:
        data = f.read()
    size, = struct.unpack_from('<I', data, 8)
    at = 16 + size
    header, bodies = json.loads(data[16:at]), {}
    for section in header['sections']:
        bodies[section['name']] = data[at:at + section['bytes']]
        at += section['bytes']
    return header, bodies


def read_section(path, name):
    """One section of a terrain file: its raw bytes, and what the header says of it."""
    header, bodies = open_file(path)
    return zlib.decompress(bodies[name], -zlib.MAX_WBITS), next(s for s in header['sections'] if s['name'] == name)


def sea_faults(ground, slope, sea):
    """How many cells of the sea are left free, and how many have a slope: a file must have neither. The ground and `sea` may have finer
    cells than the slope."""
    rows, columns = slope.shape
    whole = sea.reshape(rows, sea.shape[0] // rows, columns, sea.shape[1] // columns).all((1, 3))
    return int(np.count_nonzero(sea & (ground == FREE))), int(np.count_nonzero(whole & (slope > 0)))


def guard(directory, cover, some_unread=False):
    """Stops before a file whose sea is not one, `cover` being that of zoom 11, whole: every cell of the map is on one of its tiles, unless
    it is said that some are not."""
    grids = {name: (unpack_grid(data, meta), meta) for name, data, meta, _ in read_sections(directory) if name in ('ground', 'slope')}
    meta = grids['slope'][1]
    grid = Grid(meta['north'], meta['west'], meta['rows'], meta['columns'])
    drawn = read_cover(cover)[0]
    unseen = 0 if some_unread else unseen_cells(drawn, grid)
    if unseen:
        raise SystemExit(f'{unseen} cells of 25 m are on no tile of zoom 11: read those tiles, or say --some-unread; no file is written')
    sea = sea_cells(drawn, grid, CELL_M // grids['ground'][1]['cellM'])
    free, sloped = sea_faults(grids['ground'][0], grids['slope'][0], sea)
    if free or sloped:
        raise SystemExit(f'the sea of zoom 11: {free} cells left free, {sloped} with a slope; no file is written')


def publish(directory, theatre, data):
    """Writes the file under the name of its content, and its entry in index.json."""
    digest = hashlib.sha256(data).hexdigest()
    name = f'{theatre}-{digest[:12]}.mgt'
    index_path = os.path.join(directory, 'index.json')
    index = {}
    if os.path.exists(index_path):
        with open(index_path, encoding='utf-8') as f:
            index = json.load(f)
    index[theatre] = {'file': name, 'sha256': digest, 'bytes': len(data)}
    with open(os.path.join(directory, name), 'wb') as f:
        f.write(data)
    with open(index_path, 'w', encoding='utf-8') as f:
        json.dump(index, f, indent=2, sort_keys=True)
        f.write('\n')
    return name


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--sections', required=True)
    p.add_argument('--theatre', default='Syria', choices=GRIDS)
    p.add_argument('--edition', required=True, help='the name of this terrain, usually that of the map layers')
    where = p.add_mutually_exclusive_group(required=True)
    where.add_argument('--out', help='the directory of the terrain files; its index.json is updated')
    where.add_argument('--file', help='one file, no index (a test terrain)')
    p.add_argument('--onto', help='a terrain file whose sections stay, but for those that the directory has')
    p.add_argument('--sea', help='the cover of zoom 11, whole: the file is refused if its sea is free or has a slope')
    p.add_argument('--some-unread', action='store_true', help='the tiles stop before the map does: what they do not show is left free')
    a = p.parse_args()
    if a.sea:
        guard(a.sections, a.sea, a.some_unread)
    data, header = assemble(a.sections, a.theatre, a.edition, a.onto)
    for s in header['sections']:
        print(f'{s["name"]:10} {s["rawBytes"]:>10} -> {s["bytes"]:>9}')
    if a.out:
        name = publish(a.out, a.theatre, data)
    else:
        name = a.file
        with open(name, 'wb') as f:
            f.write(data)
    print(f'{name}: {len(data)} bytes')


if __name__ == '__main__':
    main()
