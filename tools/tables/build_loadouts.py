#!/usr/bin/env python3
"""Makes data/tables/pylons.json (what each station takes, in DCS) and data/tables/loadouts.json (what a flight takes for a role, ours).

    python3 tools/tables/build_loadouts.py --mission-tools <clone> [--check]

<clone> is a checkout of DCS Mission Tools, whose data/README.md says where each value comes from: the DCS mission editor, and pydcs
(LGPL-3.0-or-later) for the types that a player cannot fly. The loadouts are those of our_loadouts.py; one that the DCS editor would not
take stops the build. The same input always gives the same bytes; --check fails if the tables in the repository are not those bytes.
"""

import argparse
import json
import re
import sys
from pathlib import Path

import our_loadouts as our

TABLES = Path(__file__).resolve().parents[2] / 'data' / 'tables'
ROLES = ('strike', 'cas', 'cap', 'sead')
LEAST_FUEL = 0.5  # of the internal fuel: a loadout that leaves less is too heavy
FUEL_STEP = 0.05
DECOYS = ('charge_total', 'flare_charge_size', 'chaff_charge_size')


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


class Shared:
    """Lists that many stations and rules have in common, written once."""

    def __init__(self):
        self.lists, self.places = [], {}

    def place(self, values):
        key = tuple(sorted(values))
        if key not in self.places:
            self.places[key] = len(self.lists)
            self.lists.append(list(key))
        return self.places[key]


def pylons(tools, known):
    data = tools / 'data'
    source, names, rules = read(data / 'aircraft_pylons.json'), read(data / 'weapon_names.json'), read(data / 'loadout_rules.json')
    masses, limits = read(data / 'aircraft_masses.json'), read(data / 'aircraft_limits.json')
    hidden, shared, types = set(source['offMenu']), Shared(), {}
    for name in sorted(set(source['types']) & set(known)):
        weighs, said, holds = masses.get(name), rules.get(name, {}), limits.get(name, {})
        types[name] = {
            **({'emptyKg': weighs['empty'], 'maxKg': weighs['max'], 'roundsKg': weighs['ammo']} if weighs else {}),
            **({'decoys': [holds[k] for k in DECOYS]} if all(holds.get(k) for k in DECOYS) else {}),
            'stations': {n: shared.place(i for i in ids if i not in hidden) for n, ids in source['types'][name].items()},
            **{
                key: [[a, shared.place(of), b, None if to is None else shared.place(to)] for a, of, b, to in said[short]]
                for key, short in (('excludes', 'x'), ('needs', 'r'))
                if said.get(short)
            },
        }
    return {
        'note': 'weapons: the CLSID of DCS, its name there, its mass in kg (null: unknown). sets: lists of weapons, by their place. '
        'types: masses in kg, decoys (the room there is, and what one flare and one chaff take of it), the set that each station takes, '
        'and two kinds of rules, [station, set, other station, other set]: what excludes something elsewhere (null: anything) and what '
        'needs something elsewhere. From data/ of DCS Mission Tools, where the '
        'sources are named: DCS, and pydcs (LGPL-3.0-or-later).',
        'weapons': [[c, names.get(c, c), w] for c, w in zip(source['clsids'], source['weights'])],
        'sets': shared.lists,
        'types': types,
    }


class Asked:
    """« 2xAIM-9M@LAU-138 »: two on one rack, whose name has this text."""

    def __init__(self, text):
        alias, _, self.rack = text.partition('@')
        count, self.alias = re.fullmatch(r'(?:(\d+)x)?(.+)', alias).groups()
        kind, _, size = self.alias.partition(' ')
        entry = our.WEAPONS.get('tank' if kind == 'tank' else self.alias)
        if not entry:
            raise ValueError('%s is not in WEAPONS' % self.alias)
        self.count, self.year, body = int(count or 1), entry[0], entry[1]
        self.body = re.compile(body + r'(?<!\d)%s(?!\d)' % re.escape(size) if kind == 'tank' else body)
        fr, en = (entry[2], entry[-1]) if len(entry) > 2 else (None, self.alias)
        self.names = {'fr': self.alias if fr is None else fr, 'en': en}

    def fits(self, name):
        found = None if re.search(our.NEVER, name) or self.rack not in name else self.body.search(name)
        return bool(found) and number_in(name, found) == self.count


