"""The livery that an aircraft wears when nobody chose one, by country: a rule, and what we chose where the rule is wrong.

Without a livery in the mission, the DCS editor gives the first of the list that it offers to the country, and it offers them all to the
joint task forces: a blue Mi-24P leaves in the colours of Azerbaijan.
"""

import re

# What names a country in the name of a livery, beside the name of the country itself.
WORDS = {
    'USA': 'USAF|US ARMY|US Army|US Navy|US NAVY|US Marines|United States|USN|USMC|ANG|AFB|V[FA]-?\\d+|VMA|_US',
    'SUN': 'Soviet|VVS|Red Army',
    'RUS': 'Russian|RF Air Force|VVS|VKS',
    'AUSAF': 'Aggressor|AGGRESSOR|OPFOR',
    'SYR': 'Syrian|SyAAF|SyAF|SYR',
    'IRQ': 'Iraqi|IQAF|IQAA|IrAF',
    'IRN': 'Iranian|IRIAF|IIAF|IRGC|IR AFAGIR',
    'ISR': 'Israeli|IDF|IAF Kurnass|IAF-Kurnass|IAF_\\d+',
    'EGY': 'Egyptian|EAF',
    'UK': 'RAF|Royal Air Force|Royal Navy|UK Army|_UK',
    'FRA': 'French|FR ALAT|AdA|Arm[eé]e de',
    'GER': 'German|Luftwaffe|luftwaffe|GER',
    'GDR': 'Germany East|East Germany|DDR|NVA',
    'POL': 'Polish',
    'CZE': 'Czech|Czechoslovakia',
    'HUN': 'Hungarian|HuAF',
    'BGR': 'Bulgarian',
    'ROU': 'Romanian',
    'CUB': 'Cuban',
    'VNM': 'Vietnamese|VPAF',
    'PRK': 'DPRK|KPAF',
    'CHN': 'Chinese|PLAAF|PLAN|PLAAA|PLA',
    'LBY': 'Libyan',
    'SRB': 'Serbian|SRB',
    'YUG': 'Yugoslav|YUG',
    'CAN': 'Canadian|RCAF',
    'AUS': 'Australian|RAAF|AUS',
    'NETH': 'Netherlands|Dutch|RNLAF|_NL',
    'BEL': 'Belgian',
    'NOR': 'Norwegian|RNoAF',
    'DEN': 'Danish|RDAF',
    'ITA': 'Italian|Marina Militare',
    'SPN': 'Spanish|ALA',
    'GRC': 'Greek|Hellenic|HAF',
    'TUR': 'Turkish|Eskisehir',
    'JPN': 'Japanese|JASDF',
    'KOR': 'ROKAF',
    'SWE': 'Swedish|SWE',
    'FIN': 'Finnish',
    'SUI': 'Swiss',
    'UKR': 'Ukrainian',
    'GRG': 'Georgian',
    'DZA': 'Algerian',
    'MAR': 'Moroccan',
    'JOR': 'Jordanian',
    'PAK': 'Pakistani|PAF',
    'LBN': 'Lebanese|LEB',
    'CYP': 'CYP',
    'INS': 'Insurgent',
    'RSA': 'SAAF',
}
# Not in our tables of countries, and named by liveries.
OTHERS = 'Azerbaijan|Afghanistan|Angola|Northeria|Southeria|Brasil|Nigeria|New Zealand|Singapore'
PLAIN = re.compile('standard|default|generic', re.I)
ODD = re.compile(
    r'fictional|aggressor|civil|medical|demo\b|\btest|captured|display|jet team|annivers|tiger|\bvip|police|coast guard|company|aeroflot'
    r'|\bun\b|special|prototype|gazprom|utair|ambulance|parade|red flag|nasa',
    re.I,
)
# The two wore the same colours, whatever the name says.
SAME = {'SUN': 'RUS', 'RUS': 'SUN'}

