"""The loadouts of data/tables/loadouts.json, in our words: what each aircraft takes for a role, from which year on.

build_loadouts.py finds the weapons in the tables of DCS Mission Tools, station by station, and refuses a line that the DCS editor would
not take: a station that is not there, a weapon it does not carry, two weapons that exclude each other, a take-off too heavy, a weapon
that is not yet in service.
"""

# Never on a loadout: training rounds, smoke, flares, racks and tanks that are empty.
NEVER = (r'Special Weapons Adapter|BDU|CAP-9|Captive|CATM|INERT|Practice|\bTP\b|TP-SM|\bWP\b|\bSM\b|\bILL?\b|'
         r'Smoke|SMOKE|MPP|[Ee]mpty|Mk ?(1|5|61),|FFAR,? Mk ?1,|Fast/Smart|Ripple')

# alias: (year, how DCS names it, our name in French, our name in English). A name that is not given is the alias; '' keeps the thing out
# of the name of the loadout. The year is the first one in which the weapon can stand for its family: that of the model itself when DCS
# has an older one, that of the family when it has none (HOT-3 for HOT, AGM-114K for Hellfire, Hydra 70
# for the rockets of 70 mm). Assumed, and compared with the years of
# DCS Liberation (LGPL-3.0).
WEAPONS = {
    # air to air
    'AIM-9B': (1956, r'AIM-9B\b'),
    'AIM-9J': (1972, r'AIM-9J\b'),
    'AIM-9JULI': (1984, r'AIM-9JULI\b'),
    'AIM-9P': (1978, r'AIM-9P\b'),
    'AIM-9P5': (1980, r'AIM-9P5\b'),
    'AIM-9L': (1977, r'AIM-9L\b'),
    'AIM-9M': (1982, r'AIM-9M\b'),
    'AIM-9X': (2003, r'AIM-9X\b'),
    'Rb 24J': (1973, r'RB-24J\b'),
    'Rb 74': (1987, r'RB-74\b'),
    'AIM-7E': (1963, r'AIM-7E\b(?!-2)'),
    'AIM-7E-2': (1969, r'AIM-7E-2\b'),
    'AIM-7F': (1976, r'AIM-7F\b'),
    'AIM-7M': (1982, r'AIM-7M\b'),
    'AIM-54A': (1974, r'AIM-54A-Mk47'),
    'AIM-54C': (1986, r'AIM-54C-Mk47'),
    'AIM-120B': (1994, r'AIM-120B\b'),
    'AIM-120C': (1996, r'AIM-120C\b'),
    'S530F': (1980, r'S530F\b'),
    'S530D': (1988, r'(?:Matra )?Super 530D'),
    'Magic 1': (1975, r'R550 Magic 1'),
    'Magic 2': (1986, r'(?:R550|Matra) Magic (?:II|2)(?! /)'),
    'Mistral': (1990, r'Mistral\b'),
    'K-13': (1960, r'K-13A'),
    'R-3S': (1962, r'R-3S\b'),
    'R-3R': (1966, r'R-3R\b'),
    'R-60': (1974, r'R-60\b(?!M)'),
    'R-60M': (1982, r'R-60M\b'),
    'R-73': (1984, r'R-73\b'),
    'R-24R': (1981, r'R-24R\b'),
    'R-24T': (1981, r'R-24T\b'),
    'R-27R': (1983, r'R-27R\b'),
    'R-27T': (1983, r'R-27T\b'),
    'R-27ER': (1990, r'R-27ER\b'),
    'R-27ET': (1990, r'R-27ET\b'),
    'R-33': (1981, r'R-33\b'),
    'R-40R': (1971, r'R-40RD\b'),
    'R-40T': (1971, r'R-40TD\b'),
    'R-77': (2002, r'R-77\b'),
    'MICA RF': (1996, r'MICA RF'),
    'Stinger': (1981, r'FIM-92C?\b'),
    'PL-5E': (1999, r'PL-5EII'),
    'SD-10': (2007, r'SD-10A?'),
    # guided, against the ground
    'AGM-45A': (1965, r'AGM-45A\b'),
    'AGM-45B': (1972, r'AGM-45B\b'),
    'AGM-65B': (1975, r'AGM-65B\b'),
    'AGM-65D': (1986, r'AGM-65D\b'),
    'AGM-65F': (1991, r'AGM-65F\b'),
    'AGM-88': (1983, r'AGM-88C\b'),
    'AGM-114': (1986, r'AGM-114K\b'),
    'AGM-114L': (1998, r'AGM-114L\b'),
    'Kh-55': (1984, r'Kh-(?:555|65)\b'),
    'AKD-10': (2010, r'AKD-10'),
    'HJ-12': (2010, r'HJ-12'),
    'LD-10': (2010, r'LD-10\b'),
    'AGM-122': (1986, r'AGM-122\b'),
    'TOW': (1977, r'BGM-71D\b'),
    'HOT': (1978, r'HOT-?3\b'),
    'Rb 75': (1972, r'R[Bb]-75A?\b(?!T|B)'),
    'ALARM': (1991, r'ALARM\b'),
    '9M114 Chtourm': (1976, r'9M114 Shturm', None, '9M114 Shturm'),
    '9M120 Ataka': (1996, r'(?:Ataka )?9M120\b'),
    'Vikhr': (1992, r'9M127 Vikhr'),
    'Kh-25ML': (1981, r'Kh-25ML\b'),
    'Kh-25MP': (1981, r'Kh-25MP\b'),
    'Kh-29L': (1981, r'Kh-29L\b'),
    'Kh-29T': (1981, r'Kh-29T\b'),
    'Kh-31P': (1988, r'Kh-31P\b'),
    'Kh-58U': (1982, r'Kh-58U\b'),
    'KAB-500L': (1981, r'KAB-500LG\b'),
    'GBU-12': (1976, r'GBU-12\b'),
    'GBU-16': (1976, r'GBU-16\b'),
    'GBU-27': (1987, r'GBU-27\b'),
    'GBU-31': (2001, r'GBU-31\(V\)[12]/B(?!.*V\)3)'),
    'GBU-38': (2004, r'GBU-38\b'),
    # bombs
    'Mk 82': (1955, r'Mk-82(?= - 500lb GP Bomb LD| - 500lb GP Bombs LD| \*|$)'),
    'Mk 82 Snakeye': (1964, r'Mk-82 SnakeE?ye'),
    'Mk 82 AIR': (1980, r'Mk-82 ?AIR'),
    'Mk 83': (1955, r'Mk-83(?= - 1000lb GP Bomb LD| \*|$)'),
    'M117': (1955, r'M117\b'),
    'Rockeye': (1968, r'M[Kk]-20(?: Rockeye)?\b'),
    'AN-M64': (1943, r'AN-M64\b'),
    'SAMP 250': (1965, r'SAMP-250(?= - 250 kg GP Bomb LD| x|$)'),
    'Belouga': (1979, r'BLG-66(?: Belouga)?[ -]AC'),
    'BL-755': (1973, r'BL-755 CBU'),
    'BK 90': (1995, r'BK-90 MJ1 \('),
    'M/71': (1971, r'SB M/71 120kg GP Bomb High-drag', 'bombe M/71', 'M/71 bomb'),
    'SC 50': (1939, r'SC 50 - 50kg'),
    'SC 250': (1939, r'SC 250 Type 3 J'),
    'SC 500': (1939, r'SC 500 J'),
    'FAB-100SV': (1940, r'FAB-100SV'),
    'GP 250 lb': (1940, r'250 lb (?:GP Mk\.I$|MC Mk\.II$)', 'bombe de 250 lb', '250 lb bomb'),
    'GP 500 lb': (1940, r'500 lb (?:GP Mk\.I$|MC Short tail$|MC Mk\.II$)', 'bombe de 500 lb', '500 lb bomb'),
    '250-2': (1970, r'250-2 - 250kg GP Bombs HD'),
    'FAB-100': (1955, r'FAB-100M\b'),
    'FAB-250': (1962, r'FAB-250M-62\b'),
    'FAB-500': (1962, r'FAB-500M-62\b'),
    'OFAB-100': (1970, r'OFAB-100-120(?!-TU)'),
    'OFAB-250': (1970, r'OFAB-250-270\b'),
    # rockets and guns
    'S-5': (1968, r'(?:UB-32A?M?(?:-24)? - 32 (?:x UnGd Rkts, 57 mm S-5KO|S-5M))', 'panier de S-5', 'S-5 pod'),
    'S-5 (16)': (1962, r'UB-16(?:UM - 16 S-5M|-57UMP - 16 x UnGd Rkts, 57 mm S-5KO)', 'panier de S-5', 'S-5 pod'),
    'S-5 (8)': (1955, r'ORO-57K - S-5M x 8', 'panier de S-5', 'S-5 pod'),
    'S-8': (1984, r'B-8(?:V20A|M1) - 20 (?:x UnGd Rkts, 80 mm )?S-8KOM', 'panier de S-8', 'S-8 pod'),
    'S-13': (1983, r'B-13L - 5 ', 'panier de S-13', 'S-13 pod'),
    'Hydra 7': (1962, r'(?:LAU-68|LAU-131|M260|XM158) - 7 x UnGd Rkts, 70 mm Hydra 70 M151 HE', 'panier de roquettes', 'rocket pod'),
    'Hydra 19': (1962, r'(?:LAU-3|LAU-61|M261) - 19 x UnGd Rkts, 70 mm Hydra 70 M151 HE(?!,)', 'panier de roquettes', 'rocket pod'),
    'HVAR': (1944, r'HVAR\b(?! S)'),
    'SNEB 8': (1973, r'Telson 8 - 8 x UnGd Rkts, 68 mm SNEB Type 253', 'panier de SNEB', 'SNEB pod'),
    'RS-82': (1937, r'RS-82'),
    'RP-3': (1943, r'RP-3 60lb SAP No2'),
    'gun pod': (1973, r'DEFA-?553|ADEN GUN|GAU 12|GIAT M621 \(240x HE\)|HMP400LC|M3P200', 'nacelle canon', 'gun pod'),
    'fixed M134': (1966, r'M134 - 6 x 7.62mm MiniGun (?:left|right)(?! door)', 'M134', 'M134'),
    # pods
    'LITENING': (1999, r'AN/AAQ-28 LITENING'),
    'LANTIRN': (1990, r'AN/AAQ-14 LANTIRN TGT Pod|LANTIRN Targeting Pod'),
    'LANTIRN NAV': (1987, r'AN/AAQ-13 LANTIRN NAV POD', ''),
    'Pave Spike': (1977, r'AN/AVQ-23 Pave Spike'),
    'HTS': (1994, r'AN/ASQ-213 HTS', ''),
    'ATFLIR': (2003, r'ATFLIR'),
    'FCR': (1998, r'AN/APG-78', ''),
    'ELINT': (1981, r'L-081 Fantasmagoria', ''),
    'ALQ-131': (1977, r'ALQ-131\b', ''),
    'ALQ-184': (1987, r'ALQ-184\b(?! Long)', ''),
    'ALQ-164': (1985, r'ALQ-164', ''),
    'Eclair': (1984, r'Eclair 16 flares', ''),
    'ASO-2': (1974, r'ASO-2', ''),
    'ALE-40': (1970, r'ALE-40 Dispensers \(30 Flares \+ 60', ''),
    'WMD7': (2010, r'WMD7'),
    'BOZ': (1982, r'BOZ-107', ''),
    # 'tank' and its size, as DCS writes it: any tank whose name has this text
    'tank': (1940, r'(?=.*(?:[Tt]ank|TANK|PTB|RPL)).*', 'réservoir', 'tank'),
}

