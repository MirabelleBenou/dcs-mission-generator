/**
 * The air defence systems of DCS: which unit types make one, how far it shoots and sees. From data/threats.json of DCS Mission Plan, where
 * the sources are named (the unit database of DCS, pydcs), with its ids: a symbol that carries one shows its range in the Route Planner.
 *
 * @typedef {{ id: string, label: string, kind: 'site' | 'shoulder' | 'guns' | 'radar', fireM: number, detectM: number }} System
 */

import { loadTables } from '../core/tables.js';

/** id, name, kind, range of fire and of detection in metres, unit types. A radar that several systems share is also there on its own. */
const ROWS = [
  ['sa-2', 'SA-2', 'site', 43000, 160000, ['S_75M_Volhov', 'SNR_75V', 'RD_75', 'p-19 s-125 sr']],
  ['sa-3', 'SA-3', 'site', 18000, 160000, ['5p73 s-125 ln', 'snr s-125 tr', 'p-19 s-125 sr']],
  ['sa-5', 'SA-5', 'site', 255000, 400000, ['S-200_Launcher', 'RPC_5N62V', 'RLS_19J6', 'P14_SR']],
  ['sa-6', 'SA-6', 'site', 25000, 70000, ['Kub 2P25 ln', 'Kub 1S91 str']],
  ['sa-8', 'SA-8', 'site', 10300, 30000, ['Osa 9A33 ln']],
  ['sa-10', 'SA-10', 'site', 120000, 160000, ['S-300PS 5P85C ln', 'S-300PS 5P85D ln', 'S-300PS 40B6M tr', 'S-300PS 5H63C 30H6_tr',
    'S-300PS 64H6E sr', 'S-300PS 40B6MD sr', 'S-300PS 40B6MD sr_19J6', 'S-300PS 54K6 cp']],
  ['sa-11', 'SA-11', 'site', 50000, 100000, ['SA-11 Buk LN 9A310M1', 'SA-11 Buk SR 9S18M1', 'SA-11 Buk CC 9S470M1']],
  ['sa-15', 'SA-15', 'site', 12000, 25000, ['Tor 9A331']],
  ['sa-15-m2', 'SA-15 M2', 'site', 16000, 32000, ['CHAP_TorM2']],
  ['sa-19', 'SA-19', 'site', 8000, 18000, ['2S6 Tunguska']],
  ['sa-22', 'SA-22', 'site', 20000, 36000, ['CHAP_PantsirS1']],
  ['hawk', 'Hawk', 'site', 45000, 90000, ['Hawk ln', 'Hawk tr', 'Hawk sr', 'Hawk cwar', 'Hawk pcp']],
  ['patriot', 'Patriot', 'site', 100000, 160000, ['Patriot ln', 'Patriot str', 'Patriot cp', 'Patriot ECS', 'Patriot EPP', 'Patriot AMG']],
  ['nasams', 'NASAMS', 'site', 15000, 50000, ['NASAMS_LN_B', 'NASAMS_LN_C', 'NASAMS_Radar_MPQ64F1', 'NASAMS_Command_Post']],
  ['iris-t-slm', 'IRIS-T', 'site', 40000, 250000, ['CHAP_IRISTSLM_LN', 'CHAP_IRISTSLM_STR', 'CHAP_IRISTSLM_CP']],
  ['hq-7', 'HQ-7', 'site', 15000, 30000, ['HQ-7_LN_SP', 'HQ-7_LN_P', 'HQ-7_STR_SP']],
  ['roland', 'Roland', 'site', 8000, 35000, ['Roland ADS', 'Roland Radar']],
  ['rapier', 'Rapier', 'site', 6800, 30000, ['rapier_fsa_launcher', 'rapier_fsa_optical_tracker_unit', 'rapier_fsa_blindfire_radar']],
  ['sa-9', 'SA-9', 'site', 4200, 5000, ['Strela-1 9P31']],
  ['sa-13', 'SA-13', 'site', 5000, 8000, ['Strela-10M3']],
  ['chaparral', 'Chaparral', 'site', 8500, 10000, ['M48 Chaparral']],
  ['linebacker', 'Linebacker', 'site', 6000, 8000, ['M6 Linebacker']],
  ['avenger', 'Avenger', 'site', 6000, 5200, ['M1097 Avenger']],
  ['stinger', 'Stinger', 'shoulder', 6000, 5000, ['Soldier stinger', 'Stinger comm', 'Stinger comm dsr']],
  ['igla', 'Igla', 'shoulder', 4500, 5000, ['SA-18 Igla manpad', 'SA-18 Igla comm', 'Igla manpad INS']],
  ['igla-s', 'Igla-S', 'shoulder', 4500, 5000, ['SA-18 Igla-S manpad', 'SA-18 Igla-S comm']],
  ['zsu-23-4', 'ZSU-23-4', 'guns', 2500, 5000, ['ZSU-23-4 Shilka']],
  ['zu-23', 'ZU-23', 'guns', 2500, 5000, ['ZU-23 Emplacement Closed', 'ZU-23 Emplacement', 'Ural-375 ZU-23', 'ZU-23 Closed Insurgent',
    'Ural-375 ZU-23 Insurgent', 'ZU-23 Insurgent', 'HL_ZU-23', 'tt_ZU-23']],
  ['zsu-57-2', 'ZSU-57-2', 'guns', 7000, 5000, ['ZSU_57_2']],
  ['s-60', 'S-60', 'guns', 6000, 55000, ['S-60_Type59_Artillery', 'SON_9']],
  ['ks-19', 'KS-19', 'guns', 20000, 55000, ['KS-19', 'SON_9']],
  ['gepard', 'Gepard', 'guns', 4000, 15000, ['Gepard']],
  ['vulcan', 'Vulcan', 'guns', 2000, 5000, ['Vulcan']],
  ['c-ram', 'C-RAM', 'guns', 2000, 10000, ['HEMTT_C-RAM_Phalanx']],
  ['bofors-40', 'Bofors', 'guns', 2000, 0, ['bofors40']],
  ['flak-38', 'Flak 38', 'guns', 2500, 0, ['flak38']],
  ['flak-30', 'Flak 30', 'guns', 2500, 0, ['flak30']],
  ['flak-88', 'Flak 88', 'guns', 5000, 30000, ['flak18', 'flak36', 'flak37', 'flak41', 'KDO_Mod40']],
  ['qf-3-7', 'QF 3.7', 'guns', 9000, 30000, ['QF_37_AA', 'Allies_Director']],
  ['m1-37mm', 'M1', 'guns', 5700, 0, ['M1_37mm']],
  ['m45', 'M45', 'guns', 1500, 0, ['M45_Quadmount']],
  ['type-3-80mm', 'Type 3', 'guns', 6480, 10000, ['Type_3_80mm_AA']],
  ['type-88-75mm', 'Type 88', 'guns', 7800, 10000, ['Type_88_75mm_AA']],
  ['type-96-25mm', 'Type 96', 'guns', 3600, 10000, ['Type_96_25mm_AA', 'Type_94_25mm_AA_Truck']],
  ['1l13', '1L13', 'radar', 0, 300000, ['1L13 EWR']],
  ['55g6', '55G6', 'radar', 0, 400000, ['55G6 EWR']],
  ['fps-117', 'AN/FPS-117', 'radar', 0, 463000, ['FPS-117', 'FPS-117 Dome', 'FPS-117 ECS']],
  ['p-19', 'P-19', 'radar', 0, 160000, ['p-19 s-125 sr']],
  ['p-14', 'P-14', 'radar', 0, 400000, ['P14_SR']],
  ['big-bird', 'Big Bird', 'radar', 0, 160000, ['S-300PS 64H6E sr']],
  ['clam-shell', 'Clam Shell', 'radar', 0, 60000, ['S-300PS 40B6MD sr']],
  ['tin-shield', 'Tin Shield', 'radar', 0, 150000, ['S-300PS 40B6MD sr_19J6', 'RLS_19J6']],
  ['snow-drift', 'Snow Drift', 'radar', 0, 100000, ['SA-11 Buk SR 9S18M1']],
  ['dog-ear', 'Dog Ear', 'radar', 0, 35000, ['Dog Ear radar']],
  ['fire-can', 'Fire Can', 'radar', 0, 55000, ['SON_9']],
  ['freya', 'Freya', 'radar', 0, 160000, ['FuMG-401']],
  ['wurzburg', 'Würzburg', 'radar', 0, 60000, ['FuSe-65']],
];
const SYSTEMS = ROWS.map(([id, label, kind, fireM, detectM, types]) => ({
  system: Object.freeze({ id, label, kind, fireM, detectM }),
  types: new Set(types),
}));
const [RADARS, WEAPONS] = [true, false].map((radar) => SYSTEMS.filter(({ system }) => (system.kind === 'radar') === radar));
const RADAR_TYPES = new Set(RADARS.flatMap(({ types }) => [...types]));

