#!/usr/bin/env python3
"""Makes the tables of data/tables/ that the core reads: countries, vehicles, aircraft, statics, theatres, airfields.

    python3 tools/tables/build_tables.py --mission-tools <clone> --mission-plan <clone> --pydcs <folder> --study <folder>
        --retribution <folder> [--check]

<clone> are checkouts of DCS Mission Tools and DCS Mission Plan, where the origin of each value is written; --pydcs is the folder `dcs`
of pydcs 1.0.0 (LGPL-3.0-or-later), read as text but for its maps, which need pyproj; --retribution is a checkout of
dcs-retribution/pydcs (see build_bare_maps.py); --study holds the study of the units:
annees_service.json (the names) and statiques_cibles.json (the buildings).
The same input always gives the same bytes; --check fails if the tables in the repository are not those bytes.
"""

import argparse
import ast
import json
import math
import re
import sys
from pathlib import Path

import our_words as our

TABLES = Path(__file__).resolve().parents[2] / 'data' / 'tables'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def list_of(types, lists):
    """By type, the name of the list of ours that holds it."""
    known = {}
    for family, text in lists.items():
        rest = ' '.join(text.split())
        # the names that hold a space are ended by a bar, so the longest name that fits is always the right one
        for name in sorted(types, key=len, reverse=True):
            found = re.search(r'(?:^|[ |])%s(?=$|[ |])' % re.escape(name), rest)
            if found:
                known.setdefault(name, family)
                rest = rest[: found.start()] + '|' + rest[found.end() :]
        left = re.sub(r'[ |]+', ' ', rest).strip()
        if left:
            sys.exit('our_words.py, %s: not a type of DCS: %s' % (family, left))
    return known


def countries(tools):
    aircraft, vehicles = read(tools / 'data/country_types.json'), read(tools / 'data/country_vehicles.json')
    usual = next(c['lists'] for c in aircraft['countries'].values() if c.get('lists'))
    callsigns, table = [usual], {}
    for key, country in aircraft['countries'].items():
        names = country.get('lists')
        if names and names not in callsigns:
            callsigns.append(names)
        table[country['name']] = {
            'id': int(key),
            'callsigns': callsigns.index(names) if names else None,
            'aircraft': country['types'],
            'vehicles': vehicles['countries'][key],
        }
    for sides in our.SIDES.values():
        unknown = [name for names in sides.values() for name in names if name not in table]
        if unknown:
            sys.exit('our_words.py: not a country of DCS: %s' % unknown)
    return {
        'note': 'A country names its aircraft and its vehicles by their place in the two lists. callsigns: a list of names, or null '
        'where a callsign is a '
        'number. sides: a usual share of the countries, ours. From data/country_types.json and country_vehicles.json of DCS Mission Tools.',
        'aircraft': aircraft['types'],
        'vehicles': vehicles['types'],
        'callsigns': [{'air': c['Air'], 'tanker': c['Tankers'], 'awacs': c['AWACS']} for c in callsigns],
        'sides': our.SIDES,
        'countries': table,
    }


def vehicles(tools, study, pydcs):
    types = read(tools / 'data/country_vehicles.json')['types']
    french = {v['type']: v['nom'] for v in read(study / 'gabarits/annees_service.json')['vehicules']}
    families, modules, table = list_of(types, our.FAMILIES), list_of(types, our.MODULES), {}
    for name in types:
        table[name] = {'family': families.get(name, 'other')}
        if name in french:
            table[name]['name'] = {'fr': french[name], 'en': our.NAMES_EN.get(name, french[name])}
        if name in our.MORE_NAMES:
            table[name]['name'] = dict(zip(('fr', 'en'), our.MORE_NAMES[name]))
        if name in modules:
            table[name]['module'] = modules[name]
    dcs_names(table, pydcs)
    note = ('Families are ours, and the names that we give; the others are those of DCS, from pydcs (LGPL-3.0-or-later). module: DCS has '
            'the type only with that one.')
    return {'note': note, 'types': table}


def dcs_names(table, pydcs):
    """The name of DCS, in pydcs, for the vehicles that have none of ours; without the tags of those who made them, « [CH] »."""
    sys.path.insert(0, str(pydcs.parent))
    from dcs.vehicles import vehicle_map
    for type_, entry in table.items():
        if 'name' not in entry and type_ in vehicle_map:
            said = re.sub(r'\s*\[[^\]]*\]', '', vehicle_map[type_].name).strip()
            entry['name'] = {'fr': said, 'en': said}


