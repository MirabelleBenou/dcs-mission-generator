#!/usr/bin/env python3
"""Makes three tables of data/tables/: liveries.json, the liveries that DCS brings for each of our types; equipment.json, the radios and
the settings of the aircraft that a player can fly; dynamic_spawn.json, what an airfield offers to those who come during the game.

    python3 tools/tables/build_equipment.py --survey <folder> --mission-plan <clone> [--check]

<folder> is the survey of the game: the description.lua of every livery, at its place under Bazar, CoreMods and Mods (a livery that is a
.zip has its own under « <name>.zip! »). Only facts are kept: the name of the folder, the name shown, the countries it is offered to.
<clone> is a checkout of DCS Mission Plan, where the origin of each value is written: its radios, the settings that weigh, the types of a
dynamic spawn, and the liveries of its own survey that the first one lacks.
The same input always gives the same bytes; --check fails if the tables in the repository are not those bytes.
"""

import argparse
import ast
import json
import re
import sys
from pathlib import Path

from default_liveries import defaults

TABLES = Path(__file__).resolve().parents[2] / 'data' / 'tables'
PLACE = re.compile(r'^(?P<owner>.*?)/liveries/(?P<type>[^/]+)/(?P<livery>[^/]+)/(?:.*/)?description\.lua$', re.I)
# the folder of these types has another name than the type
FOLDERS = {'CH-47Fbl1': 'ch-47f', 'MiG-29 Fulcrum': 'mig-29-fulcrum'}
CAMPAIGNS = 'mods/campaigns/'  # a player who has not the campaign has not its liveries
# the short names of DCS, for the countries of our tables
COUNTRIES = """ABH Abkhazia|ARE United Arab Emirates|ARG Argentina|AUS Australia|AUSAF USAF Aggressors|AUT Austria|BEL Belgium|BGR Bulgaria
    |BHR Bahrain|BLR Belarus|BLUE CJTF Blue|BOL Bolivia|BRA Brazil|CAN Canada|CHL Chile|CHN China|CUB Cuba|CYP Cyprus|CZE Czech Republic
    |DEN Denmark|DZA Algeria|ECU Ecuador|EGY Egypt|ETH Ethiopia|FIN Finland|FRA France|GDR GDR|GER Germany|GHA Ghana|GRC Greece
    |GRG Georgia|HND Honduras|HRV Croatia|HUN Hungary|IDN Indonesia|IND India|INS Insurgents|IRN Iran|IRQ Iraq|ISR Israel|ITA Italy
    |JOR Jordan|JPN Japan|KAZ Kazakhstan|KOR South Korea|KWT Kuwait|LBN Lebanon|LBY Libya|MAR Morocco|MEX Mexico|MYS Malaysia
    |NETH The Netherlands|NGA Nigeria|NOR Norway|NZG Third Reich|OMN Oman|PAK Pakistan|PER Peru|PHL Philippines|POL Poland|PRK North Korea
    |PRT Portugal|QAT Qatar|RED CJTF Red|ROU Romania|RSA South Africa|RSI Italian Social Republic|RSO South Ossetia|RUS Russia
    |SAU Saudi Arabia|SDN Sudan|SPN Spain|SRB Serbia|SUI Switzerland|SUN USSR|SVK Slovakia|SVN Slovenia|SWE Sweden|SYR Syria|THA Thailand
    |TUN Tunisia|TUR Turkey|UK UK|UKR Ukraine|UN UN|USA USA|VEN Venezuela|VNM Vietnam|YEM Yemen|YUG Yugoslavia"""


