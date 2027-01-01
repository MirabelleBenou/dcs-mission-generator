"""What the tables hold that comes from us: families, names, the countries of each side, and the words for the buildings."""

# Every ground type of DCS has one family; the first family whose list holds the type wins. Types that no list holds are in 'other'.
FAMILIES = {
    'tank': """T-34-85 T-55 T62M T-72B T-72B3 T-80B T-80UD T-90 TYPE-59 ZTZ96B M-60 M-1 Abrams|M1A2C_SEP_V3 Leopard1A3 Leopard-2 Leopard-2A5
        leopard-2A4 leopard-2A4_trs Leclerc Challenger2 Chieftain_mk3 Merkava_Mk4 PT_76 CHAP_T64BV CHAP_T84OplotM CHAP_T90M CHAP_BMPT
        M4_Sherman M4A4_Sherman_FF Centaur_IV Churchill_VII Cromwell_IV Tetrarch Tiger_I Tiger_II_H Pz_IV_H Pz_V_Panther_G Type_89_I_Go
        Type_98_Ke_Ni M10_GMC JagdPz_IV Jagdpanther_G1 Elefant_SdKfz_184 Stug_III Stug_IV SturmPzIV M1128 Stryker MGS""",
    'carrier': """BMP-1 BMP-2 BMP-3 BMD-1 BTR-60 BTR-70 BTR-80 BTR-82A BTR_D MTLB BRDM-2 BRDM-2_malyutka ZBD04A CHAP_BMP3_ERA
        AAV7 LAV-25 M-113
        M-2 Bradley| M1043 HMMWV Armament|M1045 HMMWV TOW|M1126 Stryker ICV|M1134 Stryker ATGM|CHAP_M1130 CHAP_M1296 CHAP_MATV
        MaxxPro_MRAP MCV-80 Marder TPZ VAB_Mephisto CHAP_FV101 CHAP_FV107 Cobra Tigr_233036 HL_DSHK HL_KORD HL_B8M1 tt_DSHK tt_KORD
        tt_B8M1 M2A1_halftrack M8_Greyhound Daimler_AC Sd_Kfz_234_2_Puma Sd_Kfz_251""",
    'artillery': """2B11 mortar|SAU 2-C9|SAU Akatsia|SAU Gvozdika|SAU Msta|SpGH_Dana Grad-URAL Grad_FDDM Smerch Smerch_HE Uragan_BM-27 M-109
        MLRS|MLRS FDDM| PLZ05 T155_Firtina L118_Unit CHAP_TOS1A CHAP_9K720_Cluster CHAP_9K720_HE CHAP_M142_ATACMS_M39A1
        CHAP_M142_ATACMS_M48 CHAP_M142_GMLRS_M30 CHAP_M142_GMLRS_M31 Scud_B v1_launcher hy_launcher Silkworm_SR M12_GMC M2A1-105
        LeFH_18-40-105 Pak40 Wespe124 SK_C_28_naval_gun""",
    'sam': """S_75M_Volhov SNR_75V RD_75 5p73 s-125 ln|snr s-125 tr|p-19 s-125 sr|Kub 1S91 str|Kub 2P25 ln|Osa 9A33 ln|S-300PS 40B6M
        tr|S-300PS 40B6MD sr| S-300PS 40B6MD sr_19J6|S-300PS 54K6 cp|S-300PS 5H63C 30H6_tr|S-300PS 5P85C ln|S-300PS 5P85D ln|S-300PS
        64H6E sr|S-200_Launcher RPC_5N62V RLS_19J6 SA-11 Buk CC 9S470M1|SA-11 Buk LN 9A310M1|SA-11 Buk SR 9S18M1|Tor 9A331|CHAP_TorM2
        CHAP_PantsirS1 2S6 Tunguska|Strela-1 9P31|Strela-10M3 SA-18 Igla manpad|SA-18 Igla comm|SA-18 Igla-S manpad|SA-18 Igla-S
        comm|Igla manpad INS|HQ-7_LN_P HQ-7_LN_SP HQ-7_STR_SP Hawk cwar|Hawk ln|Hawk pcp| Hawk sr|Hawk tr|Patriot AMG|Patriot
        ECS|Patriot EPP|Patriot cp|Patriot ln|Patriot str|NASAMS_Command_Post NASAMS_LN_B NASAMS_LN_C NASAMS_Radar_MPQ64F1
        CHAP_IRISTSLM_CP CHAP_IRISTSLM_LN CHAP_IRISTSLM_STR Roland ADS|Roland Radar|rapier_fsa_blindfire_radar rapier_fsa_launcher
        rapier_fsa_optical_tracker_unit M48 Chaparral|M1097 Avenger|M6 Linebacker|Soldier stinger|Stinger comm|Stinger comm dsr|Dog Ear
        radar""",
    'aaa': """ZSU-23-4 Shilka|ZSU_57_2 ZU-23 Closed Insurgent|ZU-23 Emplacement|ZU-23 Emplacement Closed|ZU-23 Insurgent|Ural-375
        ZU-23|Ural-375 ZU-23 Insurgent| HL_ZU-23 tt_ZU-23 S-60_Type59_Artillery KS-19 SON_9 Vulcan Gepard HEMTT_C-RAM_Phalanx bofors40
        fire_control Allies_Director M1_37mm M45_Quadmount QF_37_AA flak18 flak30 flak36 flak37 flak38 flak41 KDO_Mod40
        Flakscheinwerfer_37 Maschinensatz_33 Type_3_80mm_AA Type_88_75mm_AA Type_94_25mm_AA_Truck Type_96_25mm_AA""",
    'radar': """1L13 EWR|55G6 EWR|P14_SR FPS-117|FPS-117 Dome|FPS-117 ECS|FuMG-401 FuSe-65 GCI_station_MiG29 GPS_Spoofer_Blue
        GPS_Spoofer_Red""",
    'command': """Ural-375 PBU|SKP-11|ZIL-131 KUNG|Predator GCS|Predator TrojanSpirit|Sd_Kfz_2""",
    'infantry': """Infantry AK|Infantry AK Ins|Infantry AK ver2|Infantry AK ver3|Soldier AK|Soldier M249|Soldier M4|Soldier M4 GRG|Soldier
        RPG|Paratrooper AKS-74| Paratrooper RPG-16|JTAC soldier_mauser98 soldier_wwii_br_01 soldier_wwii_us""",
    'train': """Boxcartrinity|Coach a passenger|Coach a platform|Coach a tank blue|Coach a tank yellow|Coach cargo|Coach cargo
        open|DRG_Class_86
        DR_50Ton_Flat_Wagon ES44AH Electric locomotive|German_covered_wagon_G10 German_tank_wagon Locomotive Tankcartrinity Wellcarnsc""",
    'building': """Bunker Sandbox house1arm house2arm houseA_arm outpost outpost_road outpost_road_l outpost_road_r TACAN_beacon
        prmg_gp_beacon
        prmg_loc_beacon rsbn_beacon M30_CC""",
    'civilian': """IKARUS Bus|LAZ Bus|LiAZ Bus|Trolley bus|VAZ Car|gaz-66_civil kamaz_tent_civil ural_4230_civil_b ural_4230_civil_t
        ural_atz5_civil zil-131_civil r11_volvo_drivable""",
    'truck': """ATMZ-5 ATZ-10 ATZ-5 ATZ-60_Maz ATZ-60_TANK Bedford_MWD Blitz_36-6700A CCKW_353 CHAP_HX77 CHAP_HX81_Tractor CHAP_M1083
        CHAP_SLT50_Tractor CHAP_SLT50_Trailer GAZ-3307 GAZ-3308 GAZ-66 GD-20 HEMTT TFFT|Horch_901_typ_40_kfz_21 Hummer KAMAZ
        Truck|KrAZ6322 Kubelwagen_82 LARC-V Land_Rover_101_FC Land_Rover_109_S3 M 818|M4_Tractor M978 HEMTT Tanker|MAZ-6303
        MJ-1_drivable P20_drivable S_75_ZIL S_75_Zil_Trailer Sd_Kfz_7 TZ-22_KrAZ TZ-22_TANK TugHarlan_drivable Type_94_Truck
        Type_98_So_Da UAZ-469 Ural ATsP-6|Ural-375 Ural-4320 APA-5D|Ural-4320-31 Ural-4320T Willys_MB ZIL-135 ZIL-4331 ZiL-131
        APA-80|B600_drivable AA8 tacr2a generator_5i57 CHAP_Titan""",
}