def radio_bands(plan):
    text = (plan / 'radio_bands_block.py').read_text(encoding='utf-8')
    return ast.literal_eval(re.search(r'const RADIO_BANDS = (\{.*?\n\});', text, re.S).group(1))


def group_bands(radios, usual):
    """The bands a group of this type can use: those of all its radios.
    None is written where they do not hold the usual frequency: they are not the whole story."""
    bands = sorted({tuple(band) for radio in radios.values() for band in radio})
    return [list(band) for band in bands] if any(low <= usual <= high for low, high in bands) else []


def channels_in_band(radios, bands):
    """The channels of the DCS editor. A few are where their own radio cannot tune (MiG-21Bis, 150 MHz): our operations would refuse
    them, so such a one goes to the nearest whole MHz of the bands that no channel of the radio has."""
    table = {}
    for radio, channels in radios.items():
        own = bands.get(int(radio), [])
        table[radio], taken = dict(channels), set(channels.values())
        for channel, mhz in channels.items():
            if own and not any(low <= mhz <= high for low, high in own):
                free = {n for low, high in own for n in range(math.ceil(low), math.floor(high) + 1)} - taken
                table[radio][channel] = min(free, key=lambda n: (abs(n - mhz), n))
                taken.add(table[radio][channel])
    return table


def said_by_pydcs(folder):
    """By type: the tasks that DCS lets it have, the usual one first, and whether it has a data link and a beacon for refuelling."""
    named = r'^class (\w+)\(MainTask\):.*?^    name = "([^"]+)"'
    table, task_names = {}, dict(re.findall(named, (folder / 'task.py').read_text(encoding='utf-8'), re.S | re.M))
    for file in ('planes.py', 'helicopters.py'):
        for text in re.split(r'^class ', (folder / file).read_text(encoding='utf-8'), flags=re.M)[1:]:
            name, tasks = re.search(r'^    id = "([^"]+)"', text, re.M), re.search(r'^    tasks = \[(.*?)\]', text, re.M)
            if not name:
                continue
            usual = re.search(r'^    task_default = task\.(\w+)', text, re.M)
            every = ([usual.group(1)] if usual else []) + re.findall(r'task\.(\w+)', tasks.group(1) if tasks else '')
            has = lambda field: bool(re.search(r'^    %s = True' % field, text, re.M))
            table[name.group(1)] = {
                'tasks': [task_names[t] for t in dict.fromkeys(every)],
                **({'dataLink': True} if has('eplrs') else {}),
                **({'beacon': True} if has('tacan') else {}),
            }
    return table


def aircraft(tools, plan, pydcs):
    known, said = read(tools / 'data/country_types.json'), said_by_pydcs(pydcs)
    limits, sizes = read(plan / 'data/aircraft_limits.json'), read(plan / 'data/parkings.json')['aircraft']
    flown, names, bands = (
        read(plan / 'data/aircraft_templates.json')['types'],
        read(plan / 'data/aircraft_names.json')['names'],
        radio_bands(plan),
    )
    table = {}
    for name in known['types']:
        size, limit, mine = sizes.get(name), limits.get(name) or limits[our.FLIES_LIKE[name]], flown.get(name)
        entry = {
            'helicopter': bool(size and size[0]),
            'sizeM': size[1:] if size else None,
            'fuelKg': limit['fuel_max'],
            'flare': limit.get('flare') or 0,
            'chaff': limit.get('chaff') or 0,
            'callsigns': {'AWACS': 'awacs', 'Tankers': 'tanker'}.get(known['cat'].get(name), 'air'),
            **(said.get(name) or said[our.FLIES_LIKE[name]]),
        }
        if mine:
            usual = mine.get('radio_frequency') or 251
            entry.update(
                {
                    'name': names.get(name, name),
                    'fuelKg': mine['fuel_max'],
                    'flare': mine.get('flare') or 0,
                    'chaff': mine.get('chaff') or 0,
                    'task': mine['task_default'],
                    'frequencyMhz': usual,
                    'bandsMhz': group_bands(bands.get(name, {}), usual),
                    'properties': mine.get('property_defaults', {}),
                    'radios': channels_in_band(mine.get('panel_radio', {}), bands.get(name, {})),
                }
            )
        elif name in our.SHOWN_AIRCRAFT:
            entry['shown'] = our.SHOWN_AIRCRAFT[name]
        table[name] = entry
    unknown = set(our.SHOWN_AIRCRAFT) - set(table)
    if unknown:
        sys.exit('our_words.py: not an aircraft of DCS: %s' % sorted(unknown))
    return {
        'note': 'sizeM: length, width, height. tasks: those that DCS lets the type have, the usual one first. dataLink, beacon: it '
        'has one. shown: the name of a type that no player flies, where that of DCS reads badly. '
        'The types that a player can fly have a name, a task, a frequency, the bands of their radios, and the settings and '
        'channels of the DCS editor, those out of the bands of their radio brought back into them. From data/ of DCS Mission Plan, '
        'where the sources are named (pydcs, DCS), and from pydcs (LGPL-3.0-or-later).',
        'types': table,
    }


