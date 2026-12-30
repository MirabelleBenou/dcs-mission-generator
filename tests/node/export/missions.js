/** Missions for the tests of src/export: made with the builders of the core, group by group. */
import { fromJS, setIn, assign, get } from '../../../src/core/lua.js';
import { blankMission } from '../../../src/core/blank.js';
import { insertGroup } from '../../../src/core/edit.js';
import { aircraftUnit, flightGroup, staticGroup, staticLook, vehicleGroup } from '../../../src/core/build.js';
import { newPoint } from '../../../src/core/route.js';
import { loadTables } from '../../../src/core/tables.js';
import { indexOf } from '../../../src/core/walk.js';
import { withMeta, withRoot } from '../../../src/core/state.js';
import { diceOf } from '../../../src/export/dice.js';

export const tables = loadTables();
const COUNTRY = { blue: 'USA', red: 'USSR' };

/** A mission on which groups are put one after the other. The ids are far from any other number of a file: a test can look for them. */
export class Mission {
  constructor({ theatre = 'Syria', date = { Year: 1986, Month: 5, Day: 14 }, startS = 5.5 * 3600, title = 'VENT ROUGE' } = {}) {
    this.state = blankMission(tables, { theatre: 'Syria', date, startS });
    if (theatre !== 'Syria') this.state = Object.freeze({ ...this.state, theatre });
    this.nextId = 700001;
    this.text('sortie', title);
  }

  root(change) {
    this.state = withRoot(this.state, 'mission', change(this.state.docs.mission.root));
    return this;
  }

  text(field, value) {
    const key = get(this.state.docs.mission.root, field);
    this.state = withRoot(this.state, 'dictionary', setIn(this.state.docs.dictionary.root, [key], value));
    return this;
  }

  weather(changes) {
    return this.root((root) => setIn(root, ['weather'], assign(get(root, 'weather'), changes)));
  }

  insert(side, category, table, meta) {
    this.state = insertGroup({ tables }, this.state, { side, country: COUNTRY[side], category }, fromJS(table), meta);
    return table.groupId;
  }

  /** A ground group: `types` around `at`, then its route. */
  vehicles(side, at, types, { name, meta, route = [], hidden = false, late = false } = {}) {
    const id = this.nextId++,
      groupName = name ?? `${side} group ${id}`;
    const units = types.map((type, i) => ({
      id: this.nextId++,
      name: `${groupName}-${i + 1}`,
      type,
      x: at.x + 37 * i,
      y: at.y - 23 * i,
      headingDeg: 0,
    }));
    const table = vehicleGroup({ id, name: groupName, units, lateActivation: late });
    table.hidden = hidden;
    table.route.points.push(...route.map(({ x, y }) => newPoint({ x, y, speed: 11, action: 'On Road' })));
    return this.insert(side, 'vehicle', table, meta);
  }

  building(side, at, type, { name, meta } = {}) {
    const id = this.nextId++,
      unitId = this.nextId++,
      groupName = name ?? `${side} static ${id}`;
    const names = { name: groupName, unitName: groupName },
      table = staticGroup({ id, unitId, ...names, type, look: staticLook(tables, type), ...at, headingDeg: 0 });
    return this.insert(side, 'static', table, meta);
  }

  /** A flight: `route` gives its points, the first one where it starts. */
  flight(side, name, type, count, route, options = {}) {
    const { player = true, start = 'From Parking Area', base, land = base, stands, task, meta, late, radios } = options;
    const id = this.nextId++,
      category = tables.aircraft.types[type]?.helicopter ? 'helicopter' : 'plane',
      [first] = route;
    const units = Array.from({ length: count }, (_, i) =>
      aircraftUnit(tables, {
        id: this.nextId++,
        name: `${name}-${i + 1}`,
        type,
        category,
        x: first.x + 60 * i,
        y: first.y,
        headingDeg: 0,
        skill: player ? 'Client' : 'High',
        onboard: String(41 + i),
        callsign: { 1: 1, 2: 1, 3: i + 1, name: `Enfield1${i + 1}` },
        place: stands ? { parking: stands[i], parking_id: String(stands[i] + 17) } : {},
      }),
    );
    if (radios) units.forEach((unit) => (unit.Radio = radios));
    const points = route.map(({ x, y, name: label = '', altM = 100, speedKmh = 200, etaS = 0, isHeld }, i) => {
      const lands = i === route.length - 1 && i > 0 && land,
        action = i === 0 ? start : lands ? 'Landing' : 'Turning Point';
      const airdromeId = i === 0 ? base : lands ? land : undefined;
      const hour = { ETA: etaS, ...(isHeld && { ETA_locked: true }) };
      return newPoint({ x, y, name: label, alt: altM, alt_type: 'RADIO', speed: speedKmh / 3.6, ...hour, action, airdromeId });
    });
    const group = flightGroup(tables, { id, name, category, type, units, start: points[0], lateActivation: late });
    group.route.points = points;
    if (task) group.task = task;
    return this.insert(side, category, group, meta);
  }

