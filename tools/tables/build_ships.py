"""Makes data/tables/ships.json: the ships of DCS, their hull, their deck, their beacons, and who has them.

    python3 -B tools/tables/build_ships.py --pydcs FOLDER

What DCS says (the types, how many aircraft, the places of the deck, the range of the weapons, the countries) is read in pydcs (LGPL); the
names, the families, the years, the sizes and the speeds are ours, rounded from public figures. pydcs does not say which aircraft goes on
which deck: DECKS is ours, from the game.
"""
import argparse
import json
import sys
from pathlib import Path

TABLES = Path(__file__).resolve().parents[2] / 'data' / 'tables'

NOTE = (
    'Types, aircraft carried, places of the deck, ranges and countries from pydcs. Names, years of service, sizes (length, width, '
    'metres) and speeds are ours, rounded from public figures. deck: catapult, arrested, ramp, flat or pad; decks: the planes that DCS '
    'lets on each, a helicopter goes on all of them. beacons: ours, by the number of the hull; DCS gives none by itself.'
)

# type: family, French, English, first year, last year (None: still there in 2020), length and width in metres, top speed in km/h
SHIPS = {
    'VINSON': ('aircraftCarrier', 'CVN-70 Carl Vinson', 'CVN-70 Carl Vinson', 1982, None, 333, 77, 56),
    'CVN_71': ('aircraftCarrier', 'CVN-71 Theodore Roosevelt', 'CVN-71 Theodore Roosevelt', 1986, None, 333, 77, 56),
    'CVN_72': ('aircraftCarrier', 'CVN-72 Abraham Lincoln', 'CVN-72 Abraham Lincoln', 1989, None, 333, 77, 56),
    'CVN_73': ('aircraftCarrier', 'CVN-73 George Washington', 'CVN-73 George Washington', 1992, None, 333, 77, 56),
    'Stennis': ('aircraftCarrier', 'CVN-74 John C. Stennis', 'CVN-74 John C. Stennis', 1995, None, 333, 77, 56),
    'CVN_75': ('aircraftCarrier', 'CVN-75 Harry S. Truman', 'CVN-75 Harry S. Truman', 1998, None, 333, 77, 56),
    'Forrestal': ('aircraftCarrier', 'CV-59 Forrestal', 'CV-59 Forrestal', 1955, 1993, 326, 77, 61),
    'Essex': ('aircraftCarrier', 'Porte-avions classe Essex', 'Essex-class carrier', 1942, 1976, 266, 45, 61),
    'KUZNECOW': ('aircraftCarrier', 'Amiral Kouznetsov', 'Admiral Kuznetsov', 1991, None, 305, 72, 54),
    'CV_1143_5': ('aircraftCarrier', 'Amiral Kouznetsov (2017)', 'Admiral Kuznetsov (2017)', 1991, None, 305, 72, 54),
    'ara_vdm': ('aircraftCarrier', 'ARA Veinticinco de Mayo', 'ARA Veinticinco de Mayo', 1969, 1997, 211, 42, 44),
    'hms_invincible': ('aircraftCarrier', 'HMS Invincible', 'HMS Invincible', 1980, 2005, 206, 36, 52),
    'LHA_Tarawa': ('amphibious', 'LHA-1 Tarawa', 'LHA-1 Tarawa', 1976, 2015, 250, 40, 44),
    'Type_071': ('amphibious', 'Transport amphibie type 071', 'Type 071 amphibious transport dock', 2007, None, 210, 28, 46),
    'BDK-775': ('amphibious', 'Navire de débarquement Ropucha', 'Ropucha landing ship', 1975, None, 113, 15, 33),
    'LST_Mk2': ('amphibious', 'Navire de débarquement LST Mk 2', 'LST Mk 2 landing ship', 1942, 1975, 100, 15, 22),
    'USS_Samuel_Chase': ('amphibious', 'USS Samuel Chase', 'USS Samuel Chase', 1942, 1970, 149, 21, 34),
    'Higgins_boat': ('amphibious', 'Péniche LCVP Higgins', 'LCVP Higgins boat', 1942, 1975, 11, 3, 17),
    'TICONDEROG': ('cruiser', 'Croiseur Ticonderoga', 'Ticonderoga cruiser', 1983, None, 173, 17, 60),
    'MOSCOW': ('cruiser', 'Croiseur Moskva', 'Moskva cruiser', 1983, 2022, 186, 21, 59),
    'PIOTR': ('cruiser', 'Croiseur Pierre le Grand', 'Pyotr Velikiy battlecruiser', 1998, None, 252, 28, 59),
    'USS_Arleigh_Burke_IIa': ('destroyer', 'Destroyer Arleigh Burke IIA', 'Arleigh Burke IIA destroyer', 2000, None, 155, 20, 57),
    'Type_052B': ('destroyer', 'Destroyer type 052B', 'Type 052B destroyer', 2004, None, 155, 17, 54),
    'Type_052C': ('destroyer', 'Destroyer type 052C', 'Type 052C destroyer', 2004, None, 155, 17, 54),
    'PERRY': ('frigate', 'Frégate Oliver Hazard Perry', 'Oliver Hazard Perry frigate', 1977, None, 138, 14, 54),
    'NEUSTRASH': ('frigate', 'Frégate Neustrachimy', 'Neustrashimy frigate', 1993, None, 129, 16, 56),
    'REZKY': ('frigate', 'Frégate Rezki (Krivak)', 'Rezky frigate (Krivak)', 1970, None, 123, 14, 59),
    'Type_054A': ('frigate', 'Frégate type 054A', 'Type 054A frigate', 2008, None, 134, 16, 50),
    'leander-gun-achilles': ('frigate', 'Frégate Leander HMS Achilles', 'Leander frigate HMS Achilles', 1970, 1990, 113, 13, 52),
    'leander-gun-andromeda': ('frigate', 'Frégate Leander HMS Andromeda', 'Leander frigate HMS Andromeda', 1968, 1993, 113, 13, 52),
    'leander-gun-ariadne': ('frigate', 'Frégate Leander HMS Ariadne', 'Leander frigate HMS Ariadne', 1973, 1992, 113, 13, 52),
    'leander-gun-condell': ('frigate', 'Frégate Leander Condell', 'Leander frigate Condell', 1973, 2007, 113, 13, 52),
    'leander-gun-lynch': ('frigate', 'Frégate Leander Lynch', 'Leander frigate Lynch', 1974, 2007, 113, 13, 52),
    'ALBATROS': ('corvette', 'Corvette Grisha', 'Grisha corvette', 1970, None, 71, 10, 63),
    'MOLNIYA': ('corvette', 'Corvette Molnia (Tarantul)', 'Molniya corvette (Tarantul)', 1979, None, 56, 10, 78),
    'CHAP_Project22160': ('corvette', 'Patrouilleur projet 22160', 'Project 22160 patrol ship', 2018, None, 94, 14, 46),
    'CHAP_Project22160_TorM2KM': ('corvette', 'Patrouilleur projet 22160 (Tor)', 'Project 22160 patrol ship (Tor)', 2018, None, 94, 14, 46),
    'CastleClass_01': ('patrol', 'Patrouilleur classe Castle', 'Castle-class patrol vessel', 1982, 2010, 81, 11, 37),
    'La_Combattante_II': ('patrol', 'Vedette La Combattante II', 'La Combattante II fast attack craft', 1968, None, 47, 7, 67),
    'speedboat': ('patrol', 'Vedette rapide armée', 'Armed speedboat', 1950, None, 9, 3, 74),
    'Type_021_1': ('patrol', 'Vedette type 021 (Osa)', 'Type 021 missile boat (Osa)', 1960, None, 39, 8, 65),
    'Schnellboot_type_S130': ('patrol', 'Vedette S-Boot S130', 'S130 Schnellboot', 1943, 1965, 35, 5, 80),
    'KILO': ('submarine', 'Sous-marin Kilo', 'Kilo submarine', 1980, None, 74, 10, 20),
    'IMPROVED_KILO': ('submarine', 'Sous-marin Kilo amélioré', 'Improved Kilo submarine', 1997, None, 74, 10, 20),
    'SOM': ('submarine', 'Sous-marin Tango', 'Tango submarine', 1972, 2016, 91, 9, 24),
    'santafe': ('submarine', 'Sous-marin ARA Santa Fe', 'ARA Santa Fe submarine', 1971, 1982, 95, 8, 37),
    'Type_093': ('submarine', 'Sous-marin type 093', 'Type 093 submarine', 2006, None, 110, 11, 37),
    'Uboat_VIIC': ('submarine', 'Sous-marin U-Boot VIIC', 'Type VIIC U-boat', 1940, 1970, 67, 6, 33),
    'ELNYA': ('merchant', 'Pétrolier Elnya', 'Elnya tanker', 1968, None, 104, 15, 31),
    'Dry-cargo ship-1': ('merchant', 'Cargo Yakushev', 'Yakushev cargo ship', 1970, None, 113, 16, 28),
    'Dry-cargo ship-2': ('merchant', 'Cargo Ivanov', 'Ivanov cargo ship', 1960, None, 113, 16, 28),
    'HandyWind': ('merchant', 'Vraquier Handy Wind', 'Handy Wind bulk carrier', 1980, None, 180, 30, 26),
    'Seawise_Giant': ('merchant', 'Superpétrolier Seawise Giant', 'Seawise Giant supertanker', 1979, 2009, 458, 69, 30),
    'atconveyor': ('merchant', 'Atlantic Conveyor', 'Atlantic Conveyor', 1970, 1982, 212, 28, 43),
    'Ship_Tilde_Supply': ('auxiliary', 'Ravitailleur classe Tide', 'Tide-class supply ship', 1963, None, 201, 29, 44),
    'ZWEZDNY': ('auxiliary', 'Vedette civile Zvezdny', 'Zvezdny civil boat', 1970, None, 27, 6, 37),
    'HarborTug': ('auxiliary', 'Remorqueur de port', 'Harbour tug', 1960, None, 30, 9, 22),
}