# The types that DCS holds only with a module: without it, it puts a Leopard 2 there and says nothing. Seen in DCS 2.9.32.30490, on a
# computer that has neither, by putting every ground type of its editor and reading back what stood there.
MODULES = {
    'wwii': """Allies_Director CCKW_353 Centaur_IV Churchill_VII Cromwell_IV DRG_Class_86 DR_50Ton_Flat_Wagon Daimler_AC
        Elefant_SdKfz_184 Flakscheinwerfer_37 FuMG-401 FuSe-65 German_covered_wagon_G10 German_tank_wagon
        Horch_901_typ_40_kfz_21 JagdPz_IV Jagdpanther_G1 KDO_Mod40 Kubelwagen_82 LeFH_18-40-105 M10_GMC M12_GMC M1_37mm
        M2A1-105 M30_CC M45_Quadmount M4A4_Sherman_FF M4_Tractor M8_Greyhound Maschinensatz_33 Pak40 Pz_V_Panther_G QF_37_AA
        SK_C_28_naval_gun Sd_Kfz_2 Sd_Kfz_234_2_Puma Sd_Kfz_7 Stug_III Stug_IV SturmPzIV Tetrarch Tiger_I Tiger_II_H Wespe124
        Willys_MB fire_control flak30 flak36 flak37 flak38 flak41 soldier_mauser98 soldier_wwii_br_01 soldier_wwii_us
        v1_launcher""",
    'supercarrier': """Technician US Carrier Technician| US Carrier Technician Static Brown| US Carrier Technician Static Green|
        US Carrier Technician Static Purple| US Carrier Technician Static Red| US Carrier Technician Static White|
        US Carrier Technician Static Yellow|""",
}

