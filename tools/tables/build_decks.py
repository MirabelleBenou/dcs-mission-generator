"""Makes data/tables/decks.json: the plan of the decks, the places of the aircraft on them, and what DCS put there when it was tried.

    python3 -B tools/tables/build_decks.py --charts FILE

FILE is `downloads/ships/decks.json` of DCS Airfield Charts (format `dcs-decks-v1`): outlines and places, in metres from the point of the
ship. ORDER is ours too: the places of each sort in the order in which DCS was seen to fill them. TRIED is ours: how many aircraft of a
type stood on a ship, or taxied on it, of so many that a mission had put there. The others stayed where they were in the world while the
ship sailed on. Read in DCS World 2.9.32.30490 on 31 December 2026, in one session.
"""
import argparse
import json
from pathlib import Path

TABLES = Path(__file__).resolve().parents[2] / 'data' / 'tables'
FORMAT = 'dcs-decks-v1'

NOTE = (
    'plans: from DCS Airfield Charts, metres from the point of the ship: ahead, then to starboard. helicopter, plane: name of the place, '
    'ahead, starboard, the number that a mission writes (null: DCS puts there, in this order, those that have none), and the heading of a '
    'plane. tried: by ship and by type, how many DCS put on the deck, of how many that a mission asked for; a type that is not there was '
    'not tried. order: by ship and by sort, the places in the order in which DCS was seen to fill them; past the last one nobody saw where '
    'an aircraft goes.'
)

NIMITZ = ['Stennis', 'CVN_71', 'CVN_72', 'CVN_73', 'CVN_75']
PADS = [
    'PERRY', 'TICONDEROG', 'USS_Arleigh_Burke_IIa', 'MOSCOW', 'PIOTR', 'NEUSTRASH', 'CHAP_Project22160', 'CastleClass_01', 'Type_052B',
    'Type_052C', 'Type_054A', 'leander-gun-achilles', 'leander-gun-andromeda', 'leander-gun-ariadne', 'leander-gun-condell',
    'leander-gun-lynch', 'HandyWind', 'Seawise_Giant', 'Ship_Tilde_Supply',
]
TRIED = {
    **{ship: {'Mi-24P': [6, 6], 'FA-18C_hornet': [6, 6]} for ship in NIMITZ},
    'VINSON': {'Mi-24P': [4, 6], 'FA-18C_hornet': [4, 6]},
    'Forrestal': {'Mi-24P': [6, 6], 'F-14A-135-GR': [6, 6]},
    'Essex': {'Mi-24P': [0, 34], 'F4U-1D': [16, 34]},
    'KUZNECOW': {'Mi-24P': [5, 5], 'Su-33': [3, 5]},
    'CV_1143_5': {'Mi-24P': [5, 5], 'Su-33': [4, 5]},
    'ara_vdm': {'Mi-24P': [6, 10], 'S-3B': [8, 10]},
    'hms_invincible': {'Mi-24P': [6, 6], 'AV8BNA': [4, 6]},
    'LHA_Tarawa': {'Mi-24P': [6, 6], 'AV8BNA': [4, 6]},
    'atconveyor': {'Mi-24P': [1, 9], 'AV8BNA': [5, 9]},
    'Type_071': {'Mi-24P': [0, 4]},
    **{ship: {'Mi-24P': [0, 2]} for ship in PADS},
}


def seen(helicopters, *planes):
    """The places seen taken: the first helicopter places, and those of the planes by their numbers, in turn."""
    return {'helicopter': [f'H{i}' for i in range(1, helicopters + 1)], 'plane': [f'A{i}' for i in planes]}


# Read on 31 December 2026 with one type of each sort on each ship; the fifth and sixth planes of a Nimitz were seen twice on the Stennis.
ORDER = {
    **{ship: seen(6, 1, 2, 3, 4, 20, 19) for ship in NIMITZ},
    'Forrestal': seen(6, 1, 2, 3, 4, 6, 5),
    'LHA_Tarawa': seen(6, 1, 2, 3, 4),
    'hms_invincible': seen(6, 1, 2, 3, 4),
    'KUZNECOW': seen(5, 1, 2, 3),
    'CV_1143_5': seen(5, 1, 2, 3, 15),
    'Essex': seen(0, *range(1, 17)),
    'ara_vdm': seen(6, *range(1, 9)),
    'atconveyor': seen(1, 1, 2, 3, 4),
    'Type_071': seen(0),
}


def plan(deck):
    """The plan of a deck as the page draws it."""
    def place(spot, *more):
        return [spot['spot'], spot['ahead'], spot['starboard'], spot['mission_number'], *more]

    said = {'types': deck['dcs_types'], 'outline': deck['outline'], 'island': deck['island'], 'lifts': deck['lifts'],
            'labels': [[label['text'], label['at'], label['anchor']] for label in deck['labels']],
            'lines': [[line['kind'], line['points']] for line in deck['lines']], 'pads': deck['pads'],
            'helicopter': [place(spot) for spot in deck['helicopter_spots']],
            'plane': [place(spot, spot['heading']) for spot in deck['aircraft_spots']]
            + [[f'A{i}', ahead, starboard, None] for i, (ahead, starboard) in enumerate(deck['other_aircraft_spots'],
                                                                                        len(deck['aircraft_spots']) + 1)]}
    if 'runway' in deck:
        said['runway'] = deck['runway']['polygon']
    return said


def main():
    """Reads the plans, checks them against the ships that we know, and writes the table."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--charts', type=Path, required=True, help='decks.json of DCS Airfield Charts')
    charts = json.loads(parser.parse_args().charts.read_text(encoding='utf-8'))
    if charts['format'] != FORMAT:
        raise SystemExit(f'not a file {FORMAT}: {charts["format"]}')
    ships = json.loads((TABLES / 'ships.json').read_text(encoding='utf-8'))['types']
    unknown = {name for deck in charts['decks'] for name in deck['dcs_types']}.union(TRIED) - set(ships)
    if unknown:
        raise SystemExit(f'ships that we do not know: {sorted(unknown)}')
    untold = {name for name, ship in ships.items() if 'deck' in ship} - set(TRIED)
    if untold:
        raise SystemExit(f'decks that nobody tried: {sorted(untold)}')
    unordered = {name for deck in charts['decks'] for name in deck['dcs_types']} - set(ORDER)
    if unordered:
        raise SystemExit(f'plans without the order of their places: {sorted(unordered)}')
    order = ',\n'.join(f'{json.dumps(ship)}:{json.dumps(sorts, separators=(",", ":"))}'
                       for ship, sorts in ORDER.items())
    rows = ',\n'.join(json.dumps(plan(deck), separators=(',', ':')) for deck in charts['decks'])
    tried = ',\n'.join(f'{json.dumps(ship)}:{json.dumps(types, separators=(",", ":"))}' for ship, types in TRIED.items())
    text = (f'{{\n"note": {json.dumps(NOTE)},\n"source": {json.dumps(charts["source"])},\n"plans": [\n{rows}\n],\n'
            f'"tried": {{\n{tried}\n}},\n"order": {{\n{order}\n}}\n}}\n')
    (TABLES / 'decks.json').write_text(text, encoding='utf-8')
    print(f'decks.json: {len(charts["decks"])} plans, {len(TRIED)} ships tried, {len(text)} bytes')


if __name__ == '__main__':
    main()