  /** Gives a unit of a flight, by its place from 0, to somebody else. */
  skill(groupId, place, skill) {
    const { path } = indexOf(this.state.docs.mission.root).groups.get(groupId);
    return this.root((root) => setIn(root, [...path, 'units', place + 1, 'skill'], skill));
  }

  objective(objective) {
    this.state = withMeta(this.state, { objective });
    return this;
  }

  target(target) {
    const id = this.state.meta.targets.length + 1;
    this.state = withMeta(this.state, { targets: [...this.state.meta.targets, { id, source: 'placed', ...target }] });
    return this.objective({ target: id });
  }

  corrected(briefing) {
    this.state = withMeta(this.state, { briefing });
    return this;
  }
}

export const HOME = { x: 103485.98, y: 82766.67 };
export const GOAL = { x: 78123.4, y: 128321.7 };

const near = (north, east) => ({ x: GOAL.x + north, y: GOAL.y + east });
export const ROUTE = [
  { ...HOME, etaS: 0 },
  { x: 99500, y: 103000, name: 'WP1', etaS: 420, speedKmh: 220 },
  { x: 86500, y: 121500, name: 'IP', etaS: 840, speedKmh: 220 },
  { ...near(120.5, -80.5), name: 'OBJ', etaS: 1020, speedKmh: 200 },
  { x: 95200, y: 131800, name: 'WP4', etaS: 1500, speedKmh: 230 },
  { ...HOME, etaS: 2400, speedKmh: 230 },
];

/** A depot, what is known of its defence, and friends. */
export function defended(options) {
  const m = new Mission(options),
    ours = { source: 'generated', role: 'objective' };
  m.objective({ group: m.building('red', GOAL, 'Tank', { name: 'Zebra', meta: ours }) });
  m.building('red', near(60.5, 20.5), '.Ammunition depot', { name: 'Zebra stock', meta: ours });
  const defence = (name) => ({ name, meta: { role: 'airDefence' } });
  m.vehicles('red', near(1840.5, 2210.5), ['Osa 9A33 ln', 'Osa 9A33 ln', 'Ural-375'], defence('Falcon nest'));
  m.vehicles('red', near(-420.5, 310.5), ['ZU-23 Emplacement', 'ZU-23 Emplacement'], defence('Hornet nest'));
  m.vehicles('red', near(-9310.5, 8120.5), ['p-19 s-125 sr'], defence('Owl nest'));
  m.vehicles('blue', near(-3010.5, -11040.5), ['M-60', 'M-60', 'M-113'], { name: 'Friends' });
  return m;
}

/** The usual strike: a depot with its defence, and two flights that go there. */
export function strike(options) {
  const m = defended(options);
  m.flight('blue', 'HIND 1', 'Mi-24P', 2, ROUTE, { base: 38, stands: [0, 1] });
  m.flight('blue', 'HIND 2', 'Mi-24P', 2, ROUTE, { base: 38, stands: [2, 3] });
  return m;
}

/** What `known` keeps for itself: a patrol, a column, an ambush, a group hidden on the map, plain troops, fighters. */
export function addSecrets(m) {
  m.vehicles('red', near(5210.5, -6170.5), ['BTR-80', 'Strela-10M3'], { name: 'Fox walk', meta: { role: 'patrol' } });
  m.vehicles('red', near(-7133.5, -5377.5), ['ZSU-23-4 Shilka'], { name: 'Lone wolf', route: [near(-9133, -15377)] });
  m.vehicles('red', near(3333.5, 7171.5), ['SA-18 Igla manpad'], { name: 'Night bite', late: true });
  m.vehicles('red', near(6433.5, -3171.5), ['Tor 9A331'], { name: 'Quiet corner', hidden: true });
  m.vehicles('red', near(-3219.5, -4871.5), ['T-55', 'T-55'], { name: 'Iron fist' });
  const flying = { player: false, start: 'Turning Point', late: true, task: 'CAP' };
  m.flight('red', 'High hawk', 'MiG-21Bis', 2, [near(-20111.5, 21777.5)], flying);
  return m;
}