# The types that the study does not name and that a mission often has: French, then English.
MORE_NAMES = {
    'RD_75': ('Radar de télémétrie RD-75', 'RD-75 range-finding radar'),
    'RLS_19J6': ('Radar de veille 19J6 (Tin Shield)', '19J6 search radar (Tin Shield)'),
    'RPC_5N62V': ('Radar de tir S-200 (Square Pair)', 'S-200 fire control radar (Square Pair)'),
    'S-200_Launcher': ('Lanceur S-200 (SA-5)', 'S-200 launcher (SA-5)'),
}

# The words of the English names that differ from the French ones; the French names come from the study of the years of service.
NAMES_EN = {
    'S_75M_Volhov': 'S-75M launcher (SA-2)',
    'SNR_75V': 'S-75 fire control radar (Fan Song)',
    'p-19 s-125 sr': 'P-19 radar (Flat Face)',
    '5p73 s-125 ln': 'S-125 launcher (SA-3)',
    'snr s-125 tr': 'S-125 fire control radar (Low Blow)',
    'Kub 1S91 str': 'Kub radar (SA-6)',
    'Kub 2P25 ln': 'Kub launcher (SA-6)',
    'S-300PS 5P85C ln': 'S-300PS 5P85S launcher',
    'S-300PS 5P85D ln': 'S-300PS 5P85D launcher',
    'S-300PS 40B6M tr': 'S-300 fire control radar on mast',
    'S-300PS 40B6MD sr': 'S-300 low altitude radar (Clam Shell)',
    'S-300PS 64H6E sr': 'S-300 search radar (Big Bird)',
    'S-300PS 54K6 cp': 'S-300 command post',
    'generator_5i57': '5I57 generator',
    'SA-11 Buk LN 9A310M1': 'Buk-M1 launcher (SA-11)',
    'SA-11 Buk SR 9S18M1': 'Buk search radar (Snow Drift)',
    'SA-11 Buk CC 9S470M1': 'Buk command post',
    'Dog Ear radar': 'PPRU-1 post (Dog Ear)',
    'ZU-23 Emplacement Closed': 'ZU-23 in position',
    'Ural-375 ZU-23': 'ZU-23 on truck',
    'S-60_Type59_Artillery': 'S-60 57 mm gun',
    'KS-19': 'KS-19 100 mm gun',
    'SON_9': 'SON-9 fire control radar (Fire Can)',
    '1L13 EWR': '1L13 Nebo-SV radar',
    'P14_SR': 'P-14 radar (Tall King)',
    'Infantry AK': 'Rifleman (AK)',
    'Soldier AK': 'Rifleman (AK), other countries',
    'ZU-23 Emplacement': 'ZU-23 in open position',
    'SA-18 Igla manpad': 'Igla shooter',
    '2B11 mortar': '2B11 120 mm mortar',
    'SAU Gvozdika': '2S1 Gvozdika 122 mm',
    'SAU Akatsia': '2S3 Akatsiya 152 mm',
    'Ural-375': 'Ural truck',
    'Ural-375 PBU': 'Command post on Ural',
    'ATZ-5': 'ATZ-5 tanker',
    'ATZ-10': 'ATZ-10 tanker',
    'Ural-4320 APA-5D': 'APA-5D ground power unit',
    'GAZ-66': 'GAZ-66 truck',
    'KAMAZ Truck': 'KamAZ truck',
    'ZIL-131 KUNG': 'ZIL-131 van',
    'ZiL-131 APA-80': 'APA-80 generator',
    'SKP-11': 'SKP-11 mobile control tower',
    'Hawk ln': 'Hawk launcher',
    'Hawk tr': 'Hawk illuminator',
    'Hawk sr': 'Hawk search radar (PAR)',
    'Hawk cwar': 'Hawk low altitude radar (CWAR)',
    'Hawk pcp': 'Hawk command post (PCP)',
    'Patriot ln': 'Patriot launcher',
    'Patriot str': 'Patriot radar',
    'Patriot ECS': 'Patriot engagement station (ECS)',
    'Patriot EPP': 'Patriot power plant (EPP)',
    'Patriot AMG': 'Patriot masts (AMG)',
    'Patriot cp': 'Patriot battery command post',
    'Roland Radar': 'Roland search radar',
    'rapier_fsa_launcher': 'Rapier launcher',
    'rapier_fsa_optical_tracker_unit': 'Rapier optical tracker',
    'rapier_fsa_blindfire_radar': 'Blindfire radar',
    'Soldier stinger': 'Stinger shooter',
    'bofors40': 'Bofors 40 mm',
    'M-109': 'M109 155 mm',
    'M 818': 'M818 5-ton truck',
    'M1043 HMMWV Armament': 'Armed Humvee',
    'M978 HEMTT Tanker': 'HEMTT tanker',
    'Soldier M4': 'Rifleman (M4)',
    'FPS-117': 'AN/FPS-117 radar',
    'FPS-117 ECS': 'AN/FPS-117 cabin',
    'Bunker': 'Bunker',
}