# The channel that follows the frequency of the flight, by type and radio: `connect` in the radio tables of DCS 2.9.32, read in the game for
# all of our types. Those that are not here have none: C-130J-30, F-14, JF-17, Ka-50, La-7, MB-339, MiG-19P, SA342, Yak-52.
TIED = {
    **dict.fromkeys(['A-10C_2', 'AJS37', 'AV8BNA', 'C-101CC', 'C-101EB', 'Christen Eagle II', 'F-100D', 'F-15ESE', 'F-4E-45MC', 'F-5E-3',
                     'F-86F Sabre', 'F-86F_FC', 'F4U-1D', 'FA-18C_hornet', 'Hawk', 'I-16', 'L-39C', 'L-39ZA', 'M-2000C', 'Mi-24P', 'Mi-8MT',
                     'MiG-21Bis', 'MiG-29 Fulcrum', 'Mirage-F1BE', 'Mirage-F1CE', 'Mirage-F1EE', 'MosquitoFBMkVI', 'OH58D', 'P-47D-30',
                     'P-47D-30bl1', 'P-47D-40', 'P-51D', 'P-51D-30-NA', 'SpitfireLFMkIX', 'SpitfireLFMkIXCW', 'TF-51D', 'UH-1H'], {1: 1}),
    **dict.fromkeys(['A-10C', 'AH-64D_BLK_II', 'CH-47Fbl1'], {2: 1}),
    **dict.fromkeys(['Bf-109K-4', 'FW-190A8', 'FW-190D9'], {1: 2}),
    'F-16C_50': {1: 1, 2: 1},
}


def read(name):
    return json.loads((TABLES / (name + '.json')).read_text(encoding='utf-8'))


def countries():
    known, table = read('countries')['countries'], {}
    for line in COUNTRIES.split('|'):
        code, name = line.strip().split(' ', 1)
        if name not in known:
            sys.exit('%s: not a country of our tables' % name)
        table[code] = name
    return table


def said(text, field):
    """The value of a field of the description, a text or a list of texts; comments are left out."""
    text = re.sub(r'--\[\[.*?\]\]|--[^\n]*', '', text, flags=re.S)
    if field == 'name':
        found = re.search(r'^\s*name\s*=\s*(["\'])((?:\\.|(?!\1).)*)\1', text, re.M)
        return re.sub(r'\\(.)', r'\1', found.group(2)).strip() if found else None
    found = re.search(r'^\s*countries\s*=\s*\{(.*?)\}', text, re.M | re.S)
    return re.findall(r'["\'](\w+)["\']', found.group(1)) if found else None


def liveries(survey, codes):
    """By folder of a type, in small letters: { livery: [the name shown, the countries] }."""
    table = {}
    for path in sorted(survey.rglob('*')):
        place = PLACE.match(path.relative_to(survey).as_posix())
        if not place or path.relative_to(survey).as_posix().lower().startswith(CAMPAIGNS):
            continue
        text = path.read_text(encoding='utf-8', errors='replace')
        name = re.sub(r'\.zip!?$', '', place['livery'], flags=re.I)
        only = said(text, 'countries')
        if only and not set(only) & set(codes):
            continue  # hidden
        shown = said(text, 'name')
        own = table.setdefault(place['type'].lower(), {})
        own.setdefault(name, [shown if shown and shown != name else None, sorted(set(only or []) & set(codes))])
    return table


def of_types(survey, plan):
    codes, aircraft = countries(), read('aircraft')['types']
    types = list(aircraft) + list(read('vehicles')['types'])
    found, table = liveries(survey, codes), {}
    more = json.loads((plan / 'data/liveries_default.json').read_text(encoding='utf-8'))
    for name in dict.fromkeys(types):
        own = found.get(FOLDERS.get(name, name.replace('/', '_').lower()), {})
        own = {**{key: [None, []] for key in more.get(name, [])}, **own}
        if own:
            # a livery is its name alone when there is nothing more to say
            entry = lambda key, shown, only: [key, shown or '', *([' '.join(only)] if only else [])] if shown or only else key
            table[name] = [entry(key, *own[key]) for key in sorted(own, key=str.lower)]
    return {
        'note': 'By type, the liveries that DCS 2.9.32 brings: the name that a mission file holds, or that name, the name shown (empty if '
        'it is the same) and the short names of the countries that it is offered to (none: all). Facts read from the game. A player may '
        'have others. defaults: by type of aircraft, the place in its list of the livery that we give to each country when nobody chose; '
        'BLUE and RED, for a country of that side without any; *, for any country.',
        'countries': codes,
        'defaults': defaults({name: own for name, own in table.items() if name in aircraft}, codes, read('countries')['sides']),
        'types': table,
    }


