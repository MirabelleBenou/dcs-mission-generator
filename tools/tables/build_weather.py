#!/usr/bin/env python3
"""Makes data/tables/weather.json: the cloud presets of DCS and what goes with them.

    python3 tools/tables/build_weather.py --mission-tools <clone> [--check]

<clone> is a checkout of DCS Mission Tools: its Weather Editor has the list of the presets and their names in DCS. Its pictures of them
are captures of the game, and stay there: the page draws each sky from its layers (src/ui/panels/weather/sky.js).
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

# The layers of each preset: how much they cover, and their base in hundreds of feet. From the documentation of DCS Real Weather
# (github.com/evogelsa/DCS-real-weather, MIT License, Copyright (c) evogelsa), read on 28 December 2026.
LAYERS = {
    'Preset1': 'FEW070',
    'Preset2': 'FEW080 SCT230',
    'Preset3': 'SCT080 FEW210',
    'Preset4': 'SCT080 SCT240',
    'Preset5': 'SCT140 FEW270 BKN400',
    'Preset6': 'SCT080 FEW400',
    'Preset7': 'BKN075 SCT210 SCT400',
    'Preset8': 'SCT180 FEW360 FEW400',
    'Preset9': 'BKN075 SCT200 FEW410',
    'Preset10': 'SCT180 FEW360 FEW400',
    'Preset11': 'BKN180 BKN320 FEW410',
    'Preset12': 'BKN120 SCT220 FEW410',
    'Preset13': 'BKN120 BKN260 FEW410',
    'Preset14': 'BKN070 FEW410',
    'Preset15': 'SCT140 BKN240 FEW400',
    'Preset16': 'BKN140 BKN280 FEW400',
    'Preset17': 'BKN070 BKN200 BKN320',
    'Preset18': 'BKN130 BKN250 BKN380',
    'Preset19': 'OVC090 BKN230 BKN310',
    'Preset20': 'BKN130 BKN280 FEW380',
    'Preset21': 'BKN070 OVC170',
    'Preset22': 'OVC070 BKN170',
    'Preset23': 'OVC110 BKN180 SCT320',
    'Preset24': 'OVC030 OVC170 BKN340',
    'Preset25': 'OVC120 OVC220 OVC400',
    'Preset26': 'OVC090 BKN230 SCT320',
    'Preset27': 'OVC080 BKN250 BKN340',
    'RainyPreset1': 'OVC030 OVC280 FEW400',
    'RainyPreset2': 'OVC030 SCT180 FEW400',
    'RainyPreset3': 'OVC060 OVC190 SCT340',
    'RainyPreset4': 'SCT080 FEW360',
    'NEWRAINPRESET4': 'SCT080 SCT120',
    'RainyPreset5': 'BKN070 BKN200 BKN320',
    'RainyPreset6': 'OVC090 BKN230 BKN310',
}
FOOT_M = 0.3048

# The simple skies: a preset and the base it starts with. Without a preset, a density of 0 is a clear sky.
SIMPLE = {
    'clear': None,
    'scattered': {'preset': 'Preset5', 'baseM': 1500},
    'overcast': {'preset': 'Preset22', 'baseM': 900},
    'rain': {'preset': 'RainyPreset1', 'baseM': 600},
}

# How many hours the clock of each map is ahead of UTC: the same all year, for DCS has no summer time. Read in DCS (SummerTimeDelta), but
# for the Falklands, which are from pydcs.
UTC_OFFSETS = {
    'Afghanistan': 5,
    'Caucasus': 4,
    'Falklands': -3,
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
        layers = [[COVERS[layer[:3]], round(int(layer[3:]) * 100 * FOOT_M)] for layer in LAYERS[name].split()]
        table[name] = {'label': label, 'cover': COVERS[family[:3]], 'rain': family.endswith('RA'), 'baseM': base, 'layers': layers}
    return table


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--mission-tools', type=Path, required=True)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    text = (args.mission_tools / EDITOR).read_text(encoding='utf-8')
    table = presets(text)
    if len(table) != 34:
        sys.exit('the Weather Editor has %d presets' % len(table))
    content = {
        'note': 'The cloud presets of DCS: their name in its editor, the lowest and highest base each one takes, and its layers: how much '
        'each one covers, and its base in metres. From the Weather Editor of DCS Mission Tools, four rows of which are corrected here, and '
        'for the layers from DCS Real Weather (evogelsa, MIT License). utcOffsetH: how far the clock of a map is ahead of UTC.',
        'simple': SIMPLE,
        'presets': table,
        'utcOffsetH': UTC_OFFSETS,
    }
    path, written = TABLES / 'weather.json', text_of(content)
    if not args.check:
        path.write_text(written, encoding='utf-8')
        print('%s %d bytes' % (path.name, len(written.encode())))
    elif not path.exists() or path.read_text(encoding='utf-8') != written:
        sys.exit('not up to date: ' + path.name)


def text_of(table):
    """One line per entry: a change shows as a change of a few lines."""

    def lines(value, depth):
        if not isinstance(value, dict) or depth == 0:
            return json.dumps(value, ensure_ascii=False, separators=(',', ':'))
        return '{\n%s\n}' % ',\n'.join('%s:%s' % (json.dumps(k), lines(v, depth - 1)) for k, v in value.items())

    return lines(table, 2) + '\n'


if __name__ == '__main__':
    main()