# The usual countries of each side: a start that the user changes, not a claim about history. A country that is in no list is neutral.
SIDES = {
    'coldWar': {
        'blue': [
            'CJTF Blue',
            'USA',
            'UK',
            'France',
            'Germany',
            'Canada',
            'Belgium',
            'The Netherlands',
            'Norway',
            'Denmark',
            'Italy',
            'Spain',
            'Greece',
            'Turkey',
            'Portugal',
            'Israel',
            'USAF Aggressors',
            'Australia',
            'New Zealand',
            'South Korea',
            'Japan',
        ],
        'red': [
            'CJTF Red',
            'USSR',
            'GDR',
            'Syria',
            'Poland',
            'Czech Republic',
            'Hungary',
            'Bulgaria',
            'Romania',
            'Cuba',
            'Vietnam',
            'North Korea',
            'Libya',
            'Iraq',
            'Russia',
            'Insurgents',
        ],
    },
    'modern': {
        'blue': [
            'CJTF Blue',
            'USA',
            'UK',
            'France',
            'Germany',
            'Canada',
            'Belgium',
            'The Netherlands',
            'Norway',
            'Denmark',
            'Italy',
            'Spain',
            'Greece',
            'Turkey',
            'Portugal',
            'Israel',
            'USAF Aggressors',
            'Australia',
            'New Zealand',
            'South Korea',
            'Japan',
            'Poland',
            'Czech Republic',
            'Slovakia',
            'Hungary',
            'Bulgaria',
            'Romania',
            'Croatia',
            'Slovenia',
            'Georgia',
            'Ukraine',
            'Finland',
            'Sweden',
        ],
        'red': [
            'CJTF Red',
            'Russia',
            'Syria',
            'Belarus',
            'Iran',
            'North Korea',
            'Cuba',
            'Venezuela',
            'Insurgents',
            'Abkhazia',
            'South Ossetia',
            'USSR',
            'GDR',
        ],
    },
}

ROLES = {
    'commandement': 'command',
    'caserne': 'barracks',
    'immeuble': 'building',
    'transport': 'transport',
    'usine': 'factory',
    'centrale': 'power',
    'eau': 'water',
    'relais': 'relay',
    'depot': 'depot',
    'carburant': 'fuel',
    'hangar': 'hangar',
    'bunker': 'bunker',
    'garde': 'guard',
}

BUILDINGS_EN = {
    '.Command Center': 'Command centre',
    'Military staff': 'Headquarters',
    'af_hq': 'Command building (Syria)',
    'FARP CP Blindage': 'Buried command post',
    'Barracks 2': 'Barracks',
    'house1arm': 'Armed barracks',
    'houseA_arm': 'Armed building',
    'Building01_PBR': 'Modern building 1',
    'Building02_PBR': 'Modern building 2',
    'Building04_PBR': 'Modern building 4',
    'Supermarket A': 'Department store',
    'Railway station': 'Railway station',
    'Workshop A': 'Workshop, factory',
    'Tech combine': 'Industrial plant',
    'Tech hangar A': 'Factory hall',
    'Repair workshop': 'Repair workshop',
    'Boiler-house A': 'Boiler house, small power station',
    'GeneratorF': 'Generator',
    'Electric power box': 'Substation',
    'Water tower A': 'Water tower',
    'Pump station': 'Pumping station',
    'Comms tower M': 'Radio relay',
    'TV tower': 'Television tower',
    'Warehouse': 'Warehouse',
    '.Ammunition depot': 'Ammunition depot',
    'Tank': 'Fuel tank',
    'Tank 2': 'Large fuel tank 2',
    'Tank 3': 'Large fuel tank 3',
    'Fuel tank': 'Small fuel tank',
    'Chemical tank A': 'Chemical tank',
    'Oil derrick': 'Derrick',
    'FARP Fuel Depot': 'Field fuel depot',
    'FARP Ammo Dump Coating': 'Ammunition under a net',
    'Hangar A': 'Metal hangar A',
    'Hangar B': 'Metal hangar B',
    'Shelter': 'Hardened aircraft shelter',
    'Bunker': 'Bunker 2',
    'Sandbox': 'Bunker 1',
    'outpost': 'Outpost',
    'house2arm': 'Armed watchtower',
}

