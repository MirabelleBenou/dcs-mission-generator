/** Random operations on a mission, from a seed: the same seed gives the same ones. */
import { LAYOUT_NAMES } from '../../../src/core/layout.js';
import { MARCH_FORMATIONS } from '../../../src/core/route.js';
import { groups, zones } from '../../../src/core/views.js';

/** A stream of numbers in [0, 1) (mulberry32). */
export function stream(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COUNTRIES = [
  ['red', 'USSR'],
  ['red', 'Syria'],
  ['blue', 'USA'],
  ['blue', 'France'],
];
const VEHICLES = ['T-55', 'BMP-1', 'Ural-375', 'M-113', 'ZU-23 Emplacement'];

/** The name and the input of one operation on this state. Many are refused, and that is part of the game. */
export function randomOperation(state, random) {
  const pick = (list) => list[Math.floor(random() * list.length)],
    whole = (n) => Math.floor(random() * n),
    yes = () => random() < 0.5;
  const point = () => ({ x: Math.round((random() - 0.5) * 1e6) / 10, y: Math.round((random() - 0.5) * 2e6) / 10 });
  const all = groups(state),
    group = pick(all) ?? { id: 1, units: [{ id: 1 }], route: [] },
    unit = pick(group.units) ?? { id: 1 },
    zone = pick(zones(state)) ?? { id: 1 };
  const [side, country] = pick(COUNTRIES),
    groupId = group.id,
    index = whole(group.route.length + 1);
  const waypoint = () => ({
    pos: point(),
    ...(yes() && { formation: pick(MARCH_FORMATIONS) }),
    ...(yes() ? { speedKmh: 10 + whole(60) } : yes() && { etaS: whole(20000) }),
    ...(yes() && { name: `P${whole(99)}` }),
  });
  const ref = () =>
    pick([
      { kind: 'group', id: groupId },
      { kind: 'group', id: pick(all)?.id ?? 1 },
      { kind: 'unit', id: unit.id },
      { kind: 'zone', id: zone.id },
    ]);
  const refs = () => Array.from({ length: 1 + whole(3) }, ref);
  const makers = {
    add_group: () => ({
      side,
      country,
      pos: point(),
      units: [{ type: pick(VEHICLES), count: 1 + whole(6) }],
      layout: pick(LAYOUT_NAMES),
      route: Array.from({ length: whole(3) }, waypoint),
    }),
    add_static: () => ({
      side,
      country,
      type: pick(['Warehouse', 'Bunker', 'Tank', 'Mi-8MT']),
      pos: point(),
      headingDeg: whole(720) - 360,
      dead: yes(),
    }),
    add_flight: () => ({
      side,
      country,
      type: pick(['Mi-8MT', 'MiG-21Bis', 'F-5E-3']),
      count: 1 + whole(4),
      player: yes(),
      start: 'air',
      pos: point(),
      route: [{ pos: point(), altM: whole(5000) }],
    }),
    duplicate_objects: () => ({
      refs: refs()
        .filter((r) => r.kind !== 'unit')
        .concat({ kind: 'group', id: groupId }),
      to: point(),
      count: 1 + whole(2),
    }),
    move_objects: () => ({ refs: refs(), to: point(), route: pick(['shift', 'keep', 'loop']) }),
    rotate_objects: () => ({ refs: refs(), byDeg: whole(400) - 200, pivot: pick(['each', 'together']) }),
    arrange_units: () => ({ groupId, layout: pick(LAYOUT_NAMES), spacingM: 5 + whole(80) }),
    delete_objects: () => ({ refs: refs(), evenIfReferenced: yes() }),
    change_side: () => ({ groupId, country }),
    set_group: () => ({
      groupId,
      hiddenOnMap: yes(),
      ...(yes() && { name: `G "${whole(50)}" \\ é` }),
      ...(yes() && { lateActivation: yes() }),
      ...(yes() && { orders: { immortal: yes(), ...(yes() && { roe: 2 + whole(3) }), ...(yes() && { alarm: whole(3) }) } }),
    }),
    set_airbase: () => ({ airbaseId: pick([14, 16, 44]), side: pick(['blue', 'red', 'neutrals']) }),
    add_unit: () => ({ groupId, ...(yes() && { type: pick(VEHICLES) }) }),
    set_unit: () => ({
      unitId: unit.id,
      ...(yes() && { skill: pick(['Average', 'High', 'Client']) }),
      ...(yes() && { type: pick(VEHICLES) }),
      ...(yes() && { name: `U${whole(200)}` }),
    }),
    set_route: () => ({ groupId, points: Array.from({ length: whole(4) }, waypoint) }),
    add_waypoint: () => ({ groupId, point: waypoint(), ...(yes() && { afterIndex: index }) }),
    move_waypoint: () => ({ groupId, index, to: point() }),
    set_waypoint: () => ({
      groupId,
      index,
      ...(yes() ? { speedKmh: 1 + whole(100) } : { etaS: whole(9000) }),
      ...(yes() && { name: 'here' }),
    }),
    delete_waypoint: () => ({ groupId, index }),
    set_road_mode: () => ({ groupId, follow: yes() }),
    add_zone: () => ({ name: `Z${whole(99)}`, shape: 'circle', pos: point(), radiusM: 1 + whole(5000) }),
    set_zone: () => ({ zoneId: zone.id, radiusM: 1 + whole(900), hidden: yes() }),
    add_target: () => ({ kind: pick(['bridge', 'runway', 'free']), pos: point(), headingDeg: whole(360), lengthM: 50, widthM: 10 }),
    set_objective: () => (yes() ? { groupId } : {}),
    set_date_time: () => ({ startS: whole(86400) }),
    set_weather: () => ({ mode: 'simple', sky: pick(['clear', 'scattered', 'overcast', 'rain']), temperatureC: whole(40) }),
    set_briefing: () => ({ situation: `Line ${whole(99)}\nand « ${whole(9)} »` }),
  };
  const op = pick(Object.keys(makers));
  return [op, makers[op]()];
}