def number_in(name, match):
    """« 3 x Mk-82 », « 2 Mk-82 », « Mk-82 * 6 », « LD-10 x 2 »: how many of a weapon a rack holds."""
    before, after = re.search(r'(?<![\w-])(\d+) ?x? ?$', name[: match.start()]), re.match(r'(?: AAM)? [*x] (\d+)', name[match.end() :])
    return int((before or after).group(1)) if before or after else 1


def find_weapon(table, kind, station, asked):
    """The place in `weapons` of what this station takes under that name. The names that are close help to write the line."""
    offered = [(table['weapons'][i][1], i) for i in table['sets'][table['types'][kind]['stations'][station]]]
    names = {}
    for name, i in offered:
        if asked.fits(name):
            names.setdefault(name, i)
    if len(names) != 1:
        plain = lambda text: re.sub(r'[ .-]', '', text).lower()
        close = sorted(names) or sorted({name for name, _ in offered if plain(asked.alias)[:5] in plain(name)})
        raise ValueError('station %s, %s: %s; %s' % (station, asked.alias, 'several' if names else 'nothing', close[:8]))
    return next(iter(names.values()))


def problems(table, info, chosen):
    """What the rules of DCS say against these weapons together."""
    holds = lambda station, place: station in chosen and (place is None or chosen[station] in table['sets'][place])
    for a, of, b, to in info.get('excludes', []):
        if holds(a, of) and holds(b, to):
            yield '%s excludes %s' % (a, b)
    for a, of, b, to in info.get('needs', []):
        if holds(a, of) and not holds(b, to):
            yield '%s needs something else on %s' % (a, b)


def name_of(items):
    """« 4 × R-60M, 2 × R-27R, réservoir », in each language; what is only there to help is left out."""
    if not items:
        return {'fr': 'armement fixe', 'en': 'fixed weapons'}
    total = {}
    for asked, stations in items:
        key = (asked.names['fr'], asked.names['en'])
        total[key] = total.get(key, 0) + asked.count * len(stations)
    say = lambda place: ', '.join(k[place] if n == 1 else '%d × %s' % (n, k[place]) for k, n in total.items() if k[0])
    return {'fr': say(0), 'en': say(1)}


def loadout(table, aircraft, kind, line, short):
    head, _, body = line.partition('|')
    *roles, year = [word for word in head.split() if not word.startswith('mission')]
    origin = 'mission' if {'mission', 'mission:' + kind} & set(head.split()) else 'ours'
    parts = [part.strip().split(' ', 1) for part in body.split(';') if part.strip()]
    items = [(Asked(text), stations.split(',')) for stations, text in parts]
    late = [asked.alias for asked, _ in items if asked.year > int(year)]
    if late or not set(roles) <= set(ROLES):
        raise ValueError('not in service in %s: %s' % (year, late) if late else 'not a role: %s' % roles)
    info, chosen = table['types'][kind], {}
    for asked, stations in items:
        for station in stations:
            if station not in info['stations'] or station in chosen:
                raise ValueError('station %s: %s' % (station, 'twice' if station in chosen else 'not one of %s' % list(info['stations'])))
            chosen[station] = find_weapon(table, kind, station, asked)
            clsid, own = table['weapons'][chosen[station]][0], [asked.count, asked.names['fr'], asked.names['en']]
            if short.setdefault(clsid, own) != own:
                raise ValueError('%s: two short names, %s and %s' % (clsid, short[clsid], own))
    clashes = sorted(set(problems(table, info, chosen)))
    if clashes:
        raise ValueError('; '.join(clashes))
    share = fuel_share(table, info, aircraft[kind]['fuelKg'], chosen)
    return {
        'id': '%s-%s' % (roles[0], year),
        'roles': roles,
        'from': int(year),
        'name': name_of(items),
        'pylons': {n: table['weapons'][chosen[n]][0] for n in sorted(chosen, key=int)},
        **({'fuelShare': share} if share < 1 else {}),
        'origin': origin,
    }


