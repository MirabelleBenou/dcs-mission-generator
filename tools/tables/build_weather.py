#!/usr/bin/env python3
"""Makes data/tables/weather.json, the cloud presets of DCS and what goes with them, and data/tables/cloud_pictures.json, their pictures.

    python3 tools/tables/build_weather.py --mission-tools <clone> [--check]

<clone> is a checkout of DCS Mission Tools: its Weather Editor has the list of the presets, their names in DCS and a picture of each.
The same input always gives the same bytes; --check fails if the tables in the repository are not those bytes.
"""

import argparse
import json
import re
import sys
from pathlib import Path

TABLES = Path(__file__).resolve().parents[2] / 'data' / 'tables'
EDITOR = 'modules/dcs_weather_editor.html'

# Four rows of the Weather Editor say other bases than DCS; these were read in its editor.
CLOUD_BASES = {
    'RainyPreset1': [420, 2940],
    'RainyPreset2': [840, 2520],
    'RainyPreset3': [840, 2520],
    'RainyPreset6': [1260, 2940],
}
COVERS = {'FEW': 'few', 'SCT': 'scattered', 'BKN': 'broken', 'OVC': 'overcast'}

# The simple skies: a preset and the base it starts with. Without a preset, a density of 0 is a clear sky.
SIMPLE = {
    'clear': None,
    'scattered': {'preset': 'Preset5', 'baseM': 1500},
    'overcast': {'preset': 'Preset22', 'baseM': 900},
    'rain': {'preset': 'RainyPreset1', 'baseM': 600},
}

# How many hours the clock of each map is ahead of UTC: the same all year, for DCS has no summer time. Read in DCS (SummerTimeDelta).
UTC_OFFSETS = {
    'Afghanistan': 5,
    'Caucasus': 4,
    'GermanyCW': 2,
    'Iraq': 3,
    'Kola': 3,
    'MarianaIslands': 10,
    'MarianaIslandsWWII': 10,
    'Nevada': -8,
    'Normandy': 0,
    'PersianGulf': 4,
    'SinaiMap': 2,
    'Syria': 3,
    'TheChannel': 2,
}


def presets(text):
    rows = re.findall(r"\{ id:'(\w+)',\s*family:'([A-Z+]+)',\s*label:'([^']+)',\s*baseMin:(\d+),\s*baseMax:(\d+)", text)
    table = {}
    for name, family, label, low, high in rows:
        base = CLOUD_BASES.get(name, [int(low), int(high)])
        table[name] = {'label': label, 'cover': COVERS[family[:3]], 'rain': family.endswith('RA'), 'baseM': base}
    return table


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--mission-tools', type=Path, required=True)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    text = (args.mission_tools / EDITOR).read_text(encoding='utf-8')
    table, drawn = presets(text), dict(re.findall(r'^\s*"(\w+)": "data:image/jpeg;base64,([^"]+)"', text, re.M))
    if len(table) != 34 or set(table) - set(drawn):
        sys.exit('the Weather Editor has %d presets, and no picture of %s' % (len(table), sorted(set(table) - set(drawn))))
    files = {
        'weather': {
            'note': 'The cloud presets of DCS: their name in its editor, and the lowest and highest base each one takes. From the Weather '
            'Editor of DCS Mission Tools, four rows of which are corrected here. utcOffsetH: how far the clock of a map is ahead of UTC.',
            'simple': SIMPLE,
            'presets': table,
            'utcOffsetH': UTC_OFFSETS,
        },
        'cloud_pictures': {
            'note': 'The sky of each cloud preset, 200 pixels wide, a JPEG in base64. From the Weather Editor of DCS Mission Tools.',
            'pictures': {name: drawn[name] for name in table},
        },
    }
    stale = []
    for name, content in files.items():
        path, written = TABLES / (name + '.json'), text_of(content)
        if args.check:
            stale += [] if path.exists() and path.read_text(encoding='utf-8') == written else [path.name]
        else:
            path.write_text(written, encoding='utf-8')
            print('%-20s %6d bytes' % (path.name, len(written.encode())))
    if stale:
        sys.exit('not up to date: ' + ', '.join(stale))


def text_of(table):
    """One line per entry: a change shows as a change of a few lines."""

    def lines(value, depth):
        if not isinstance(value, dict) or depth == 0:
            return json.dumps(value, ensure_ascii=False, separators=(',', ':'))
        return '{\n%s\n}' % ',\n'.join('%s:%s' % (json.dumps(k), lines(v, depth - 1)) for k, v in value.items())

    return lines(table, 2) + '\n'


if __name__ == '__main__':
    main()