# what an aircraft finds under it; a ship that takes helicopters and is not here has a pad
DECK_OF = {
    'catapult': ['VINSON', 'CVN_71', 'CVN_72', 'CVN_73', 'Stennis', 'CVN_75', 'Forrestal', 'ara_vdm'],
    'arrested': ['Essex'],
    'ramp': ['KUZNECOW', 'CV_1143_5'],
    'flat': ['LHA_Tarawa', 'hms_invincible', 'atconveyor'],
}
JUMP = ['AV8BNA']
DECKS = {
    'catapult': ['F-14A-135-GR', 'F-14A-135-GR-Early', 'F-14A-95-GR', 'F-14B', 'F-14BU', 'F/A-18A', 'F/A-18C', 'FA-18C_hornet', 'S-3B',
                 'S-3B Tanker', 'E-2C', 'A6E', *JUMP],
    'arrested': ['F4U-1D', 'F4U-1D_CW', *JUMP],
    'ramp': ['Su-33', *JUMP],
    'flat': JUMP,
    'pad': [],
}

# channel and callsign of the TACAN, channel of the ICLS, Link 4 and tower in MHz
TOWER_MHZ = {
    'VINSON': 127.5, 'CVN_71': 305, 'CVN_72': 306, 'CVN_73': 307, 'Stennis': 308, 'CVN_75': 309, 'Forrestal': 304, 'LHA_Tarawa': 264.4,
}
BEACONS = {
    'VINSON': {'tacan': [70, 'X', 'VSN'], 'icls': 5},
    'CVN_71': {'tacan': [71, 'X', 'RSV'], 'icls': 11, 'link4Mhz': 331, 'acls': True},
    'CVN_72': {'tacan': [72, 'X', 'LCN'], 'icls': 12, 'link4Mhz': 332, 'acls': True},
    'CVN_73': {'tacan': [73, 'X', 'WSH'], 'icls': 13, 'link4Mhz': 333, 'acls': True},
    'Stennis': {'tacan': [74, 'X', 'STN'], 'icls': 1, 'link4Mhz': 336, 'acls': True},
    'CVN_75': {'tacan': [75, 'X', 'TRU'], 'icls': 15, 'link4Mhz': 335, 'acls': True},
    'Forrestal': {'tacan': [59, 'X', 'FID'], 'icls': 9, 'link4Mhz': 329, 'acls': True},
    'LHA_Tarawa': {'tacan': [65, 'X', 'TAR'], 'icls': 6},
}