/** The name of a system in a language: a ship has one in each. */
export const labelIn = (system, lang) => system.names?.[lang] ?? system.label;

const ships = new Map();

/** An armed ship is a system of its own, by its type. */
function shipSystem(type) {
  const { rangeM, name } = loadTables().ships.types[type] ?? {};
  if (!rangeM) return null;
  const made = { id: `ship-${type}`, label: name.en, names: name, kind: 'ship', fireM: rangeM, detectM: 0 };
  if (!ships.has(type)) ships.set(type, Object.freeze(made));
  return ships.get(type);
}

/** What a group of the mission shoots with: the systems of its units, or its armed ships. The longest reach first. */
export function systemsOfGroup({ category, units }) {
  if (category !== 'ship') return systemsOf(units.map(({ type }) => type));
  return [...new Set(units.map(({ type }) => type))].map(shipSystem).filter(Boolean).sort((a, b) => b.fireM - a.fireM);
}

/**
 * The systems that a list of unit types makes, the longest reach first. A search radar that belongs to a system that is there goes with it;
 * alone, it is a radar.
 * @param {string[]} types
 * @returns {System[]}
 */
export function systemsOf(types) {
  const weapons = WEAPONS.filter((s) => types.some((type) => s.types.has(type) && !RADAR_TYPES.has(type))),
    radars = RADARS.filter((r) => types.some((type) => r.types.has(type) && !weapons.some((w) => w.types.has(type))));
  return [...weapons, ...radars].map(({ system }) => system).sort((a, b) => b.fireM - a.fireM || b.detectM - a.detectM);
}