def block(plan, file, name):
    """A table that a block of Mission Plan holds as JavaScript whose keys are numbers and texts: Python reads it as it is."""
    text = (plan / file).read_text(encoding='utf-8')
    return ast.literal_eval(re.search(r'const %s = (\{.*?\});' % name, text, re.S).group(1))


def radios(plan):
    names, bands = block(plan, 'radio_block.py', 'RADIO_POSTES'), block(plan, 'radio_bands_block.py', 'RADIO_BANDS')
    first, table = block(plan, 'radio_block.py', 'RADIO_FIRST_CHANNEL'), {}
    for name, info in read('aircraft')['types'].items():
        own = {}
        for radio in info.get('radios') or {}:
            n = int(radio)
            own[radio] = {
                **({'name': names[name][n]} if n in names.get(name, {}) else {}),
                'bandsMhz': bands.get(name, {}).get(n, []),
                **({'first': first[name][n]} if first.get(name, {}).get(n, 1) != 1 else {}),
                **({'tied': TIED[name][n]} if n in TIED.get(name, {}) else {}),
            }
        if own:
            table[name] = own
    return table


def settings(plan):
    """What is known of the settings beyond their usual value: the name shown, and the values of a list."""
    table = {}
    for name, info in json.loads((plan / 'data/aircraft_masses.json').read_text(encoding='utf-8')).items():
        own = {}
        for option in info.get('options', []):
            values = [[value['id'], value['label']] for value in option.get('values', [])]
            own[option['id']] = {'name': option['label'], **({'values': values} if values else {})}
        if own:
            table[name] = own
    return table


def equipment(plan):
    return {
        'note': 'By type: the radios that a mission sets, with the bands of each (none: not known) and the number that the cockpit gives '
        'to the first channel when it is not 1; tied: the channel that follows the frequency of the flight; the settings of which more is '
        'known than their usual value (aircraft.json). From DCS Mission Plan, where the sources are named.',
        'radios': radios(plan),
        'settings': settings(plan),
    }


def dynamic_spawn(plan):
    types = json.loads((plan / 'data/dyn_spawn_types.json').read_text(encoding='utf-8'))['types']
    return {
        'note': 'The types that an airfield offers to those who come during the game, with the four numbers that DCS writes for each. '
        'From DCS Mission Plan: a mission of the DCS editor, stock types only (names from pydcs, LGPL-3.0-or-later).',
        **{family: {name: four for kind, name, four in types if kind == family} for family in ('helicopters', 'planes')},
    }


def text_of(table):
    """One line per entry of the biggest objects: a change shows as a change of a few lines."""
    small = lambda value: json.dumps(value, ensure_ascii=False, separators=(',', ':'))

    def part(key, value):
        if not isinstance(value, dict):
            return '%s:%s' % (small(key), small(value))
        return '%s:{\n%s\n}' % (small(key), ',\n'.join('%s:%s' % (small(name), small(own)) for name, own in value.items()))

    return '{%s}\n' % ',\n'.join(part(*entry) for entry in table.items())


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--survey', type=Path, required=True)
    parser.add_argument('--mission-plan', type=Path, required=True)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    plan = args.mission_plan
    tables, stale = {'liveries': of_types(args.survey, plan), 'equipment': equipment(plan), 'dynamic_spawn': dynamic_spawn(plan)}, []
    for name, table in tables.items():
        path, text = TABLES / (name + '.json'), text_of(table)
        if args.check:
            stale += [] if path.exists() and path.read_text(encoding='utf-8') == text else [path.name]
        else:
            path.write_text(text, encoding='utf-8')
            print('%-18s %6d bytes' % (path.name, len(text.encode())))
    if stale:
        sys.exit('not up to date: ' + ', '.join(stale))


if __name__ == '__main__':
    main()