def statics(study):
    table = {}
    for s in read(study / 'objectifs/statiques_cibles.json')['types']:
        table[s['type']] = {
            'category': s['category'],
            'shape': s['shape_name'],
            'rate': s['rate'],
            'role': our.ROLES[s['role']],
            'name': {'fr': s['nom_fr'], 'en': our.BUILDINGS_EN[s['type']]},
            'sizeM': s['taille_m'],
            'sizeKnown': s['taille_origine'].startswith('lu'),
            'life': s['vie'],
        }
    for name, category, shape, rate, role, words, size in our.MORE_STATICS:
        table[name] = {
            'category': category,
            'shape': shape,
            'rate': rate,
            'role': role,
            'name': words,
            'sizeM': size,
            'sizeKnown': False,
            'life': None,
        }
    for name, shape, rate, words, size, mass, seen, bounds in our.CRATES:
        table[name] = {
            'category': 'Cargos',
            'shape': shape,
            'rate': rate,
            'role': 'crate',
            'name': words,
            'sizeM': size,
            'sizeKnown': False,
            'life': None,
            'massKg': mass,
            'rangeKg': bounds,
            'massSeen': seen,
        }
    for name, shape, rate, words, size in our.RAMP:
        table[name] = {'category': 'Fortifications', 'shape': shape, 'rate': rate, 'role': 'ramp', 'name': words, 'sizeM': size,
                       'sizeKnown': False, 'life': None}
    for name, category, shape, rate, role, words, size in our.DECK:
        table[name] = {'category': category, 'shape': shape, 'rate': rate, 'role': role, 'name': words, 'sizeM': size,
                       'sizeKnown': False, 'life': None}
    return {
        'note': 'type, shape_name, category and rate as DCS writes them (read in pydcs and in missions). sizeM: length and width, '
        'assumed unless sizeKnown. '
        'life: null if nobody measured it. '
        'Of a crate, massKg: what it weighs as it is put, seen in a real mission (massSeen) or assumed; rangeKg, the least and the most '
        'that the DCS editor takes for it, read in its database.',
        'types': table,
    }


def bare_theatres(plan, pydcs, retribution):
    """The maps without a terrain file: the first view and the bullseyes are those of pydcs, which has them from the editor of DCS;
    Iraq, those of dcs-retribution/pydcs."""
    from build_bare_maps import of_pydcs, of_retribution
    known, table = read(plan / 'data/parkings.json')['theatres'], {}
    whole = lambda value: round(value, 2) if value % 1 else int(value)
    for name, terrain in {**of_pydcs(pydcs.parent), **of_retribution(retribution)}.items():
        view = terrain.map_view_default
        ports = [(a[0], a[1]) for a in known[name]] if name in known else [(a.id, a.name) for a in terrain.airports.values()]
        table[name] = {
            'airports': {str(number): its_name for number, its_name in sorted(ports)},
            'view': {'x': round(view.position.x), 'y': round(view.position.y), 'zoom': view.zoom},
            'bullseyes': {side: {axis: whole(value) for axis, value in place.items()}
                          for side, place in (('blue', terrain.bullseye_blue), ('red', terrain.bullseye_red))},
        }
    return table


