/** A new mission: what DCS writes when one has just chosen a map, with nothing on it. */
import { newDoc } from './lua.js';
import { newState } from './state.js';
import { storedEntry } from './zip.js';
import { newStock } from './build.js';
import { Refusal } from './refusal.js';

const VERSION = 23; // the form of the missions of DCS 2.9
const ROLES = ['artillery_commander', 'instructor', 'observer', 'forward_observer'];
const LAYERS = ['Red', 'Blue', 'Neutral', 'Common', 'Author'];
const VIEWERS = ['Observer', 'Instructor', 'ForwardObserver', 'Spectrator', 'ArtilleryCommander', 'Pilot'];
const TEXTS = { descriptionText: 1, descriptionRedTask: 2, descriptionBlueTask: 3, descriptionNeutralsTask: 4, sortie: 5 };
const DIFFICULTY = {
  units: 'metric',
  labels: 0,
  map: true,
  externalViews: true,
  geffect: 'realistic',
  birds: 0,
  permitCrash: true,
  optionsView: 'optview_all',
  setGlobal: true,
  iconsTheme: 'nato',
  avionicsLanguage: 'native',
  easyFlight: false,
  easyCommunication: false,
  radio: false,
  immortal: false,
  fuel: false,
  weapons: false,
  padlock: false,
  miniHUD: false,
  RBDAI: true,
  tips: true,
  userMarks: true,
  userSnapView: true,
  spectatorExternalViews: true,
  reports: true,
  hideStick: false,
  controlsIndicator: true,
  cockpitVisualRM: false,
  cockpitStatusBarAllowed: false,
};

const each = (names, value) => Object.fromEntries(names.map((name) => [name, value]));
const keyOf = (text) => `DictKey_${text}_${TEXTS[text]}`;

/**
 * @param {object} tables  from `loadTables`
 * @param {{ theatre?: string, date?: { Year: number, Month: number, Day: number }, startS?: number, sides?: 'coldWar' | 'modern' }}
 *   [wanted]
 * @returns {import('./state.js').State}
 */
export function blankMission(
  tables,
  { theatre = 'Syria', date = { Year: 1985, Month: 6, Day: 1 }, startS = 8 * 3600, sides = 'coldWar' } = {},
) {
  const { theatres } = tables.theatres;
  if (!Object.hasOwn(theatres, theatre)) throw new Refusal('UNKNOWN_THEATRE', { theatre, allowed: Object.keys(theatres) });
  const place = theatres[theatre];
  const docs = {
    mission: newDoc('mission', missionOf({ theatre, place, date, startS, coalitions: coalitionsOf(tables, sides) })),
    options: newDoc('options', { playerName: 'Pilot', difficulty: DIFFICULTY }),
    warehouses: newDoc('warehouses', { airports: each(Object.keys(place.airports), newStock('NEUTRAL')), warehouses: {} }),
    dictionary: newDoc('dictionary', each(Object.keys(TEXTS).map(keyOf), '')),
    mapResource: newDoc('mapResource', {}),
  };
  return newState({ theatre, docs, files: [storedEntry('theatre', new TextEncoder().encode(theatre))] });
}

/** Every country has a side, or DCS asks to share them out when the mission is opened. */
function coalitionsOf({ countries }, preset) {
  const idOf = (name) => countries.countries[name].id,
    { blue, red } = countries.sides[preset];
  const rest = Object.keys(countries.countries).filter((name) => !blue.includes(name) && !red.includes(name));
  return { blue: blue.map(idOf), red: red.map(idOf), neutrals: rest.map(idOf) };
}

function missionOf({ theatre, place, date, startS, coalitions }) {
  const side = (name, bullseye) => ({ name, bullseye, nav_points: {}, country: {} });
  const results = { conditions: {}, actions: {}, func: {} },
    nobody = { neutrals: 0, blue: 0, red: 0 };
  return {
    version: VERSION,
    theatre,
    date,
    start_time: startS,
    currentKey: 1000,
    maxDictId: Object.keys(TEXTS).length,
    requiredModules: {},
    coalitions,
    coalition: {
      blue: side('blue', place.bullseyes.blue),
      red: side('red', place.bullseyes.red),
      neutrals: side('neutrals', { x: 0, y: 0 }),
    },
    ...Object.fromEntries(Object.keys(TEXTS).map((text) => [text, keyOf(text)])),
    ...each(['pictureFileNameR', 'pictureFileNameB', 'pictureFileNameN', 'pictureFileNameServer'], {}),
    map: { centerX: place.view.x, centerY: place.view.y, zoom: place.view.zoom },
    weather: WEATHER,
    groundControl: { isPilotControlVehicles: false, passwords: each(ROLES, {}), roles: each(ROLES, nobody) },
    forcedOptions: {},
    failures: {},
    goals: {},
    triggers: { zones: {} },
    trigrules: {},
    trig: each(['conditions', 'actions', 'func', 'funcStartup', 'events', 'custom', 'customStartup', 'flag'], {}),
    result: { total: 0, offline: results, blue: results, red: results },
    drawings: {
      layers: LAYERS.map((name) => ({ name, visible: true, objects: {} })),
      options: { hiddenOnF10Map: each(VIEWERS, { Neutral: false, Blue: false, Red: false }) },
    },
  };
}

const CALM = { speed: 0, dir: 0 };
const WEATHER = {
  atmosphere_type: 0,
  type_weather: 0,
  name: 'Clear',
  modifiedTime: true,
  season: { temperature: 20 },
  qnh: 760,
  groundTurbulence: 0,
  enable_fog: false,
  fog: { visibility: 0, thickness: 0 },
  enable_dust: false,
  dust_density: 0,
  visibility: { distance: 80000 },
  halo: { preset: 'auto' },
  cyclones: {},
  clouds: { base: 2500, thickness: 200, density: 0, iprecptns: 0 },
  wind: { atGround: CALM, at2000: CALM, at8000: CALM },
};
