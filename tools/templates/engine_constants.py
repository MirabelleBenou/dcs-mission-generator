"""What the study does not hold: names in English, sites made of buildings, weights of systems it did not weigh, speeds.

Everything here is an assumption of ours unless a comment says otherwise.
"""

TEMPLATE_IDS = {
    "est-sa2": "east-sa2", "est-sa3": "east-sa3", "est-sa6": "east-sa6", "est-sa8": "east-sa8",
    "est-sa10": "east-sa10", "est-sa11": "east-sa11", "est-sa15": "east-sa15",
    "est-dca": "east-air-defence", "est-dca-moderne": "east-air-defence-modern",
    "est-zu23": "east-zu23", "est-s60": "east-s60", "est-ks19": "east-ks19",
    "est-chars": "east-tanks", "est-motorisee": "east-motorised", "est-appui": "east-outpost",
    "est-artillerie": "east-artillery", "est-colonne": "east-convoy", "est-pc": "east-command-post",
    "est-depot": "east-depot", "est-veille": "east-early-warning", "est-farp": "east-farp",
    "otan-hawk": "nato-hawk", "otan-patriot": "nato-patriot", "otan-roland": "nato-roland",
    "otan-rapier": "nato-rapier", "otan-vulcan": "nato-vulcan", "otan-avenger": "nato-avenger",
    "otan-chars": "nato-tanks", "otan-mecanisee": "nato-mechanised", "otan-artillerie": "nato-artillery",
    "otan-colonne": "nato-convoy", "otan-pc": "nato-command-post", "otan-depot": "nato-depot",
    "otan-veille": "nato-early-warning", "otan-farp": "nato-farp",
}
FAMILIES = {"est": "east", "otan": "nato"}
ROLES = {
    "sam_longue": "samLong", "sam_moyenne": "samMedium", "sam_courte": "samShort", "canons": "guns",
    "blinde": "armour", "infanterie_motorisee": "mechanised", "infanterie": "infantry",
    "artillerie": "artillery", "logistique": "convoy", "commandement": "commandPost", "depot": "depot",
    "veille": "earlyWarning", "farp": "farp",
}
PARTS = {"site": "site", "soutien": "support", "protection": "guard", "veille": "radar", "statiques": "static"}
LEVELS = {"facile": 0, "normal": 1, "difficile": 2}
LEVEL_NAMES = {"facile": "easy", "normal": "normal", "difficile": "hard"}
PERIODS = {"guerre_froide": "coldWar", "moderne": "modern"}
ORIGINS = {"mesuré": "measured", "lu": "read", "supposé": "assumed", "déduit": "deduced"}
CONFIDENCE = {"haute": "high", "moyenne": "medium", "faible": "low"}
FACES = {"menace": "threat", "route": "road", "piste": "runway"}

# Sites made of buildings we place: type, x, y, heading. Gaps come from the sizes noted in the study.
BUILDING_SITES = [
    ("site-factory", "Usine", "Factory", "factory", [
        ("Workshop A", 0, 0, 0), ("Tech combine", 0, 95, 0), ("Warehouse", -70, 10, 0),
        ("Boiler-house A", -65, 85, 0), ("Fuel tank", 60, 40, 0), ("Fuel tank", 60, 60, 0)]),
    ("site-fuel-depot", "Dépôt pétrolier", "Oil depot", "fuelDepot", [
        ("Tank", 0, 0, 0), ("Tank", 0, 45, 0), ("Tank", 45, 0, 0), ("Tank", 45, 45, 0),
        ("Pump station", -45, 20, 0), ("Repair workshop", -60, 70, 90)]),
    ("site-power-plant", "Centrale électrique", "Power plant", "powerPlant", [
        ("Boiler-house A", 0, 0, 0), ("Boiler-house A", 0, 45, 0), ("Tank", -50, 10, 0),
        ("GeneratorF", 35, 5, 0), ("GeneratorF", 35, 20, 0), ("Electric power box", 45, 45, 0),
        ("Electric power box", 45, 60, 0)]),
    ("site-radio-relay", "Relais radio", "Radio relay", "radioRelay", [
        ("Comms tower M", 0, 0, 0), ("Electric power box", -25, 12, 0), ("af_hq", -10, -45, 0)]),
]