def theatres(plan, pydcs, retribution):
    from build_bare_maps import SEAS_OF_RETRIBUTION, of_retribution
    known = read(plan / 'data/parkings.json')['theatres']
    # Mission Plan has no airfields of these
    for name, terrain in of_retribution(retribution, SEAS_OF_RETRIBUTION).items():
        known[name] = [(a.id, a.name, round(a.position.x, 2), round(a.position.y, 2)) for a in terrain.airports.values()]
    table = {}
    for name, ours in our.THEATRES.items():
        places = {a[1]: a for a in known[name]}
        blue, red = (places[airfield] for airfield in ours['bullseyes'])
        table[name] = {
            'airports': {str(a[0]): a[1] for a in sorted(known[name], key=lambda a: a[0])},
            'view': ours['view'],
            'bullseyes': {'blue': {'x': blue[2], 'y': blue[3]}, 'red': {'x': red[2], 'y': red[3]}},
            **({'front': [list(p) for p in ours['front']]} if 'front' in ours else {}),
            **({'without': ours['without']} if 'without' in ours else {}),
        }
    return {
        'note': 'What a new mission needs to know of a map: its airfields by DCS id, the first view and the two bullseyes (an airfield '
        'of each side; for the maps of bare_maps.json, the view and the bullseyes that pydcs has from the editor, '
        'and for Iraq dcs-retribution/pydcs, commit 4d09061, which has the airfields of MarianaIslandsWWII too). '
        'front: the line that parts the two sides, where a map has one, from edge to edge; the side of the red '
        'bullseye is red. without: the sorts of mission that have no place on this map.',
        'theatres': {**table, **bare_theatres(plan, pydcs, retribution)},
    }


def airfields(plan):
    """What the briefing says of an airfield beside its name: read in Mission Plan, that has it from pydcs and from OurAirports."""
    facts, codes = read(plan / 'airfield_facts.json')['theatres'], read(plan / 'airfield_icao.json')['theatres']
    airports = read(plan / 'data/parkings.json')['theatres']
    table = {}
    for name in our.THEATRES:
        if name not in facts:
            continue
        by_name = {row[0]: row for row in facts[name]}
        table[name] = {}
        for number, airfield in sorted((a[0], a[1]) for a in airports[name]):
            _, _, _, runways, radios = by_name[airfield]
            mhz = [hertz / 1e6 for hertz in radios or []]
            tower = [next((f for f in mhz if low <= f < high), None) for low, high in ((108, 174), (225, 400))]
            ways = [re.sub(r'\b(?=\d\D|\d$)', '0', way) for way in runways]
            row = {'icao': codes.get(name, {}).get(airfield), 'runways': ways, 'towerMhz': tower if any(tower) else None}
            if any(row.values()):
                table[name][str(number)] = {key: value for key, value in row.items() if value}
    return {
        'note': 'By map, then by DCS id. icao: the code of today (OurAirports, public domain). runways: both ways of each. '
        'towerMhz: the tower of the DCS mission editor, in VHF then in UHF, both AM; without it, the airfield has none.',
        'theatres': table,
    }


def text_of(table):
    """One line per entry of the biggest objects: a change shows as a change of a few lines."""

    def lines(value, depth):
        if not isinstance(value, dict) or depth == 0 or not value:
            return json.dumps(value, ensure_ascii=False, separators=(',', ':'))
        return '{\n%s\n}' % ',\n'.join('%s:%s' % (json.dumps(k, ensure_ascii=False), lines(v, depth - 1)) for k, v in value.items())

    return lines(table, 2) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options = ('--mission-tools', '--mission-plan', '--pydcs', '--retribution', '--study')
    for name in options:
        parser.add_argument(name, type=Path, required=True)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    tools, plan, study = args.mission_tools, args.mission_plan, args.study
    tables = {
        'countries': countries(tools),
        'vehicles': vehicles(tools, study, args.pydcs),
        'aircraft': aircraft(tools, plan, args.pydcs),
        'statics': statics(study),
        'theatres': theatres(plan, args.pydcs, args.retribution),
        'airfields': airfields(plan),
    }
    stale = []
    for name, table in tables.items():
        path, text = TABLES / (name + '.json'), text_of(table)
        if args.check:
            stale += [] if path.exists() and path.read_text(encoding='utf-8') == text else [path.name]
        else:
            path.write_text(text, encoding='utf-8')
            print('%-16s %6d bytes' % (path.name, len(text.encode())))
    if stale:
        sys.exit('not up to date: ' + ', '.join(stale))


if __name__ == '__main__':
    main()