// ---------------------------------------------------------------- missions at random

/** Names of places that ask for every form of « de » and « à ». */
export const PLACES = {
  towns: [
    { name: 'Homs', x: 60000, y: 110000 },
    { name: 'Aleppo', nameFr: 'Alep', x: 126000, y: 122000 },
    { name: 'Al Qusayr', x: 20000, y: 98000 },
    { name: 'Cairo', nameFr: 'Le Caire', x: 80000, y: 160000 },
    { name: 'Les Milles', x: 40000, y: 140000 },
    { name: 'SAA 7th Division', x: 78000, y: 128000 },
  ],
  airfields: [],
};
const GROUND = [
  ['T-55', 'T-55', 'T-55'],
  ['BMP-2', 'BMP-2', 'T-72B'],
  ['SAU Gvozdika', 'SAU Gvozdika', 'Ural-375'],
  ['Ural-375', 'Ural-375', 'ATZ-10', 'BTR-80'],
  ['Infantry AK', 'Infantry AK', '2B11 mortar'],
  ['Kub 1S91 str', 'Kub 2P25 ln', 'Kub 2P25 ln'],
  ['ZU-23 Emplacement Closed', 'Ural-375'],
  ['1L13 EWR'],
  ['Osa 9A33 ln'],
  ['SA-18 Igla manpad'],
  ['Ural-375 PBU', 'ZIL-131 KUNG'],
  ['KS-19', 'KS-19', 'SON_9'],
];
const SKIES = [
  { clouds: { base: 2500, thickness: 200, density: 0, iprecptns: 0 } },
  { clouds: { base: 1234, thickness: 200, density: 7, iprecptns: 2 } },
  { clouds: { base: 800, thickness: 200, density: 9, iprecptns: 1 } },
  { clouds: { base: 1680, thickness: 200, density: 0, iprecptns: 0, preset: 'Preset13' } },
  { clouds: { base: 900, thickness: 200, density: 0, iprecptns: 0, preset: 'RainyPreset1' } },
  { clouds: { base: 900, thickness: 200, density: 0, iprecptns: 0, preset: 'A preset of tomorrow' } },
  { atmosphere_type: 1 },
];
const STARTS = [
  { base: 38, stands: [0, 1, 2, 3] },
  { base: 38, stands: [0], start: 'From Parking Area Hot' },
  { base: 38, land: 14, start: 'From Runway' },
  { start: 'From Ground Area' },
  { start: 'From Ground Area Hot', land: 1 },
  { start: 'Turning Point' },
];

