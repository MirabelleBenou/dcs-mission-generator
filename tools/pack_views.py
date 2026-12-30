#!/usr/bin/env python3
"""Packs the front views of Mission Plan into assets/views/drawings.json, which the build puts in the page.

    python3 -B tools/pack_views.py ../dcs-mission-plan

Run it when the drawings of the pinned commit change. They are packed here once, not at each build: two builds of zlib do not give the
same bytes, and the page must be the same wherever it is built. A drawing already there and still right keeps its bytes.
Standard library only; needs git.
"""
import base64
import json
import sys
import zlib
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build_mission_generator as builder  # noqa: E402


def pack(clone):
    builder.check_clone(clone)
    folder = clone / builder.VIEWS
    try:
        old = json.loads(builder.VIEWS_DRAWINGS.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        old = {}
    types = json.loads((folder / 'stations.json').read_text(encoding='utf-8'))
    drawings = {}
    for name in sorted({Path(view['svg']).name for view in types.values()}):
        raw = (folder / name).read_bytes()
        kept = old.get(name)
        same = kept is not None and builder.unpack(kept) == raw
        drawings[name] = kept if same else base64.b64encode(zlib.compress(raw, 9)).decode('ascii')
    builder.VIEWS_DRAWINGS.write_text(json.dumps(drawings, indent=0) + '\n', encoding='utf-8', newline='\n')
    print('[OK] %s - %d drawings' % (builder.VIEWS_DRAWINGS.name, len(drawings)))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    pack(Path(sys.argv[1]).resolve())