# A type or several, then a line for each loadout: its roles, the first year it is taken, where it comes from ('ours' if nothing is said;
# 'mission': the same weapons are in a mission saved by the DCS editor; 'mission:X': for the type X only), and the weapons by station.
# « 2x » before a weapon asks for the rack that holds two, « @ » for the one whose name has this text. Without a weapon: the aircraft has
# its own, which are not on a station.
LOADOUTS = """
Mi-24P, Mi-24V
strike cas 1976 | 1,6 2x9M114 Chtourm; 2,5 S-5
strike cas 1984 | 1,6 2x9M114 Chtourm; 2,5 S-8
Mi-24P
strike cas 1996 | 1,6 2x9M120 Ataka; 2,5 S-8
Mi-8MT
strike cas 1984 mission | 2,5 S-8
Mi-28N
strike cas 1996 | 1,4 8x9M120 Ataka; 2,3 S-8
Ka-50, Ka-50_3
strike cas 1992 | 1,4 6xVikhr; 2,3 S-8

MiG-15bis, MiG-15bis_FC
cap 1950 | 1,2 tank 300
strike cas 1955 | 1,2 FAB-100
MiG-19P
cap 1955 | 3,4 S-5 (8); 2,5 tank 760
cap 1960 mission | 1,6 K-13; 2,5 tank 760
strike cas 1955 | 2,5 FAB-100; 3,4 S-5 (8)
strike 1970 | 2,5 OFAB-250; 3,4 S-5 (8)
MiG-21Bis
cap 1962 | 1,2,4,5 R-3S; 3 tank 490
cap 1966 | 1,5 R-3S; 2,4 R-3R; 3 tank 490
cap 1974 mission | 1,5 R-60; 2,4 R-3R; 3 tank 490; 6 ASO-2
cap 1982 | 1,5 2xR-60M; 2,4 R-3R; 3 tank 490; 6 ASO-2
strike 1962 | 1,5 R-3S; 2,4 FAB-500; 3 tank 490
strike 1974 | 1,5 R-60; 2,4 FAB-500; 3 tank 490; 6 ASO-2
cas 1968 | 1,5 S-5 (16); 2,4 S-5; 3 tank 490
MiG-23MLD
cap 1981 | 2 R-24R; 6 R-24T; 3,5 2xR-60; 4 tank 800
cap 1983 | 2 R-24R; 6 R-24T; 3,5 2xR-60M; 4 tank 800
strike 1974 | 2,6 FAB-500; 3,5 2xR-60; 4 tank 800
cas 1974 | 2,6 S-5; 3,5 OFAB-250; 4 tank 800
MiG-25PD
cap 1971 | 1,4 R-40T; 2,3 R-40R
MiG-31
cap 1982 | 1,6 2xR-60M; 2,3,4,5 R-33
MiG-29A, MiG-29G, MiG-29S, MiG-29 Fulcrum
cap 1983 mission:MiG-29A | 1,2,6,7 R-60M; 3,5 R-27R; 4 tank 1400
cap 1988 mission:MiG-29G | 1,2,6,7 R-73; 3,5 R-27R; 4 tank 1400
strike 1983 | 1,7 R-60M; 2,3,5,6 FAB-500; 4 tank 1400
cas 1984 | 1,7 R-60M; 2,3,5,6 S-8; 4 tank 1400
MiG-29S
cap 2002 | 1,7 R-73; 2,6 R-77; 3,5 R-27ER; 4 tank 1400
Su-27, J-11A
cap 1985 | 1,2,9,10 R-73; 3,8 R-27T; 4,5,6,7 R-27R
cap 1992 | 1,2,9,10 R-73; 3,8 R-27ET; 4,5,6,7 R-27ER
strike 1985 | 1,2,9,10 R-73; 3,4,5,6,7,8 FAB-500
cas 1985 | 1,2,9,10 R-73; 3,8 S-8; 4,5,6,7 OFAB-250
J-11A
cap 2002 | 1,2,9,10 R-73; 3,8 R-27ET; 4,5,6,7 R-77
Su-33
cap 1992 | 1,2,11,12 R-73; 3,10 R-27ET; 4,5,6,7,8,9 R-27ER
strike 1985 | 1,2,11,12 R-73; 3,4,9,10 FAB-500
cas 1985 | 1,2,11,12 R-73; 3,10 S-8; 4,9 S-13
Su-30
cap 1992 | 1,2,9,10 R-73; 3,8 R-27ET; 4,5,6,7 R-27ER
cap 2002 | 1,2,9,10 R-73; 3,8 R-27ER; 4,5,6,7 R-77
strike 1992 | 1,2,9,10 R-73; 3,8 Kh-29T; 4,7 KAB-500L
sead 1992 | 1,2,9,10 R-73; 3,4,7,8 Kh-31P
Su-34
strike 1992 | 1,2,11,12 R-73; 3,10 Kh-29L; 4,9 KAB-500L
cas 1992 | 1,2,11,12 R-73; 3,4,9,10 S-13
sead 1992 | 1,2,11,12 R-73; 3,4,9,10 Kh-31P
Su-25
strike 1981 | 1,10 R-60; 2,9 FAB-250; 3,8 tank 800; 4,5,6,7 FAB-500
strike 1984 | 1,10 R-60M; 3,8 Kh-25ML; 4,7 S-8; 5,6 Kh-29L
cas 1981 | 1,10 R-60; 2,4,7,9 S-5; 3,8 tank 800; 5,6 OFAB-250
cas 1984 | 1,10 R-60M; 2,4,7,9 S-8; 3,8 tank 800; 5,6 OFAB-250
Su-25T, Su-25TM
strike cas 1992 | 1,11 R-60M; 4,8 8xVikhr; 3,9 Kh-25ML; 5,7 S-8
strike 1985 | 1,11 R-60M; 3,9 Kh-25ML; 5,7 Kh-29L; 4,8 S-8
sead 1985 | 1,11 R-60M; 3,9 Kh-25MP; 5,7 Kh-58U; 6 ELINT
Su-24M
strike 1983 | 1,8 2xR-60M; 2,3,6,7 FAB-500; 4,5 FAB-250
strike 1988 | 1,8 2xR-60M; 2,7 Kh-29L; 3,6 KAB-500L
cas 1984 | 1,8 2xR-60M; 2,7 S-8; 3,6 OFAB-250
sead 1983 | 1,8 2xR-60M; 2,7 Kh-58U; 5 ELINT
Su-17M4
strike 1981 | 2,7 R-60; 1,3,6,8 FAB-500
cas 1984 | 2,7 R-60; 1,3,6,8 S-8
sead 1982 | 2,7 R-60; 3,6 Kh-58U; 1,8 Kh-25MP
MiG-27K
strike 1981 | 3,7 R-60; 2,8 Kh-29L; 4,6 FAB-250; 5 tank 800
cas 1984 | 3,7 R-60; 2,8 S-8; 4,6 OFAB-250; 5 tank 800
sead 1981 | 3,7 R-60; 2,8 Kh-25MP; 4,6 FAB-250; 5 tank 800
Tu-22M3
strike 1970 | 3 33xOFAB-250
L-39ZA
strike 1970 | 1,2,4,5 OFAB-100
strike 1982 | 1,5 R-60M; 2,4 FAB-250
cas 1968 | 1,2,4,5 S-5 (16)
L-39C
strike 1970 | 1,3 OFAB-100
cas 1962 | 1,3 S-5 (16)

F-4E-45MC
cap 1965 | 2,4,10,12 AIM-9B; 5,6,8,9 AIM-7E; 1,13 tank 370
cap 1972 | 2,4,10,12 AIM-9J; 5,6,8,9 AIM-7E-2; 1,13 tank 370; 14 ALE-40
cap 1977 | 2,4,10,12 AIM-9L; 5,6,8,9 AIM-7F; 1,13 tank 370; 14 ALE-40
cap 1983 mission | 2,4,10,12 AIM-9M; 5,6,8,9 AIM-7M; 1,13 tank 370; 14 ALE-40
strike 1969 | 3,11 3xMk 82; 7 6xMk 82; 5,8,9 AIM-7E-2; 1,13 tank 370
strike 1977 | 3,11 3xMk 82; 7 6xMk 82; 5,8,9 AIM-7F; 6 ALQ-131; 1,13 tank 370; 14 ALE-40
strike 1992 | 3,11 2xGBU-12; 6 Pave Spike; 5,8,9 AIM-7M; 7 tank 600; 14 ALE-40
cas 1969 | 3,11 3xMk 82 Snakeye; 7 6xRockeye; 5,8,9 AIM-7E-2; 1,13 tank 370
cas 1977 | 3,11 3xAGM-65B; 7 6xRockeye; 5,8,9 AIM-7F; 1,13 tank 370; 14 ALE-40
sead 1969 | 3,11 AGM-45A; 7 6xRockeye; 5,8,9 AIM-7E-2; 1,13 tank 370
sead 1972 | 3,11 AGM-45B; 7 6xRockeye; 5,8,9 AIM-7E-2; 1,13 tank 370
F-5E-3, F-5E-3_FC
cap 1973 | 1,7 AIM-9B; 4 tank 275
cap 1978 | 1,7 AIM-9P; 4 tank 275
cap 1988 mission:F-5E-3 | 1,7 AIM-9P5; 4 tank 275
strike 1973 | 1,7 AIM-9B; 2,3,5,6 Mk 82; 4 tank 275
strike 1978 | 1,7 AIM-9P; 2,3,5,6 Mk 82; 4 tank 275
cas 1973 | 1,7 AIM-9B; 2,6 Hydra 19; 3,5 Mk 82 Snakeye; 4 tank 275
cas 1978 | 1,7 AIM-9P; 2,6 Hydra 19; 3,5 Mk 82 Snakeye; 4 tank 275
F-86F Sabre, F-86F_FC
cap 1950 | 4,7 tank 120
cap 1956 | 5,6 AIM-9B; 4,7 tank 120
strike 1950 | 4,7 AN-M64; 1,10 tank 120
cas 1950 | 1,2,9,10 2xHVAR; 4,7 tank 120
F-100D
cap 1956 | 3,5 2xAIM-9B; 2,6 tank 335
strike 1956 | 1,3,5,7 M117; 2,6 tank 335
cas 1964 | 1,7 Mk 82 Snakeye; 3,5 3xMk 82; 2,6 tank 335
sead 1965 | 3,5 AGM-45A; 1,7 Mk 82; 2,6 tank 335
F-14A-95-GR
cap 1974 | 1,10 AIM-9J; 4,5,6,7 AIM-54A; 2,9 AIM-7E
F-14A-135-GR, F-14A-135-GR-Early
cap 1977 | 1,10 AIM-9L@LAU-138; 2,9 AIM-9L; 4,7 AIM-54A; 5 AIM-7F; 3,8 tank 300
cap 1983 mission:F-14A-135-GR | 1,10 AIM-9M@LAU-138; 2,9 AIM-9M; 4,7 AIM-54A; 5 AIM-7F; 3,8 tank 300
strike 1992 | 1,10 AIM-9M@LAU-138; 2,9 AIM-7M; 4,5,6,7 Mk 82; 3,8 tank 300
F-14B, F-14BU
cap 1987 mission:F-14B | 1,10 AIM-9M@LAU-138; 2,9 AIM-9M; 4,7 AIM-54A; 5 AIM-7M; 3,8 tank 300
cap 1992 | 1,10 AIM-9M@LAU-138; 2,9 AIM-7M; 4,7 AIM-54C; 5,6 AIM-54C; 3,8 tank 300
strike 1992 | 1,10 AIM-9M@LAU-138; 2,9 AIM-7M; 4,7 Mk 83; 5,6 Mk 83@MAK79; 3,8 tank 300
strike 1996 | 1,10 AIM-9M@LAU-138; 2 AIM-7M; 4,5,6,7 GBU-12; 9 LANTIRN; 3,8 tank 300
F-15C
cap 1977 | 1,3,9,11 AIM-9L; 4,5,7,8 AIM-7F; 6 tank 610
cap 1983 | 1,3,9,11 AIM-9M; 4,5,7,8 AIM-7M; 6 tank 610
cap 1994 | 1,11 AIM-9M; 3,9 AIM-120B; 4,5,7,8 AIM-120B; 6 tank 610
cap 2003 | 1,11 AIM-9M; 3,9 AIM-120C; 4,5,7,8 AIM-120C; 6 tank 610
F-15ESE
cap 1988 | 1,3,13,15 AIM-9M; 5,6,10,11 AIM-7M; 2,14 tank 610
cap 1996 | 1,15 AIM-9M; 3,13 AIM-120C; 5,6,10,11 AIM-120C; 2,14 tank 610
strike 1988 | 1,3,13,15 AIM-9M; 4,12 6xMk 82; 2,14 tank 610; 9 LANTIRN NAV
strike 1992 | 1,3,13,15 AIM-9M; 4,12 4xGBU-12; 2,14 tank 610; 7 LANTIRN; 9 LANTIRN NAV
strike 2004 | 1,15 AIM-9M; 3,13 AIM-120C; 4,12 3xGBU-38; 8 GBU-31; 2,14 tank 610; 7 LANTIRN; 9 LANTIRN NAV
cas 1988 | 1,3,13,15 AIM-9M; 4,12 6xRockeye; 2,14 tank 610; 9 LANTIRN NAV
F-16C_50
cap 1984 | 1,2,8,9 AIM-9M; 4,6 tank 370; 5 ALQ-131
cap 1994 | 1,3,7,9 AIM-120B; 2,8 AIM-9M; 4,6 tank 370; 5 ALQ-184
cap 2003 | 1,3,7,9 AIM-120C; 2,8 AIM-9X; 4,6 tank 370; 5 ALQ-184
strike 1984 | 1,2,8,9 AIM-9M; 3,7 3xMk 82; 4,6 tank 370; 5 ALQ-131
strike 1999 | 1,9 AIM-120C; 2,8 AIM-9M; 3,7 2xGBU-12; 11 LITENING; 4,6 tank 370; 5 ALQ-184
strike 2004 | 1,9 AIM-120C; 2,8 AIM-9X; 3,7 2xGBU-38; 11 LITENING; 4,6 tank 370; 5 ALQ-184
cas 1984 | 1,2,8,9 AIM-9M; 3,7 2xMk 82 Snakeye; 4,6 tank 370; 5 ALQ-131
cas 1992 | 1,2,8,9 AIM-9M; 3,7 2xAGM-65D; 4,6 tank 370; 5 ALQ-184
sead 1984 | 1,2,8,9 AIM-9M; 3,7 AGM-88; 4,6 tank 370; 5 ALQ-131
sead 1994 | 1,9 AIM-120B; 2,8 AIM-9M; 3,7 AGM-88; 4,6 tank 370; 5 ALQ-184; 10 HTS
FA-18C_hornet
cap 1983 | 1,9 AIM-9M; 2,8 AIM-7M; 4,6 AIM-7M; 5 tank 330
cap 1994 | 1,9 AIM-9M; 2,8 2xAIM-120B; 4,6 AIM-120B; 5 tank 330
cap 2003 | 1,9 AIM-9X; 2,8 2xAIM-120C; 4,6 AIM-120C; 5 tank 330
strike 1983 | 1,9 AIM-9M; 2,8 2xMk 83; 4,6 AIM-7M; 3,5,7 tank 330
strike 1999 | 1,9 AIM-9M; 2,8 2xGBU-12; 4 LITENING; 6 AIM-120C; 3,5 tank 330; 7 Mk 83
strike 2004 | 1,9 AIM-9X; 2,8 2xGBU-38; 3,7 GBU-31@(V)2; 4 ATFLIR; 6 AIM-120C; 5 tank 330
cas 1983 | 1,9 AIM-9M; 2,8 2xRockeye; 3,7 2xMk 82 Snakeye; 4,6 AIM-7M; 5 tank 330
cas 1992 | 1,9 AIM-9M; 2,8 AGM-65F; 3,7 2xMk 82; 4,6 AIM-7M; 5 tank 330
sead 1984 | 1,9 AIM-9M; 2,3,7,8 AGM-88; 4,6 AIM-7M; 5 tank 330
A-10A
strike 1977 | 1 ALQ-131; 11 2xAIM-9L; 3,4,8,9 3xMk 82; 5,7 Mk 82
strike 1983 | 1 ALQ-131; 11 2xAIM-9M; 3,4,5,7,8,9 Mk 82; 2,10 Mk 82
cas 1977 | 1 ALQ-131; 11 2xAIM-9L; 3,4,8,9 Rockeye; 2,10 Hydra 7@LAU-68
cas 1986 | 1 ALQ-131; 11 2xAIM-9M; 3,9 3xAGM-65D; 4,8 Rockeye; 2,10 Hydra 7@LAU-68
A-10C, A-10C_2
strike cas 1977 | 1 ALQ-131; 11 2xAIM-9L; 3,4,8,9 3xMk 82
strike 1983 | 1 ALQ-131; 11 2xAIM-9M; 3,4,8,9 3xMk 82
strike 1999 | 1 ALQ-131; 11 2xAIM-9M; 10 LITENING; 3,9 AGM-65D@LAU-117; 4,8 2xGBU-12; 5,7 GBU-12
strike 2004 | 1 ALQ-131; 11 2xAIM-9M; 10 LITENING; 3,9 AGM-65D@LAU-117; 4,5,7,8 GBU-38
cas 1986 | 1 ALQ-131; 11 2xAIM-9M; 3,9 2xAGM-65D; 4,8 2xMk 82 AIR; 2,10 Hydra 7@LAU-68
cas 1999 | 1 ALQ-131; 11 2xAIM-9M; 10 LITENING; 3,9 2xAGM-65D; 5,7 GBU-12; 4,8 Hydra 7@LAU-68
AV8BNA
strike 1985 | 1,8 AIM-9M; 2,7 Mk 82; 3,6 Mk 83; 4 gun pod@SAPHEI; 5 ALQ-164
strike 1999 | 1,8 AIM-9M; 2,7 GBU-12; 3,6 GBU-16; 4 gun pod@SAPHEI; 5 LITENING
strike 2004 | 1,8 AIM-9M; 2,3,6,7 GBU-38; 4 gun pod@SAPHEI; 5 LITENING
cas 1985 | 1,8 AIM-9M; 2,7 Hydra 19; 3,6 2xRockeye; 4 gun pod@SAPHEI
cas 1999 | 1,8 AIM-9M; 2,7 GBU-12; 3,6 AGM-65F; 4 gun pod@SAPHEI; 5 LITENING
sead 1986 | 1,8 AGM-122; 2,7 AGM-122; 3,6 Mk 82; 4 gun pod@SAPHEI; 5 ALQ-164
AJS37
strike 1973 | 1,7 Rb 24J; 2,3,5,6 4xM/71; 4 tank 1013
strike 1995 | 1,7 Rb 24J; 3,5 Rb 74; 2,6 BK 90; 4 tank 1013
cas 1973 | 1,7 Rb 24J; 2,3,5,6 Rb 75; 4 tank 1013
cap 1987 mission | 1,7 Rb 24J; 2,6 Rb 74; 4 tank 1013
M-2000C
cap 1988 mission | 1,9 Magic 2; 2,8 S530D; 5 tank 1300
strike 1986 | 1,9 Magic 2; 3,4,6,7 Mk 82; 2,8 tank 2000
strike 1992 | 1,9 Magic 2; 3 GBU-12; 7 GBU-12; 2,8 tank 2000
cas 1986 | 1,9 Magic 2; 3,4,6,7 Belouga; 5 tank 1300; 10 Eclair
Mirage 2000-5
cap 1996 | 1,9 Magic 2; 3,4,6,7 MICA RF; 5 tank M2000
Mirage-F1CE, Mirage-F1BE, Mirage-F1EE
cas 1979 | 1,7 Magic 1; 2,3,5,6 Belouga; 4 tank 1137
Mirage-F1CE, Mirage-F1BE
cap 1975 mission:Mirage-F1CE | 1,7 Magic 1; 4 tank 1137
Mirage-F1EE
cap 1982 mission | 1,7 AIM-9P; 4 tank 1137
Mirage-F1CE, Mirage-F1BE, Mirage-F1EE, Mirage-F1C, Mirage-F1B, Mirage-F1C-200, Mirage-F1CT
cap 1984 | 1,7 Magic 1; 3,5 S530F; 4 tank 1137
strike 1975 | 1,7 Magic 1; 2,3,5,6 SAMP 250; 4 tank 1137
Mirage-F1C, Mirage-F1B, Mirage-F1C-200, Mirage-F1CT, Mirage-F1CR
cap 1975 | 1,7 Magic 1; 4 tank 1137
Mirage-F1CR
strike 1975 | 1,7 Magic 1; 2,3,5,6 SAMP 250; 4 tank 1137
Mirage-F1AD, Mirage-F1BD, Mirage-F1BQ, Mirage-F1CH, Mirage-F1CJ, Mirage-F1CK, Mirage-F1CZ, Mirage-F1DDA, Mirage-F1ED, Mirage-F1EDA, \
Mirage-F1EH, Mirage-F1EQ, Mirage-F1AZ, Mirage-F1M-CE, Mirage-F1M-EE
cap 1975 | 1,7 Magic 1; 4 tank 1137
strike 1975 | 1,7 Magic 1; 2,3,5,6 SAMP 250; 4 tank 1137
Mirage-F1JA
strike 1975 | 2,3,5,6 SAMP 250; 4 tank 1137
Mirage-F1CG
cap 1984 mission | 1,7 AIM-9JULI; 4 tank 1137
cap 1975 | 1,7 AIM-9B; 4 tank 1137
strike 1975 | 1,7 AIM-9B; 2,3,5,6 SAMP 250; 4 tank 1137
Tornado IDS
strike 1982 | 3,10 AIM-9M; 5,6,7,8 Mk 82; 4,9 GBU-16; 2,11 tank TORNADO; 1,12 BOZ
sead 1983 | 3,10 AIM-9M; 4,9 AGM-88; 2,11 tank TORNADO; 1,12 BOZ
Tornado GR4
strike 1982 | 3,10 AIM-9M; 5,6,7,8 GBU-12; 2,11 tank TORNADO; 1,12 BOZ
cas 1982 | 3,10 AIM-9M; 5,6,7,8 BL-755; 2,11 tank TORNADO; 1,12 BOZ
sead 1991 | 3,10 AIM-9M; 4,9 ALARM; 2,11 tank TORNADO; 1,12 BOZ
C-101CC
strike 1980 | 1,7 AIM-9P; 2,3,5,6 Mk 82; 4 gun pod
cas 1980 | 1,7 AIM-9P; 2,6 Hydra 7; 3,5 Mk 82; 4 gun pod
cap 1986 | 1,7 Magic 2; 4 gun pod
Hawk
cap 1983 | 2,4 AIM-9M; 3 gun pod
strike 1976 | 1,5 3xMk 82; 3 gun pod
cas 1976 | 1,5 Hydra 19; 3 gun pod
MB-339A
strike 1980 | 2,3,8,9 Mk 82; 4,7 gun pod; 1,10 tank 320
cas 1980 | 2,9 Hydra 19; 3,8 Mk 82; 4,7 gun pod; 1,10 tank 320
JF-17
cap 2007 | 1,7 PL-5E; 2,6 SD-10; 4 tank 800
strike 2010 | 1,7 PL-5E; 2,6 2xGBU-12; 4 WMD7; 3,5 tank 800
cas 2007 | 1,7 PL-5E; 2,3,5,6 Mk 82; 4 tank 800
sead 2010 | 1,7 PL-5E; 2,6 LD-10; 3,5 tank 800

F-5E
cap 1973 | 1,7 AIM-9B; 4 tank 275
cap 1978 | 1,7 AIM-9P; 4 tank 275
strike 1973 | 1,7 AIM-9B; 2,3,5,6 Mk 82; 4 tank 275
F-16A, F-16A MLU
cap 1982 | 1,2,9,10 AIM-9M; 4,7 tank 370; 6 ALQ-131
strike 1982 | 1,2,9,10 AIM-9M; 3,8 3xMk 82; 4,7 tank 370; 6 ALQ-131
cas 1986 | 1,2,9,10 AIM-9M; 3,8 2xAGM-65D; 4,7 tank 370; 6 ALQ-131
F-16C bl.50, F-16C bl.52d
cap 1984 | 1,2,9,10 AIM-9M; 4,7 tank 370; 6 ALQ-131
cap 1994 | 1,3,8,10 AIM-120B; 2,9 AIM-9M; 4,7 tank 370; 6 ALQ-131
strike 1984 | 1,2,9,10 AIM-9M; 3,8 3xMk 82; 4,7 tank 370; 6 ALQ-131
sead 1984 | 1,2,9,10 AIM-9M; 3,8 AGM-88; 4,7 tank 370; 6 ALQ-131
F/A-18A, F/A-18C
cap 1983 | 1,9 AIM-9M; 2,4,6,8 AIM-7M; 5 tank 330
strike 1983 | 1,9 AIM-9M; 2,3,7,8 2xMk 82; 4,6 AIM-7M; 5 tank 330
F/A-18C
sead 1983 | 1,9 AIM-9M; 2,3,7,8 AGM-88; 4,6 AIM-7M; 5 tank 330
F-15E
cap 1988 | 1,3,17,19 AIM-9M; 2,10,18 tank 610
strike 1988 | 1,3,17,19 AIM-9M; 4,5,6,7,8,9,11,12,13,14,15,16 Mk 82; 2,18 tank 610
strike 1992 | 1,3,17,19 AIM-9M; 4,6,7,8,12,13,14,16 GBU-12; 2,18 tank 610
F-117A
strike 1987 mission | 1,2 GBU-27
A6E
strike 1964 | 1,2,4,5 3xMk 82@MER; 3 tank 300
cas 1968 | 1,2,4,5 3xRockeye@MER; 3 tank 300
sead 1983 | 1,2,4,5 AGM-88; 3 tank 300
S-3B
strike 1974 | 1,6 3xMk 82; 2,3,4,5 Mk 82
B-1B
strike 1986 | 1,2,3 28xMk 82
strike 2001 | 1,2,3 8xGBU-31@(V)1
B-52H
strike 1961 mission | 1,3 9xMk 82; 2 27xMk 82
MQ-9 Reaper
strike cas 2007 | 1,4 2xAGM-114; 2,3 GBU-12
RQ-1A Predator
strike cas 2001 | 1,2 AGM-114
WingLoong-I
strike cas 2010 | 1,2 AKD-10
Tu-95MS
strike 1984 | 1 6xKh-55
Tu-160
strike 1987 | 1,2 6xKh-55
MiG-25RBT
strike 1970 | 1,2,3,4 FAB-500
H-6J
strike 1970 | 8 24x250-2

UH-1H
strike cas 1966 | 2,5 Hydra 7; 1,6 fixed M134
OH58D
strike cas 1986 | 1 Hydra 7; 5 2xAGM-114
cap 1985 | 1 gun pod; 5 2xStinger
OH-58D
strike cas 1986 | 1,2 2xAGM-114
SA342M
strike cas 1978 | 1,2 2xHOT
SA342L
strike cas 1973 | 2 SNEB 8; 1 gun pod
cap 1990 | 1,2 2xMistral
SA342Mistral
cap 1990 |
SA342Minigun
strike cas 1973 |
AH-64D_BLK_II
strike cas 1986 | 1,4 Hydra 19; 2,3 4xAGM-114
strike cas 2003 | 1,4 Hydra 19; 2,3 4xAGM-114L; 6 FCR
AH-64A, AH-64D
strike cas 1986 | 1,4 4xAGM-114; 2,3 Hydra 19
AH-1W
strike cas 1986 | 1,4 4xAGM-114
strike cas 1977 | 1,4 4xTOW
CHAP_TigerUHT
strike cas 2005 | 2,3 4xHOT; 1,4 2xStinger
Falcon_Gyrocopter
strike cas 2010 | 1,4 HJ-12

Bf-109K-4
cap 1944 |
strike cas 1944 | 1 SC 250
FW-190A8
cap 1944 | 1 tank 300
strike cas 1944 | 1 4xSC 50
FW-190D9
cap 1944 | 1 tank 300
strike cas 1944 | 1 SC 500
P-51D, P-51D-30-NA
cap 1944 | 4,7 tank 75
strike 1944 | 4,7 AN-M64
cas 1944 | 1,2,3,8,9,10 HVAR
P-47D-30, P-47D-30bl1, P-47D-40
cap 1944 | 1 tank 110
strike cas 1944 | 2,3 AN-M64; 1 tank 110
F4U-1D, F4U-1D_CW
cap 1944 | 6 tank 175
strike 1944 | 5,7 AN-M64
cas 1944 | 1,2,3,4,8,9,10,11 HVAR
SpitfireLFMkIX, SpitfireLFMkIXCW
cap 1943 | 2 tank 45@Slipper
strike cas 1943 | 1,3 GP 250 lb
MosquitoFBMkVI
cap 1943 | 1,2 tank 50
strike 1943 | 1,2,3,4 GP 500 lb@Short
cas 1943 | 5,6 4xRP-3; 3,4 GP 250 lb
I-16
cap 1939 | 1,2,3,6,7,8 RS-82
strike cas 1940 | 4,5 FAB-100SV
La-7
cap 1944 |
strike cas 1944 | 1,2 FAB-100SV
A-20G
strike cas 1943 | 1 4xAN-M64
B-17G
strike 1943 | 1 12xAN-M64
Ju-88A4
strike 1940 | 1,3 SC 500; 2 10xSC 50
"""

# They carry no weapon: transports, tankers, radar aircraft, trainers. Nothing is missing when they leave without any.
UNARMED = """
A-50, An-26B, An-30M, C-101EB, C-130, C-130J-30, C-17A, C-47, CH-47D, CH-47Fbl1, CH-53E, Christen Eagle II, E-2C, E-3A, IL-76MD, IL-78M, \
KC-135, KC130, KC135MPRS, KJ-2000, Ka-27, MB-339A/PAN, MB-339APAN, Mi-26, QF-4E, S-3B Tanker, SH-60B, Su-24MR, TF-51D, Tu-142, UH-60A, \
Yak-40, Yak-52
"""