# The statics that the group templates and the pads need and that are no target: type, category, shape, rate, role, names, size.
MORE_STATICS = [
    ['FARP', 'Heliports', 'FARPS', 100, 'helipad', {'fr': 'FARP, quatre plots', 'en': 'FARP, four pads'}, [60, 60]],
    ['FARP_SINGLE_01', 'Heliports', 'FARP_SINGLE_01', 100, 'helipad', {'fr': 'Plot aménagé', 'en': 'Built helicopter pad'}, [22, 22]],
    ['Invisible FARP', 'Heliports', 'invisiblefarp', 100, 'helipad', {'fr': 'Plot d’hélicoptère', 'en': 'Helicopter pad'}, None],
    ['FARP Tent', 'Fortifications', 'PalatkaB', 50, 'camp', {'fr': 'Tente', 'en': 'Tent'}, [6, 5]],
    ['Container brown', 'Fortifications', 'konteiner_brown', 100, 'depot', {'fr': 'Conteneur', 'en': 'Container'}, [6, 3]],
    ['Container white', 'Fortifications', 'konteiner_white', 100, 'depot', {'fr': 'Conteneur blanc', 'en': 'White container'}, [6, 3]],
]

# The crates of pydcs (`Cargos`): type, shape, rate, names, assumed size, mass in kg, whether that mass was seen in a real mission, and the
# least and the most kilograms that the DCS editor takes, read in its database.
CRATES = [
    ['ammo_cargo', 'ammo_box_cargo', 100, {'fr': 'Caisses de munitions', 'en': 'Ammunition crates'}, [2, 2], 1500, True, [1000, 2000]],
    ['barrels_cargo', 'barrels_cargo', 100, {'fr': 'Tonneaux', 'en': 'Barrels'}, [2, 2], 480, True, [100, 480]],
    ['m117_cargo', 'm117_cargo', 100, {'fr': 'Bombes M117', 'en': 'M117 bombs'}, [2, 2], 840, True, [840, 840]],
    ['container_cargo', 'bw_container_cargo', 100, {'fr': 'Conteneur à élinguer', 'en': 'Container to sling'}, [3, 2],
     1200, True, [100, 4000]],
    ['fueltank_cargo', 'fueltank_cargo', 100, {'fr': 'Réservoir à élinguer', 'en': 'Tank to sling'}, [4, 2], 2400, True, [800, 5000]],
    ['oiltank_cargo', 'oiltank_cargo', 100, {'fr': 'Cuve d’huile', 'en': 'Oil tank'}, [4, 2], 2300, False, [700, 5000]],
    ['iso_container_small', 'iso_container_small_cargo', 100, {'fr': 'Petit conteneur ISO', 'en': 'Small ISO container'}, [3, 2.4], 3000,
     True, [2200, 10000]],
    ['iso_container', 'iso_container_cargo', 100, {'fr': 'Conteneur ISO', 'en': 'ISO container'}, [6, 2.4], 3800, False, [3800, 10000]],
    ['M92_10Ft_Container', 'M92_Container_10ft', 1, {'fr': 'Conteneur de dix pieds', 'en': 'Ten-foot container'}, [3, 2.4],
     100, False, [100, 100]],
    ['uh1h_cargo', 'ab-212_cargo', 100, {'fr': 'Charge légère', 'en': 'Light load'}, [2, 2], 700, False, [100, 10000]],
    ['cds_crate', 'cds_crate', 1200, {'fr': 'Caisse larguable', 'en': 'Airdrop crate'}, [1.5, 1.5], 400, False, [400, 400]],
    ['cds_barrels', 'cds_barrels', 1200, {'fr': 'Tonneaux larguables', 'en': 'Airdrop barrels'}, [1.5, 1.5], 400, False, [400, 400]],
    ['463_Pallet', '463_Pallet', 100, {'fr': 'Palette 463L', 'en': '463L pallet'}, [2.7, 2.2], 112, False, [112, 112]],
    ['M92_MRE_Pallet', 'M92_Cargo01', 1, {'fr': 'Palette de rations', 'en': 'Ration pallet'}, [1.5, 1.5], 112, False, [112, 112]],
    ['M92_Ammo_Pallet', 'M92_Cargo03', 1, {'fr': 'Palette de munitions', 'en': 'Ammunition pallet'}, [1.5, 1.5], 112, False, [112, 112]],
    ['M92_Concrete_Barrier_Cargo', 'M92_barrierb', 1, {'fr': 'Barrière en béton', 'en': 'Concrete barrier'}, [3, 1],
     112, False, [112, 112]],
    ['f_bar_cargo', 'f_bar_cargo', 100, {'fr': 'Barrière en béton, profil F', 'en': 'Concrete barrier, F shape'}, [3, 1],
     823, False, [823, 823]],
    ['tetrapod_cargo', 'tetrapod_cargo', 100, {'fr': 'Tétrapode', 'en': 'Tetrapod'}, [2, 2], 5000, False, [5000, 5000]],
    ['pipes_small_cargo', 'pipes_small_cargo', 100, {'fr': 'Petits tuyaux', 'en': 'Small pipes'}, [6, 2], 4350, False, [4350, 4350]],
    ['pipes_big_cargo', 'pipes_big_cargo', 100, {'fr': 'Gros tuyaux', 'en': 'Big pipes'}, [6, 2], 4815, False, [4815, 4815]],
    ['trunks_small_cargo', 'trunks_small_cargo', 100, {'fr': 'Troncs courts', 'en': 'Short logs'}, [6, 2], 5000, False, [5000, 5000]],
    ['trunks_long_cargo', 'trunks_long_cargo', 100, {'fr': 'Troncs longs', 'en': 'Long logs'}, [12, 2], 4747, False, [4747, 4747]],
    ['l118', 'l118_cargo', 100, {'fr': 'Obusier L118', 'en': 'L118 howitzer'}, [6, 2], 1860, False, [100, 8100]],
    ['gbu_43b_airdrop', 'gbu_43_full', 100, {'fr': 'Bombe GBU-43', 'en': 'GBU-43 bomb'}, [9, 1], 10000, False, [10000, 10000]],
]

