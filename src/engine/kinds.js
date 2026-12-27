/** What a mission may be about, and the groups each camp draws from. */

/**
 * `templates`: we place it; `onMap`: DCS already drew it, and we only point at it.
 * The first template in use that year is preferred; the next ones are cheaper or older.
 */
export const OBJECTIVES = {
  depot: { east: ['east-depot'], nato: ['nato-depot'] },
  commandPost: { east: ['east-command-post'], nato: ['nato-command-post'] },
  artillery: { east: ['east-artillery'], nato: ['nato-artillery'] },
  farp: { east: ['east-farp'], nato: ['nato-farp'] },
  samSite: {
    east: {
      coldWar: ['east-sa6', 'east-sa3', 'east-sa8', 'east-air-defence'],
      modern: ['east-sa11', 'east-sa6', 'east-sa15', 'east-sa8', 'east-air-defence-modern'],
    },
    nato: { coldWar: ['nato-hawk', 'nato-roland', 'nato-rapier'], modern: ['nato-hawk', 'nato-roland', 'nato-rapier'] },
  },
  earlyWarning: { east: ['east-early-warning'], nato: ['nato-early-warning'] },
  factory: { east: ['site-factory'], nato: ['site-factory'] },
  powerPlant: { east: ['site-power-plant'], nato: ['site-power-plant'] },
  fuelDepot: { east: ['site-fuel-depot'], nato: ['site-fuel-depot'] },
  radioRelay: { east: ['site-radio-relay'], nato: ['site-radio-relay'] },
  building: { onMap: true },
  bridge: { onMap: true },
  runway: { onMap: true },
  armour: { east: ['east-tanks'], nato: ['nato-tanks'] },
  mechanised: { east: ['east-motorised'], nato: ['nato-mechanised'] },
  convoy: { east: ['east-convoy'], nato: ['nato-convoy'] },
};

/** The thirteen objectives of a strike. */
export const OBJECTIVE_KINDS = [
  'depot', 'commandPost', 'artillery', 'farp', 'samSite', 'earlyWarning', 'factory', 'powerPlant', 'fuelDepot', 'radioRelay', 'building',
  'bridge', 'runway',
];

/** What defends an objective, by family of equipment and period; the first in use that year wins. */
export const DEFENCES = {
  east: {
    close: ['east-outpost', 'east-motorised'],
    medium: { coldWar: ['east-sa6', 'east-sa3'], modern: ['east-sa11', 'east-sa6'] },
    short: { coldWar: ['east-sa8'], modern: ['east-sa15', 'east-sa8'] },
    guns: { coldWar: ['east-air-defence', 'east-s60'], modern: ['east-air-defence-modern', 'east-air-defence'] },
    light: ['east-zu23'],
    earlyWarning: ['east-early-warning'],
    patrol: ['east-motorised'],
    convoy: ['east-convoy'],
    decoy: ['east-convoy'],
    escort: ['east-escort'],
    line: ['east-motorised'],
  },
  nato: {
    close: ['nato-mechanised'],
    medium: ['nato-hawk'],
    short: { coldWar: ['nato-roland', 'nato-rapier'], modern: ['nato-rapier', 'nato-roland'] },
    guns: { coldWar: ['nato-vulcan', 'nato-avenger', 'nato-bofors'], modern: ['nato-avenger', 'nato-vulcan'] },
    light: ['nato-avenger', 'nato-vulcan', 'nato-bofors'],
    earlyWarning: ['nato-early-warning'],
    patrol: ['nato-mechanised'],
    convoy: ['nato-convoy'],
    decoy: ['nato-convoy'],
    escort: ['nato-escort'],
    line: ['nato-mechanised'],
  },
};

/** The equipment each side fights with. */
export const FAMILY_OF = { red: 'east', blue: 'nato' };

/** A list that may depend on the period. */
export const forPeriod = (list, period) => (Array.isArray(list) ? list : list[period]);
