/** The kinds of things that a crew can see, call out or be told to attack: the tree of the DCS editor. */

/** What each branch holds. A name that is not here is a leaf. */
const BRANCHES = {
  Air: ['Planes', 'Helicopters', 'UAVs'],
  Planes: ['Fighters', 'Multirole fighters', 'Bombers'],
  'Ground Units': ['Infantry', 'Fortifications', 'Armored vehicles', 'Artillery', 'Unarmed vehicles', 'Air Defence'],
  'Armored vehicles': ['Tanks', 'IFV', 'APC'],
  'Air Defence': ['AAA', 'SAM related'],
  'SAM related': ['SR SAM', 'MR SAM', 'LR SAM'],
  Naval: ['Ships', 'Submarines'],
  Ships: ['Aircraft Carriers', 'Cruisers', 'Destroyers', 'Frigates', 'Corvettes', 'Light armed ships', 'Unarmed ships'],
  Missile: ['Cruise missiles', 'Antiship Missiles', 'AA Missiles', 'AG Missiles', 'SA Missiles'],
};
const leavesOf = (name) => BRANCHES[name]?.flatMap(leavesOf) ?? [name];

/** Everything that can be named, in the order of the editor. */
export const CONTACTS = ['Air', 'Ground Units', 'Naval', 'Missile'].flatMap(leavesOf);

/** Those that a group can be told to attack: the word of the API, and that of DCS. */
const TARGETS = {
  air: 'Air',
  planes: 'Planes',
  fighters: 'Fighters',
  bombers: 'Bombers',
  helicopters: 'Helicopters',
  drones: 'UAVs',
  groundUnits: 'Ground Units',
  infantry: 'Infantry',
  fortifications: 'Fortifications',
  armour: 'Armored vehicles',
  artillery: 'Artillery',
  trucks: 'Unarmed vehicles',
  airDefence: 'Air Defence',
  antiAircraftGuns: 'AAA',
  missileSites: 'SAM related',
  ships: 'Ships',
};
export const TARGET_KINDS = Object.keys(TARGETS);

/** The fields that say what to look for, with what is left out, as the DCS editor writes them. */
export function lookFor(kinds) {
  const names = kinds.map((kind) => TARGETS[kind]),
    seen = new Set(names.flatMap(leavesOf));
  return { targetTypes: names, noTargetTypes: CONTACTS.filter((name) => !seen.has(name)), value: names.map((name) => `${name};`).join('') };
}

/** The words of the API for the names of DCS; a name that has none stays as it is. */
export const kindsOf = (names) => names.map((name) => TARGET_KINDS.find((kind) => TARGETS[kind] === name) ?? name);