# What gives life to a stand or a camp, by hand or by the page: type, shape, rate, names, assumed size. Shapes and rates are those of pydcs.
RAMP = [
    ['FireExtinguisher01', 'M92_FireExtinguisher01', 1, {'fr': 'Extincteur', 'en': 'Fire extinguisher'}, [0.8, 0.5]],
    ['FireExtinguisher02', 'M92_FireExtinguisher02', 1, {'fr': 'Extincteur sur roues', 'en': 'Wheeled extinguisher'}, [1.2, 0.7]],
    ['FireExtinguisher03', 'M92_FireExtinguisher03', 1, {'fr': 'Extincteur de piste', 'en': 'Flight line extinguisher'}, [1.2, 0.7]],
    ['Ladder', 'M92_Ladder', 1, {'fr': 'Échelle d’accès', 'en': 'Boarding ladder'}, [1.5, 0.6]],
    ['TugHarlan', 'M92_TugHarlan', 1, {'fr': 'Tracteur de piste', 'en': 'Aircraft tug'}, [3.7, 1.4]],
    ['NF-2_LightOff01', 'M92_NF-2_LightOff01', 1, {'fr': 'Chariot d’éclairage', 'en': 'Light cart'}, [3.2, 1.6]],
    ['NF-2_LightOff02', 'M92_NF-2_LightOff02', 1, {'fr': 'Chariot d’éclairage replié', 'en': 'Folded light cart'}, [3.2, 1.6]],
    ['Cone01', 'M92_Cone01', 1, {'fr': 'Cône', 'en': 'Cone'}, [0.4, 0.4]],
    ['Cone02', 'M92_Cone02', 1, {'fr': 'Cône rayé', 'en': 'Striped cone'}, [0.4, 0.4]],
    ['Toolbox01', 'M92_Toolbox01', 1, {'fr': 'Caisse à outils', 'en': 'Toolbox'}, [0.9, 0.5]],
    ['Toolbox02', 'M92_Toolbox02', 1, {'fr': 'Servante d’atelier', 'en': 'Tool cabinet'}, [0.9, 0.5]],
    ['Oil Barrel', 'M92_Oilbarrel', 1, {'fr': 'Fût', 'en': 'Drum'}, [0.6, 0.6]],
    ['Cargo01', 'M92_Cargo01', 1, {'fr': 'Palette de vivres', 'en': 'Pallet of rations'}, [1.5, 1.5]],
    ['Cargo03', 'M92_Cargo03', 1, {'fr': 'Palette de caisses', 'en': 'Pallet of boxes'}, [1.5, 1.5]],
    ['Container_10ft', 'M92_Container_10ft', 1, {'fr': 'Petit conteneur de camp', 'en': 'Small camp container'}, [3, 2.4]],
    ['Container_20ft', 'M92_Container_20ft', 1, {'fr': 'Conteneur de camp', 'en': 'Camp container'}, [6.1, 2.4]],
    ['Windsock', 'H-Windsock_RW', 3, {'fr': 'Manche à air', 'en': 'Windsock'}, [2, 2]],
]

