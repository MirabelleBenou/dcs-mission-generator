/** Missions for the tests of src/export: made with the builders of the core, group by group. */
import { fromJS, setIn, assign, get } from '../../../src/core/lua.js';
import { blankMission } from '../../../src/core/blank.js';
import { insertGroup } from '../../../src/core/edit.js';
import { aircraftUnit, flightGroup, staticGroup, staticLook, vehicleGroup } from '../../../src/core/build.js';
import { newPoint } from '../../../src/core/route.js';
import { loadTables } from '../../../src/core/tables.js';
import { withMeta, withRoot } from '../../../src/core/state.js';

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
    const points = route.map(({ x, y, name: label = '', altM = 100, speedKmh = 200, etaS = 0 }, i) => {
      const lands = i === route.length - 1 && i > 0 && land,
        action = i === 0 ? start : lands ? 'Landing' : 'Turning Point';
      const airdromeId = i === 0 ? base : lands ? land : undefined;
      return newPoint({ x, y, name: label, alt: altM, alt_type: 'RADIO', speed: speedKmh / 3.6, ETA: etaS, action, airdromeId });
    });
    const group = flightGroup(tables, { id, name, category, type, units, start: points[0], lateActivation: late });
    group.route.points = points;
    if (task) group.task = task;
    return this.insert(side, category, group, meta);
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

/** The usual strike: a depot, what defends it, what is kept secret, and two flights that go there. `secrets` are the ids to look for. */
export function strike(options) {
  const m = new Mission(options),
    near = (north, east) => ({ x: GOAL.x + north, y: GOAL.y + east });
  const depot = m.building('red', GOAL, 'Tank', { name: 'Zebra', meta: { source: 'generated', role: 'objective' } });
  m.building('red', near(60, 20), '.Ammunition depot', { name: 'Zebra-2', meta: { source: 'generated', role: 'objective' } });
  m.objective({ group: depot });
  const told = [
    m.vehicles('red', near(1840, 2210), ['Osa 9A33 ln', 'Osa 9A33 ln', 'Ural-375'], { name: 'Falcon nest', meta: { role: 'airDefence' } }),
    m.vehicles('red', near(-420, 310), ['ZU-23 Emplacement', 'ZU-23 Emplacement'], { name: 'Hornet nest', meta: { role: 'airDefence' } }),
    m.vehicles('red', near(-9310, 8120), ['p-19 s-125 sr'], { name: 'Owl nest', meta: { role: 'airDefence' } }),
  ];
  const secrets = [
    m.vehicles('red', near(5210, -6170), ['BTR-80', 'Strela-10M3'], { name: 'Fox walk', meta: { role: 'patrol' } }),
    m.vehicles('red', near(-7133, -5377), ['ZSU-23-4 Shilka'], { name: 'Lone wolf', route: [near(-9133, -15377)] }),
    m.vehicles('red', near(3333, 7171), ['SA-18 Igla manpad'], { name: 'Night bite', late: true }),
    m.vehicles('red', near(6433, -3171), ['Tor 9A331'], { name: 'Quiet corner', hidden: true }),
    m.vehicles('red', near(-3219, -4871), ['T-55', 'T-55'], { name: 'Iron fist' }),
  ];
  const fighters = m.flight('red', 'High hawk', 'MiG-21Bis', 2, [near(-20111, 21777)], {
    player: false,
    start: 'Turning Point',
    meta: { role: 'fighters' },
  });
  m.vehicles('blue', near(-3010, -11040), ['M-60', 'M-60', 'M-113'], { name: 'Friends' });
  const way = [
    { ...HOME, etaS: 0 },
    { x: 99500, y: 103000, name: 'WP1', etaS: 420, speedKmh: 220 },
    { x: 86500, y: 121500, name: 'IP', etaS: 840, speedKmh: 220 },
    { ...near(120, -80), name: 'OBJ', etaS: 1020, speedKmh: 200 },
    { x: 95200, y: 131800, name: 'WP4', etaS: 1500, speedKmh: 230 },
    { ...HOME, etaS: 2400, speedKmh: 230 },
  ];
  m.flight('blue', 'HIND 1', 'Mi-24P', 2, way, { base: 38, stands: [0, 1] });
  m.flight('blue', 'HIND 2', 'Mi-24P', 2, way, { base: 38, stands: [2, 3] });
  return Object.assign(m, { told, secrets, fighters, depot });
}