# the helicopters that guard a deck, the usual one first, and the first year of each
RESCUE = {'UH-60A': 1979, 'SH-60B': 1984, 'UH-1H': 1959, 'Ka-27': 1982, 'Mi-8MT': 1967}


def of_type(kind):
    """What the table says of a ship: ours, and what DCS says of it in pydcs."""
    family, french, english, first, last, length, width, speed = SHIPS[kind.id]
    planes, helicopters = getattr(kind, 'plane_num', 0), getattr(kind, 'helicopter_num', 0)
    said = {'family': family, 'name': {'fr': french, 'en': english}, 'years': [first, last], 'sizeM': [length, width], 'maxKmh': speed}
    if kind.threat_range:
        said['rangeM'] = kind.threat_range
    if planes or helicopters:
        deck = next((name for name, types in DECK_OF.items() if kind.id in types), 'pad')
        said.update(deck=deck, places=kind.parking, planes=planes, helicopters=helicopters)
    if kind.id in TOWER_MHZ:
        said['frequencyMhz'] = TOWER_MHZ[kind.id]
    if kind.id in BEACONS:
        said['beacons'] = BEACONS[kind.id]
    return said


def ships_table(pydcs):
    """The whole table. A ship that only one of the two lists has stops it, and so does a plane that our tables do not know."""
    sys.path.insert(0, str(pydcs))
    from dcs import countries, ships
    known = {kind.id: kind for kind in ships.ship_map.values()}
    if set(known) != set(SHIPS):
        raise SystemExit(f'ships that are not in both lists: {sorted(set(known) ^ set(SHIPS))}')
    aircraft = json.loads((TABLES / 'aircraft.json').read_text(encoding='utf-8'))['types']
    strange = sorted({plane for planes in DECKS.values() for plane in planes} - set(aircraft))
    if strange:
        raise SystemExit(f'planes that aircraft.json does not have: {strange}')
    names = sorted(SHIPS)
    ours = json.loads((TABLES / 'countries.json').read_text(encoding='utf-8'))['countries']
    owned = {}
    for country in countries.country_dict.values():
        theirs = getattr(country, 'Ship', None)
        kinds = {getattr(theirs, name).id for name in dir(theirs) if not name.startswith('_')} if theirs else set()
        if country.name in ours:
            owned[country.name] = [i for i, name in enumerate(names) if name in kinds]
    missing = sorted(set(ours) - set(owned))
    print(f'{len(names)} ships, {len(owned)} countries; not in pydcs: {", ".join(missing) or "none"}')
    types = {name: of_type(known[name]) for name in names}
    return {'note': NOTE, 'decks': DECKS, 'rescue': RESCUE, 'types': types, 'countries': dict(sorted(owned.items()))}


def text_of(table):
    """One line for each ship and each country: a change then shows in the diff."""
    parts = []
    for key, value in table.items():
        if key in ('types', 'countries'):
            lines = ',\n'.join(f'{json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}' for k, v in value.items())
            parts.append(f'"{key}": {{\n{lines}\n}}')
        else:
            parts.append(f'"{key}": {json.dumps(value, ensure_ascii=False)}')
    return '{\n' + ',\n'.join(parts) + '\n}\n'


def main():
    """Reads the command line and writes the table."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--pydcs', type=Path, required=True, help='the folder that holds the package `dcs`')
    asked = parser.parse_args()
    (TABLES / 'ships.json').write_text(text_of(ships_table(asked.pydcs)), encoding='utf-8')


if __name__ == '__main__':
    main()