# What stands on the deck of an American ship, as the DCS editor wrote it in a real mission: type, category, shape (None: it writes none),
# rate, role, names, assumed size. A man wears the colour of his trade: that is his livery.
DECK = [
    ['CV_59_MD3', 'ADEquipment', None, 1, 'ramp', {'fr': 'Tracteur de pont', 'en': 'Deck tractor'}, [4.2, 2]],
    ['AS32-p25', 'ADEquipment', None, 1, 'ramp', {'fr': 'Camion incendie de pont', 'en': 'Deck fire truck'}, [4.7, 2.1]],
    ['us carrier tech', 'Personnel', 'carrier_tech_USA', 20, 'crew', {'fr': 'Homme de pont', 'en': 'Deck crewman'}, [0.6, 0.6]],
    ['Carrier Airboss', 'Personnel', 'carrier_airboss_USA', 20, 'crew', {'fr': 'Chef de pont', 'en': 'Air boss'}, [0.6, 0.6]],
]

# The inner German border of 1985 and, beyond it, that of Bavaria with Czechoslovakia, for the draw: the two sides are parted by it. In DCS
# metres (x, y), from one edge of the map to the other; where each part comes from is said in data/terrain/README.md.
FRONT_GERMANY = [
    (19200, -237700), (29700, -375700), (44900, -438900), (40300, -478300), (24100, -512800), (5200, -541300), (2800, -558100),
    (-21600, -594400), (-29300, -620000), (-34600, -628300), (-40300, -629100), (-44800, -636300), (-57000, -638400), (-58800, -635000),
    (-63100, -633100), (-64000, -629900), (-66000, -628000), (-70300, -627100), (-72600, -628600), (-75900, -628500), (-78000, -631400),
    (-77800, -636900), (-82200, -637500), (-85700, -642200), (-88900, -651100), (-95100, -652900), (-97500, -654900), (-98800, -648300),
    (-101000, -647000), (-105700, -646800), (-111900, -641800), (-116500, -635700), (-125200, -628900), (-127000, -625800),
    (-124800, -621600), (-128600, -618700), (-127900, -616900), (-138200, -610700), (-137500, -603000), (-143100, -595300),
    (-147800, -597100), (-156300, -608100), (-158400, -618900), (-155800, -620800), (-153300, -636300), (-155800, -637000),
    (-158200, -641600), (-159100, -653300), (-171500, -652200), (-173100, -649300), (-185400, -644700), (-190900, -644600),
    (-196800, -642700), (-201400, -647000), (-207800, -643900), (-212800, -639600), (-215100, -643900), (-220800, -643500),
    (-227500, -645400), (-230200, -644100), (-233500, -645400), (-237200, -643700), (-239900, -646600), (-241600, -651900),
    (-246200, -651000), (-245300, -672600), (-248300, -675700), (-248300, -679300), (-251700, -678400), (-254800, -675400),
    (-270100, -681600), (-275000, -681600), (-279500, -679100), (-289300, -677000), (-294700, -680900), (-296100, -690300),
    (-296300, -699800), (-300300, -702500), (-303200, -706800), (-304800, -713700), (-307400, -717600), (-308100, -724800),
    (-310600, -731400), (-313200, -734300), (-318500, -734000), (-322900, -730600), (-327000, -725000), (-332900, -720600),
    (-339400, -721000), (-345700, -724300), (-349300, -723900), (-351100, -721200), (-354200, -720700), (-356600, -722700),
    (-357500, -728700), (-360200, -734100), (-365300, -736100), (-372000, -742300), (-383300, -744200), (-389500, -749200),
    (-393200, -749900), (-392900, -748100), (-394700, -745000), (-393500, -743700), (-391900, -744900), (-390900, -744400),
    (-389900, -740300), (-391400, -736800), (-396900, -735900), (-398800, -738500), (-397500, -739300), (-403800, -738400),
    (-405600, -739400), (-403500, -734100), (-405200, -733700), (-408300, -730000), (-416800, -723100), (-418900, -718900),
    (-423700, -716900), (-434400, -704900), (-441600, -705000), (-446100, -702000), (-444600, -690000), (-434700, -692300),
    (-430800, -689000), (-430400, -684500), (-434200, -679900), (-437000, -666100), (-442400, -665900), (-445900, -662700),
    (-439100, -657100), (-425000, -655300), (-421300, -645400), (-435900, -637800), (-437200, -633100), (-436500, -617700),
    (-438500, -612600), (-437300, -608000), (-441300, -604900), (-445400, -605000), (-449800, -596900), (-450500, -597800),
    (-457800, -593600), (-477300, -590200), (-488000, -575500), (-498500, -572300), (-510100, -579500), (-528400, -576500),
    (-552800, -569700), (-565600, -555000), (-591300, -534900), (-635000, -490500), (-655600, -473100), (-659100, -432600),
    (-642200, -407500), (-617900, -403400), (-650400, -324700), (-660700, -240500),
]