def fuel_share(table, info, fuel, chosen):
    """The share of the internal fuel that keeps the take-off under the maximum of the aircraft, by steps of 5 %."""
    if 'maxKg' not in info:
        return 1
    weights = [table['weapons'][i][2] for i in chosen.values()]
    if None in weights:
        raise ValueError('a weapon without a known mass')
    room = info['maxKg'] - info['emptyKg'] - info['roundsKg'] - sum(weights)
    share = min(1, int(room / fuel / FUEL_STEP + 1e-9) * FUEL_STEP)
    if share < LEAST_FUEL:
        raise ValueError('too heavy: %d kg for the fuel, which weighs %d kg' % (room, fuel))
    return round(share, 2)


def loadouts(table, aircraft):
    types, short, wrong, kinds = {}, {}, [], []
    idle = [alias for alias in our.WEAPONS if alias != 'tank' and not re.search(r'[\dx ]%s(?=[;@\n])' % re.escape(alias), our.LOADOUTS)]
    if idle:
        wrong.append('WEAPONS that no loadout takes: %s' % idle)
    for line in our.LOADOUTS.splitlines():
        if not line.strip():
            continue
        if '|' not in line:
            kinds = [name.strip() for name in line.split(',')]
            wrong += ['%s: not a type with stations' % kind for kind in kinds if kind not in table['types']]
            continue
        for kind in (k for k in kinds if k in table['types']):
            try:
                types.setdefault(kind, []).append(loadout(table, aircraft, kind, line, short))
            except ValueError as error:
                wrong.append('%s, %s: %s' % (kind, line.partition('|')[0].strip(), error))
    for kind, made in types.items():
        ids = [m['id'] for m in made]
        wrong += ['%s: two loadouts are called %s' % (kind, i) for i in sorted(set(ids)) if ids.count(i) > 1]
    if wrong:
        sys.exit('our_loadouts.py:\n  ' + '\n  '.join(wrong))
    return {
        'note': 'What a flight takes for a role, from a year on: ours, checked against pylons.json. pylons: the CLSID by station. '
        'fuelShare: the share of the internal fuel, when a full tank would be too heavy. origin: ours, or mission when the same weapons '
        'were read in a mission saved by the DCS editor. unarmed: the types that carry no weapon. short: by CLSID, how many and of what, '
        'in French and in English, as in the names of the loadouts (empty: what is only there to help).',
        'unarmed': [name.strip() for name in our.UNARMED.split(',')],
        'short': dict(sorted(short.items())),
        'types': dict(sorted(types.items())),
    }


def text_of(table):
    """One line per entry of the biggest lists: a change shows as a change of a few lines."""
    flat = lambda value: json.dumps(value, ensure_ascii=False, separators=(',', ':'))

    def lines(value, depth):
        if not depth or not value or not isinstance(value, (dict, list)):
            return flat(value)
        if isinstance(value, list):
            return '[\n%s\n]' % ',\n'.join(lines(v, depth - 1) for v in value)
        return '{\n%s\n}' % ',\n'.join('%s:%s' % (flat(k), lines(v, depth - 1)) for k, v in value.items())

    return '{\n%s\n}\n' % ',\n'.join('%s:%s' % (flat(k), lines(v, 2 if k == 'types' else 1)) for k, v in table.items())


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--mission-tools', type=Path, required=True)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    aircraft = read(TABLES / 'aircraft.json')['types']
    table = pylons(args.mission_tools, aircraft)
    stale = []
    for name, content in (('pylons', table), ('loadouts', loadouts(table, aircraft))):
        path, text = TABLES / (name + '.json'), text_of(content)
        if args.check:
            stale += [] if path.exists() and path.read_text(encoding='utf-8') == text else [path.name]
        else:
            path.write_text(text, encoding='utf-8')
            print('%-14s %7d bytes' % (path.name, len(text.encode())))
    if stale:
        sys.exit('not up to date: ' + ', '.join(stale))


if __name__ == '__main__':
    main()