/** A mission drawn from a number: the same number gives the same one. What it has is what a mission can have, not what a good one has. */
export function randomMission(n) {
  const dice = diceOf(`mission ${n}`),
    upTo = (most) => Math.floor(dice() * most),
    pick = (list) => list[upTo(list.length)],
    maybe = (share) => dice() < share;
  const near = (reach) => ({ x: GOAL.x + (dice() - 0.5) * 2 * reach, y: GOAL.y + (dice() - 0.5) * 2 * reach });
  const m = new Mission({
    date: { Year: 1965 + upTo(55), Month: 1 + upTo(12), Day: 1 + upTo(28) },
    startS: upTo(1440) * 60,
    title: maybe(0.1) ? '' : `NOM ${n}`,
  });
  const [ours, theirs] = maybe(0.5) ? ['blue', 'red'] : ['red', 'blue'],
    wind = () => ({ speed: upTo(3) * upTo(12), dir: upTo(360) });
  m.weather({ ...pick(SKIES), season: { temperature: upTo(45) - 12 }, qnh: 735 + upTo(45) });
  m.weather({ wind: { atGround: wind(), at2000: wind(), at8000: wind() } });
  if (maybe(0.2)) m.weather({ enable_fog: true, fog: { visibility: 200 + upTo(6000), thickness: 100 + upTo(300) } });
  else if (maybe(0.1)) m.weather({ enable_dust: true, dust_density: 300 + upTo(2700) });

  const at = near(3000),
    route = maybe(0.3) ? [near(15000), near(15000)] : [];
  const kind = pick(['none', 'template', 'group', 'group', 'static', 'static', 'target', 'target', 'ours']);
  if (kind === 'template') {
    const { id } = pick([...tables.templates.templates, ...tables.templates.sites]);
    m.objective({ group: m.vehicles(theirs, at, pick(GROUND), { route, meta: { role: 'objective', template: id } }) });
  } else if (kind === 'group') m.objective({ group: m.vehicles(theirs, at, pick(GROUND), { route }) });
  else if (kind === 'ours') m.objective({ group: m.vehicles(ours, at, pick(GROUND)) });
  else if (kind === 'static') {
    const type = pick([...Object.keys(tables.statics.types), 'Mi-24P', 'MiG-21Bis']);
    m.objective({ group: m.building(theirs, at, type) });
  }
  else if (kind === 'target') {
    const size = maybe(0.7) ? { headingDeg: upTo(360), lengthM: 20 + upTo(3000), widthM: maybe(0.5) ? 12 : null } : {};
    m.target({ kind: pick(['bridge', 'building', 'runway', 'free']), ...at, ...size, airfieldId: maybe(0.5) ? 1 + upTo(40) : null });
  }
  const beside = { x: at.x + 90, y: at.y };
  if (kind !== 'none' && kind !== 'ours' && maybe(0.5)) m.building(theirs, beside, 'Tank', { meta: { role: 'objective' } });

  for (let i = upTo(7); i > 0; i--) {
    const patrol = maybe(0.3);
    m.vehicles(theirs, near(pick([2000, 9000, 40000])), pick(GROUND), {
      name: `Secret ${n} ${i}`,
      route: patrol ? [near(20000)] : [],
      hidden: maybe(0.15),
      late: maybe(0.2),
      meta: maybe(0.7) ? { role: patrol ? 'patrol' : 'airDefence' } : undefined,
    });
  }
  if (maybe(0.4)) {
    const patrol = { player: false, start: 'Turning Point', task: 'CAP' };
    m.flight(theirs, `Bandit ${n}`, pick(['MiG-21Bis', 'F-5E-3']), 2, [near(40000)], patrol);
  }
  for (let i = upTo(5); i > 0; i--) m.vehicles(ours, near(18000), pick(GROUND));

  for (let i = 1 + upTo(4); i > 1; i--) {
    const start = pick(STARTS),
      home = { ...HOME, etaS: 0 },
      way = Array.from({ length: upTo(5) }, (_, k) => ({ ...near(30000), etaS: 600 * (k + 1), name: maybe(0.5) ? `P${k}` : '' })),
      goal = maybe(0.8) ? [{ x: at.x + upTo(400), y: at.y - upTo(400), etaS: 3600, name: 'OBJ' }] : [];
    const points = [home, ...way, ...goal, ...(maybe(0.8) ? [{ ...HOME, etaS: maybe(0.9) ? 5400 : 0 }] : [])];
    const more = { task: pick(['CAS', 'CAP', 'SEAD', 'Nothing', undefined]) };
    m.flight(ours, `VOL ${n}-${i}`, pick(['Mi-24P', 'Mi-8MT', 'F-4E-45MC', 'UH-1H']), 1 + upTo(4), points, { ...start, ...more });
  }
  for (let i = upTo(3); i > 0; i--) {
    const points = [HOME, near(30000), { x: at.x, y: at.y }, HOME].map((p, k) => ({ ...p, etaS: maybe(0.8) ? 900 * k : 0 })),
      task = pick(['CAS', 'CAP', 'SEAD', 'AWACS', 'Refueling', 'Transport', 'Escort', 'Reconnaissance', 'AFAC', 'Nothing', undefined]);
    m.flight(ours, `AILE ${n}-${i}`, pick(['F-4E-45MC', 'MiG-21Bis', 'E-3A']), 1 + upTo(4), points, { player: false, task, base: 38 });
  }
  if (maybe(0.1)) m.weather({ fog2: { mode: 2 } });
  else if (maybe(0.3)) {
    const moment = (time) => [time, maybe(0.3) ? 0 : 50 + upTo(9000), 50 + upTo(400)];
    m.weather(fogOf([0, 1800, 3600, 7200].map(moment)));
  }
  return m;
}

/** The fog in the form that DCS keeps: at each hour, in seconds from the start, how far one sees and how thick it is. */
export const fogOf = (moments) => ({
  fog2: {
    mode: 4,
    manual: Object.fromEntries(moments.map(([time, visibility, thickness], i) => [i + 1, { time, visibility, thickness }])),
  },
});