# The study has nothing light for the West before the Vulcan (1969). Layouts of ours: level, type, x, y, heading, part.
BOFORS_YEARS = [1950, 1985]
BOFORS_LAYOUTS = [
    ("A", "cercle autour du poste", "circle around the command post", [
        (0, "bofors40", 60, 0, 0, "site"), (0, "bofors40", -30, 52, 0, "site"), (0, "bofors40", -30, -52, 0, "site"),
        (0, "M 818", -70, 12, 0, "support"), (1, "bofors40", 30, 52, 0, "site"), (1, "bofors40", 30, -52, 0, "site"),
        (1, "bofors40", -60, 0, 0, "site"), (1, "Land_Rover_109_S3", -5, 8, 0, "support"),
        (2, "bofors40", 110, 60, 20, "site"), (2, "bofors40", 110, -60, 340, "site"), (2, "M-113", -110, 45, 180, "guard")]),
    ("B", "arc", "arc", [
        (0, "bofors40", 75, -30, 0, "site"), (0, "bofors40", 75, 30, 0, "site"), (0, "bofors40", 40, 80, 0, "site"),
        (0, "M 818", -45, 25, 0, "support"), (1, "bofors40", 40, -80, 0, "site"), (1, "bofors40", -15, 105, 0, "site"),
        (1, "bofors40", -15, -105, 0, "site"), (1, "Land_Rover_109_S3", 0, 0, 0, "support"),
        (2, "bofors40", 130, -20, 0, "site"), (2, "bofors40", 130, 20, 0, "site"), (2, "M-113", -100, -30, 180, "guard")]),
]
BOFORS_ASKS = {
    "easy": ("Un vol de deux, au-dessus de 2 000 m.", "A pair, above 2,000 m."),
    "normal": ("Un vol de deux, vite, par le côté.", "A pair, fast, from the side."),
    "hard": ("Quatre appareils, de deux côtés à la fois.", "Four aircraft, from two sides at once."),
}

# Air defence that keeps up with a column on the road. No towed gun: before the self-propelled ones, there is none in the West.
# id, name, family, years, eras, units: level, type, metres behind the first vehicle.
ESCORTS = [
    ("east-escort", "Escorte antiaérienne de colonne", "Column air defence escort", "east", [1961, None],
     [{"from": 0, "to": 1967, "replace": {"Strela-1 9P31": "Ural-375 ZU-23"}},
      {"from": 1982, "to": None, "replace": {"Strela-1 9P31": "Strela-10M3"}}],
     [(0, "ZSU-23-4 Shilka", 0), (1, "Strela-1 9P31", 35), (1, "Ural-375 ZU-23", 70), (2, "ZSU-23-4 Shilka", 105),
      (2, "Strela-1 9P31", 140)]),
    ("nato-escort", "Escorte antiaérienne de colonne", "Column air defence escort", "nato", [1969, None], [],
     [(0, "Vulcan", 0), (1, "M48 Chaparral", 35), (1, "Vulcan", 70), (2, "Vulcan", 105), (2, "M48 Chaparral", 140)]),
]
ESCORT_ASKS = {
    "easy": ("Un vol de deux, de loin ou par surprise.", "A pair, from afar or by surprise."),
    "normal": ("Quatre appareils, l’escorte d’abord.", "Four aircraft, the escort first."),
    "hard": ("Deux vols, dont un sur l’escorte.", "Two flights, one of them on the escort."),
}

# The study only draws an Eastern airfield. The Western one keeps its places and changes its equipment. Before 1984, the table of the
# study puts the radar of a Hawk battery, retired in 2002, in place of the FPS-117.
NATO_AIRFIELD_TYPES = {
    "ZU-23 Emplacement Closed": "Vulcan", "ZSU-23-4 Shilka": "M48 Chaparral", "Strela-1 9P31": "M48 Chaparral",
    "p-19 s-125 sr": "FPS-117", "SA-18 Igla manpad": "Soldier stinger", "S-60_Type59_Artillery": "bofors40",
    "SON_9": None, "Tank": "Tank", ".Ammunition depot": ".Ammunition depot", "Military staff": "Military staff",
}
STATIC_PARTS_ON_AIRFIELD = {"Tank", ".Ammunition depot", "Military staff"}
NATO_PARKED = [{"to": 1973, "types": ["F-100D"]}, {"to": 1984, "types": ["F-5E-3"]}, {"to": None, "types": ["F-16C_50", "F-5E-3"]}]

