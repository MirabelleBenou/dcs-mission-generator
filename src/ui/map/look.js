/** What the things of a mission look like: a colour for the side, a shape for what it is (chapter "Map" of the design guide, K3 to K5). */
import { typeInfo } from '../../core/tables.js';
import { display, symbol } from '../rp.js';

export const SIDE_COLOURS = { blue: '#1f5fa8', red: '#b3261e', neutrals: '#5b7a3a' };
export const INK = '#1a1a1a';
export const PAPER = '#f4ecd8';

const SYMBOL_PX = 30;
const OBJECTIVE_PX = 38;
// one launcher among trucks makes a missile site, one gun among tanks does not make a flak battery
const FAMILIES = {
  sam: { kind: 'sam', weight: 3 }, radar: { kind: 'radar', weight: 2 }, aaa: { kind: 'aaa', weight: 1.5 },
  artillery: { kind: 'artillery', weight: 1 }, tank: { kind: 'tank', weight: 1 }, carrier: { kind: 'mechanized', weight: 1 },
  infantry: { kind: 'infantry', weight: 0.5 }, command: { kind: 'logistics', weight: 0.3 }, truck: { kind: 'logistics', weight: 0.2 },
};
const OTHER_FAMILY = { kind: 'logistics', weight: 0.1 };
const FIGHTER_TASKS = ['CAP', 'Intercept', 'Fighter Sweep', 'Escort'];
const ATTACK_TASKS = ['CAS', 'Ground Attack', 'Pinpoint Strike', 'SEAD', 'Antiship Strike', 'Runway Attack', 'AFAC'];

/** The kind of symbol() that says what a group is. @param {import('../../core/views.js').GroupView} group */
export function symbolKind({ category, task, units }, tables) {
  if (category === 'plane') return kindOfPlane(task);
  if (category === 'helicopter') return task === 'Transport' ? 'helicopter' : 'attackHelicopter';
  const sums = {};
  for (const { type } of units) {
    const { kind, weight } = FAMILIES[typeInfo(tables, 'vehicle', type)?.family] ?? OTHER_FAMILY;
    sums[kind] = (sums[kind] ?? 0) + weight;
  }
  return Object.keys(sums).reduce((best, kind) => (sums[kind] > sums[best] ? kind : best), Object.keys(sums)[0] ?? 'logistics');
}

function kindOfPlane(task) {
  if (FIGHTER_TASKS.includes(task)) return 'fighter';
  if (ATTACK_TASKS.includes(task)) return 'attack';
  return task === 'Transport' ? 'transport' : 'plane';
}

const STATIC_KINDS = { Planes: 'plane', Helicopters: 'helicopter', Heliports: 'farp' };
const drawings = new Map();

/** The drawing of a group, as HTML and its size. The same one is made once. */
export function groupLook(group, tables, { objective = false } = {}) {
  const { category, side } = group, colour = SIDE_COLOURS[side];
  if (category === 'ship') return once(`ship ${side}`, () => square(28, SHIP(colour)));
  const kind = category === 'static' ? STATIC_KINDS[group.units[0]?.kind] : symbolKind(group, tables);
  if (!kind) return once(`building ${side} ${objective}`, () => square(objective ? 32 : 22, BUILDING(colour)));
  const px = objective ? OBJECTIVE_PX : category === 'static' ? 22 : SYMBOL_PX;
  return once(`${kind} ${side} ${px} ${display().symbols}`, () => {
    const { svg, width, height } = symbol({ kind, side, sizePx: px });
    return { html: svg, size: Math.ceil(Math.max(width, height)) };
  });
}

/** The drawing of something that is already on the map of DCS. It belongs to no side: its line is ink. */
export const targetLook = ({ kind }, { objective = false } = {}) =>
  once(`target ${kind} ${objective}`, () => square(objective ? 38 : 28, `<circle cx="16" cy="16" r="13" fill="#f6f0dd" stroke="${INK}"
    stroke-width="3"/><path d="${TARGETS[kind]}" fill="none" stroke="${INK}" stroke-width="2"/>`));

function once(key, make) {
  if (!drawings.has(key)) drawings.set(key, make());
  return drawings.get(key);
}

const square = (size, inside) => ({ size, html: `<svg width="${size}" height="${size}" viewBox="0 0 32 32">${inside}</svg>` });

const BUILDING = colour => `<rect x="4" y="4" width="24" height="24" rx="2" fill="#f6f0dd" stroke="${colour}" stroke-width="4"/>
  <path d="M10 22V13l6-4 6 4v9z" fill="${colour}"/>`;
const SHIP = colour => `<path d="M3 14h26l-5 10H8zM11 13V7h9v6" fill="${colour}" stroke="#f6f0dd" stroke-width="2"/>`;
const TARGETS = {
  bridge: 'M7 19h18M9 19v-3c4-5 10-5 14 0v3M13 19v-5M19 19v-5',
  runway: 'M11 23l3-14h4l3 14zM16 12v2M16 17v3',
  building: 'M10 23V10h8v13M18 14h5v9M13 13.5h2M13 17h2',
  free: 'M16 8v5M16 19v5M8 16h5M19 16h5',
};

/** A unit seen from close: an arrow that points to its heading; `--turn` turns it. */
export const unitLook = side => once(`unit ${side}`, () => ({ size: 26, html: `<svg width="26" height="26" viewBox="-13 -13 26 26">
  <path class="mg-turns" d="M0-11L7 8 0 4-7 8z" fill="${SIDE_COLOURS[side]}" stroke="#f6f0dd" stroke-width="1.6"/></svg>` }));

/** The handle that turns a group or a unit. */
export const headingLook = side => once(`heading ${side}`, () => {
  const colour = SIDE_COLOURS[side] ?? INK;                       // several groups have no side
  return { size: 44, html: `<svg width="34" height="34" viewBox="-17 -17 34 34">
  <circle r="14" fill="#f6f0dd" stroke="${colour}" stroke-width="3"/>
  <path class="mg-turns" d="M0-8L6 6 0 3-6 6z" fill="${colour}"/></svg>` };
});