# What we chose, by type and country, where the rule gives another.
CHOSEN = {
    'Mi-24P': {'SUN': 'AF USSR', 'RUS': 'Russian Air Force'},
    'Mi-8MT': {'SUN': 'Russia_Army_Weather', 'RUS': 'Russia_VVS_Standard'},
    'F-16C_50': {'USA': 'default'},
    'AJS37': {'SWE': 'F7 Skaraborg'},
    'E-2C': {'USA': 'VAW-125 Tigertails'},
    'JF-17': {'*': 'PAF Black Spiders (default)', 'PAK': 'PAF Black Spiders (default)'},
    'SA342L': {'FRA': 'FR ALAT CE 1985', 'UK': 'UK Army GB'},
    'SA342M': {'FRA': 'FR ALAT CE 1985', 'UK': 'UK Army GB'},
    'SA342Minigun': {'FRA': 'FR ALAT CE 1985', 'UK': 'UK Army GB'},
}


def named(text, codes):
    """The countries that a name names. A type of the American forces often names the place of its base: then it is American."""
    word = lambda pattern: re.search(r'(?<![A-Za-z])(?:%s)(?![a-z])' % pattern, text)
    said = {code for code, name in codes.items() if word('|'.join(filter(None, [re.escape(name), WORDS.get(code)])))}
    if 'USA' in said and 'AUSAF' not in said:
        return {'USA'}
    return said or ({'?'} if word(OTHERS) else set())


def best(entries, code):
    """The place in the list of the livery for a country, or None. The plain ones first, then the order of the game."""
    scores = []
    for place, (name, shown, only, said) in enumerate(entries):
        his = said & {code, SAME.get(code)}
        if only and code not in only or said and not his and not only:
            continue
        odd, plain = ODD.search(name + ' ' + shown), PLAIN.search(name + ' ' + shown)
        if not only and (odd or not said and not plain):
            continue
        # offered to him and named after another; named after nobody and offered to all: better than nothing
        rank = 1 if said and not his else 2 if not only and not said else 0
        scores.append((rank + 3 * bool(odd), not plain, place))
    return min(scores) if scores else None


def defaults(table, codes, sides):
    """By type: { country: place in the list }. `*`: for a country without any; BLUE and RED: for the joint task forces and as a last
    resort."""
    result, of_side = {}, {side: [c for era in sides.values() for c in era[side]] for side in ('blue', 'red')}
    code_of = {name: code for code, name in codes.items()}
    for name, liveries in table.items():
        entries = []
        for livery in liveries:
            key, shown, only = ((livery if isinstance(livery, list) else [livery]) + ['', ''])[:3]
            text = '%s %s' % (key.replace('_', ' ' if not re.search('_(US|UK|NL)$', key) else '_'), shown.replace('_', ' '))
            entries.append((key, shown, only.split(), named(text, codes)))
        own = {}
        for code in codes:
            found, chosen = best(entries, code), CHOSEN.get(name, {}).get(code)
            if chosen:
                own[code] = (0, [e[0] for e in entries].index(chosen))
            elif found and code not in ('BLUE', 'RED'):
                own[code] = (found[0], found[2])
        for code, other in SAME.items():
            if code not in own and other in own:
                own[code] = own[other]
        plain = [place for place, (key, shown, only, said) in enumerate(entries) if not only and not said and PLAIN.search(key + shown)]
        picks = {code: place for code, (rank, place) in own.items() if rank not in (2, 5)}
        for side, code in (('blue', 'BLUE'), ('red', 'RED')):
            stand_ins = [own[code_of[c]] for c in of_side[side] if own.get(code_of.get(c), (9,))[0] == 0]
            if stand_ins:
                picks[code] = stand_ins[0][1]
        for_all = CHOSEN.get(name, {}).get('*')
        if for_all or plain:
            picks['*'] = [e[0] for e in entries].index(for_all) if for_all else plain[0]
        elif not {'BLUE', 'RED'} & set(picks):
            picks['*'] = next((i for i, (key, shown, *_) in enumerate(entries) if not ODD.search(key + ' ' + shown)), 0)
        result[name] = picks
    return result
