/** Which symbol stands for a group: that of its most telling unit. The map and the lists draw the same one. */
import { loadTables, typeInfo } from '../core/tables.js';

// from the most telling family to the least: a battery has more trucks than launchers
const FAMILIES = [
  ['sam', 'sam'], ['radar', 'radar'], ['aaa', 'aaa'], ['artillery', 'artillery'], ['tank', 'tank'], ['carrier', 'ifv'],
  ['infantry', 'infantry'], ['command', 'recon'], ['truck', 'logistics'], ['train', 'logistics'], ['civilian', 'logistics'],
];
const TASKS = { CAS: 'attack', CAP: 'fighter', 'Fighter Sweep': 'fighter', Intercept: 'fighter', 'Ground Attack': 'attack', 'Pinpoint Strike': 'attack',
  SEAD: 'attack', Transport: 'transport', AWACS: 'plane', Refueling: 'plane' };
const ATTACK_HELICOPTERS = /^(AH-|Mi-24|Mi-28|Ka-50|SA342|CHAP_Tiger)/;

/**
 * @param {import('../core/views.js').GroupView} group
 * @returns {string|null}  a kind of symbol() of rp.js, or null: a building, a ship or a thing without a symbol of its own
 */
export function symbolKind({ category, units, task }) {
  if (category === 'helicopter') return ATTACK_HELICOPTERS.test(units[0]?.type) ? 'attackHelicopter' : 'helicopter';
  if (category === 'plane') return TASKS[task] ?? 'plane';
  if (category === 'static') return staticKind(units[0]);
  if (category !== 'vehicle') return null;
  const tables = loadTables(), families = new Set(units.map(({ type }) => typeInfo(tables, 'vehicle', type)?.family));
  return FAMILIES.find(([family]) => families.has(family))?.[1] ?? null;
}

function staticKind(unit) {
  if (unit?.kind === 'Planes') return 'plane';
  if (unit?.kind === 'Helicopters') return 'helicopter';
  return unit?.kind === 'Heliports' ? 'farp' : null;
}