# Pieces of a system that carry no weapon: their range is that of the launcher beside them.
NOT_ARMED = {
    "SNR_75V", "RD_75", "snr s-125 tr", "p-19 s-125 sr", "RPC_5N62V", "RLS_19J6", "P14_SR", "Kub 1S91 str",
    "S-300PS 40B6M tr", "S-300PS 5H63C 30H6_tr", "S-300PS 64H6E sr", "S-300PS 40B6MD sr",
    "S-300PS 40B6MD sr_19J6", "S-300PS 54K6 cp", "SA-11 Buk SR 9S18M1", "SA-11 Buk CC 9S470M1",
    "Hawk tr", "Hawk sr", "Hawk cwar", "Hawk pcp", "Patriot str", "Patriot cp", "Patriot ECS",
    "Patriot EPP", "Patriot AMG", "NASAMS_Radar_MPQ64F1", "NASAMS_Command_Post", "CHAP_IRISTSLM_STR",
    "CHAP_IRISTSLM_CP", "HQ-7_STR_SP", "Roland Radar", "rapier_fsa_optical_tracker_unit",
    "rapier_fsa_blindfire_radar", "SON_9", "Stinger comm", "Stinger comm dsr", "SA-18 Igla comm",
    "SA-18 Igla-S comm", "KDO_Mod40", "Allies_Director",
}

# Threat points of the systems a template never uses, but an opened mission may hold.
MORE_POINTS = {
    "S-200_Launcher": 0.5, "RPC_5N62V": 6, "S-300PS 5H63C 30H6_tr": 6, "CHAP_TorM2": 5, "CHAP_PantsirS1": 5,
    "NASAMS_LN_B": 1, "NASAMS_LN_C": 1, "NASAMS_Radar_MPQ64F1": 2, "CHAP_IRISTSLM_LN": 1, "CHAP_IRISTSLM_STR": 5,
    "HQ-7_LN_SP": 3, "HQ-7_LN_P": 3, "M6 Linebacker": 2, "Igla manpad INS": 1, "SA-18 Igla-S manpad": 1,
    "ZU-23 Closed Insurgent": 0.5, "Ural-375 ZU-23 Insurgent": 0.5, "ZU-23 Insurgent": 0.5, "HL_ZU-23": 0.5,
    "tt_ZU-23": 0.5, "HEMTT_C-RAM_Phalanx": 1,
}
OTHER_GUN_POINTS = 0.25