# By theatre, of a new mission: the airfields that are the bullseye of the blue and of the red side, and the first view of the editor
# (on Germany the gap of Fulda, about 200 km wide; on the Caucasus the coast of Sukhumi, with the range behind it; on the Persian Gulf the
# strait of Hormuz, with both its shores; on Nevada the ranges north of Las Vegas; on
# Normandy the beaches, with the south of England; on the Marianas Guam to Saipan, and in 1944
# Saipan and Tinian).
# `front`, where there is one: the line that parts the two sides. `without`: the sorts of mission that the generator finds no place for, in
# none of hundreds of draws: between the jungle and the sea, two forces never see each other on open ground.
THEATRES = {
    'Caucasus': {'bullseyes': ['Kutaisi', 'Maykop-Khanskaya'], 'view': {'x': -205000, 'y': 620000, 'zoom': 1000000}},
    'GermanyCW': {'bullseyes': ['Frankfurt', 'Brandis'], 'view': {'x': -383400, 'y': -750650, 'zoom': 400000},
                  'front': FRONT_GERMANY},
    'MarianaIslands': {'bullseyes': ['Andersen AFB', 'Saipan Intl'], 'view': {'x': 95000, 'y': 45000, 'zoom': 1000000},
                       'without': ['support']},
    'MarianaIslandsWWII': {'bullseyes': ['Isley', 'Agana'], 'view': {'x': 180000, 'y': 98000, 'zoom': 400000},
                           'without': ['support', 'interdiction']},
    'Nevada': {'bullseyes': ['Nellis', 'Groom Lake'], 'view': {'x': -340000, 'y': -56000, 'zoom': 1000000}},
    'Normandy': {'bullseyes': ['Tangmere', 'Evreux'], 'view': {'x': 20000, 'y': -20000, 'zoom': 1000000}},
    'PersianGulf': {'bullseyes': ['Al Dhafra AFB', 'Bandar Abbas Intl'], 'view': {'x': -20000, 'y': -40000, 'zoom': 1000000}},
    'Syria': {'bullseyes': ['Akrotiri', 'Damascus'], 'view': {'x': -20000, 'y': 40000, 'zoom': 1000000}},
}

# Types that a country has in DCS and that no table describes: the one whose fuel, countermeasures and tasks they take.
FLIES_LIKE = {'F-16C': 'F-16C bl.50', 'FULCRUM-LAB': 'MiG-29 Fulcrum', 'MB-339A/PAN': 'MB-339APAN'}

# The aircraft that no player flies and whose type in DCS reads as an identifier: the name the page shows instead.
SHOWN_AIRCRAFT = {
    'A6E': 'A-6E',
    'CHAP_TigerUHT': 'Tiger UHT',
    'F-16C bl.50': 'F-16C Block 50',
    'F-16C bl.52d': 'F-16C Block 52D',
    'F4U-1D_CW': 'F4U-1D CW',
    'Falcon_Gyrocopter': 'Falcon Gyrocopter',
    'IL-76MD': 'Il-76MD',
    'IL-78M': 'Il-78M',
    'Ju-88A4': 'Ju 88 A-4',
    'KC130': 'KC-130',
    'KC135MPRS': 'KC-135 MPRS',
    'WingLoong-I': 'Wing Loong I',
    **{'Mirage-F1%s' % mark: 'Mirage F1%s' % mark
       for mark in 'AD AZ B BD BQ C C-200 CG CH CJ CK CR CT CZ DDA ED EDA EH EQ JA M-CE M-EE'.split()},
}