# Cruise speeds in km/h, for flight times only.
CRUISE_HELICOPTER = 220
CRUISE_JET = 780
CRUISE_KMH = {
    "Mi-8MT": 210, "UH-1H": 190, "CH-47Fbl1": 230, "OH58D": 190, "AH-64D_BLK_II": 230, "Ka-50": 240, "Ka-50_3": 240,
    "A-10A": 520, "A-10C": 520, "A-10C_2": 520, "Su-25": 650, "Su-25T": 650, "AV8BNA": 750, "AJS37": 850,
    "F-16C_50": 830, "FA-18C_hornet": 800, "F-5E-3": 760, "F-5E-3_FC": 760, "C-130J-30": 540,
    "C-101CC": 600, "C-101EB": 600, "L-39C": 550, "L-39ZA": 550, "MB-339A": 600, "MB-339APAN": 600, "Hawk": 700,
    "MiG-15bis": 700, "MiG-15bis_FC": 700, "F-86F Sabre": 700, "F-86F_FC": 700,
    "Bf-109K-4": 420, "F4U-1D": 400, "FW-190A8": 420, "FW-190D9": 420, "I-16": 300, "La-7": 420,
    "MosquitoFBMkVI": 420, "P-47D-30": 420, "P-47D-30bl1": 420, "P-47D-40": 420, "P-51D": 440, "P-51D-30-NA": 440,
    "TF-51D": 440, "SpitfireLFMkIX": 400, "SpitfireLFMkIXCW": 400, "Yak-52": 220, "Christen Eagle II": 230,
}
# What a type flies on its own fuel, tanks full and without external ones, at the height of a mission, in km: rounded down, assumed.
RANGE_KM = {
    "Mi-24P": 450, "Mi-8MT": 500, "UH-1H": 500, "Ka-50": 460, "Ka-50_3": 460, "AH-64D_BLK_II": 480, "OH58D": 460, "CH-47Fbl1": 650,
    "SA342L": 650, "SA342M": 650, "SA342Minigun": 650, "SA342Mistral": 650,
    "A-10A": 1200, "A-10C": 1200, "A-10C_2": 1200, "AJS37": 1300, "AV8BNA": 1100, "C-101CC": 1900, "C-101EB": 1900, "C-130J-30": 5000,
    "F-100D": 1100, "F-14A-135-GR": 1700, "F-14A-135-GR-Early": 1700, "F-14A-95-GR": 1700, "F-14B": 1700, "F-14BU": 1700,
    "F-15C": 1700, "F-15ESE": 2200, "F-16C_50": 1400, "F-4E-45MC": 1300, "F-5E-3": 1000, "F-5E-3_FC": 1000, "F-86F Sabre": 1000,
    "F-86F_FC": 1000, "FA-18C_hornet": 1300, "Hawk": 1700, "J-11A": 2500, "JF-17": 1200, "L-39C": 1000, "L-39ZA": 1000,
    "M-2000C": 1200, "MB-339A": 1400, "MB-339APAN": 1400, "MiG-15bis": 1000, "MiG-15bis_FC": 1000, "MiG-19P": 1000, "MiG-21Bis": 1000,
    "MiG-29 Fulcrum": 1200, "MiG-29A": 1200, "MiG-29G": 1200, "MiG-29S": 1300, "Mirage-F1BE": 1300, "Mirage-F1CE": 1300,
    "Mirage-F1EE": 1300, "Su-25": 900, "Su-25T": 1000, "Su-27": 2500, "Su-33": 2400,
    "Bf-109K-4": 600, "F4U-1D": 1400, "FW-190A8": 800, "FW-190D9": 800, "I-16": 400, "La-7": 600, "MosquitoFBMkVI": 2200,
    "P-47D-30": 1300, "P-47D-30bl1": 1300, "P-47D-40": 1300, "P-51D": 1700, "P-51D-30-NA": 1700, "TF-51D": 1700,
    "SpitfireLFMkIX": 650, "SpitfireLFMkIXCW": 650, "Yak-52": 500, "Christen Eagle II": 500,
}

# The runway that each needs, in metres, to leave and to come down: 1,500 for a jet, and these for the others.
RUNWAY_USUAL_M = 1500
RUNWAY_NAMES = {
    450: (
        "AV8BNA",
    ),
    600: (
        "A-20G", "Bf-109K-4", "C-47", "Christen Eagle II", "E-2C", "F4U-1D", "F4U-1D_CW",
        "FW-190A8", "FW-190D9", "Falcon_Gyrocopter", "I-16", "Ju-88A4", "La-7", "MosquitoFBMkVI", "P-47D-30",
        "P-47D-30bl1", "P-47D-40", "P-51D", "P-51D-30-NA", "SpitfireLFMkIX", "SpitfireLFMkIXCW", "TF-51D", "Yak-52",
    ),
    1000: (
        "An-26B", "An-30M", "B-17G", "C-130", "C-130J-30", "KC130",
        # the jets that one learns on
        "C-101CC", "C-101EB", "Hawk", "L-39C", "L-39ZA", "MB-339A", "MB-339A/PAN", "MB-339APAN",
    ),
    1200: (
        "A-10A", "A-10C", "A-10C_2", "Su-25", "Su-25T", "Su-25TM",
    ),
    2200: (
        "A-50", "B-1B", "B-52H", "C-17A", "E-3A", "H-6J", "IL-76MD", "IL-78M", "KC-135", "KC135MPRS", "KJ-2000",
        "Tu-142", "Tu-160", "Tu-22M3", "Tu-95MS",
    ),
}
RUNWAY_M = {kind: metres for metres, kinds in RUNWAY_NAMES.items() for kind in kinds}
