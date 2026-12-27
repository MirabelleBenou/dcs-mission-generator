/** The window where a template is chosen: a list, and the group seen from above, to scale. */
import { loadTables } from '../../core/tables.js';
import { LEVELS, inUse, resolveTemplate } from '../../engine/templates.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, moveByKey, note, openWindow, segmented } from '../kit.js';
import { localName, typeName } from '../names.js';
import { heightField } from '../units.js';
import { composition } from '../words.js';
import { SIDE_COLOURS } from './look.js';

const FAMILY_OF_SIDE = { red: 'east', blue: 'nato' };
const VIEW_M = 30;                // empty ground around the group
const SCALES = [10, 25, 50, 100, 200, 500];          // round lengths, in the unit of the Display menu
const SVG = 'http://www.w3.org/2000/svg';

/**
 * @param {{ template: string|null, level: string, layout: string, year: number, side: 'blue'|'red',
 *   onChoose: (chosen: { template: string, level: string, layout: string }) => void }} options
 */
export function openTemplates({ template, level, layout, year, side, onChoose }) {
  const tables = loadTables(), all = tables.templates.templates;
  const chosen = { family: all.find(({ id }) => id === template)?.family ?? FAMILY_OF_SIDE[side], template, level, layout };
  const listed = () => all.filter(item => item.family === chosen.family && inUse(item, year));
  const list = el('div', { class: 'mg-template-list', role: 'radiogroup', 'aria-label': t('templates.title') });
  const detail = el('div', { class: 'mg-template-detail' });
  const set = change => {
    Object.assign(chosen, change);
    draw();
  };

  const draw = () => {
    const items = listed(), focused = list.contains(document.activeElement);
    if (!items.some(({ id }) => id === chosen.template)) Object.assign(chosen, { template: items[0].id, layout: 'A' });
    const item = items.find(({ id }) => id === chosen.template);
    list.replaceChildren(...items.map(entry => itemButton(entry, entry === item, () => set({ template: entry.id, layout: 'A' }))));
    list.onkeydown = event => {
      const next = moveByKey(event, [...list.children]);
      if (next >= 0) set({ template: items[next].id, layout: 'A' });
    };
    if (focused) list.querySelector('[aria-checked=true]').focus();
    detail.replaceChildren(...detailOf(item, chosen, { year, side, tables, set }));
  };

  const families = segmented({ label: t('templates.family'), value: chosen.family, onChange: family => set({ family }),
    options: ['east', 'nato'].map(value => ({ value, label: t(`templates.${value}`) })) });
  const take = () => {
    close();
    onChoose({ template: chosen.template, level: chosen.level, layout: chosen.layout });
  };
  const { close } = openWindow({
    title: t('templates.title'),
    wide: true,
    body: [el('div', { class: 'mg-templates' }, el('div', {}, families, note(t('templates.year', { year: String(year) })), list), detail)],
    actions: [button({ label: t('templates.place'), primary: true, onClick: take })],
  });
  draw();
}

const itemButton = ({ name, role }, checked, onClick) => el('button', { type: 'button', role: 'radio', class: 'mg-template',
  'aria-checked': String(checked), tabindex: checked ? 0 : -1, onclick: onClick }, el('b', {}, localName(name)),
el('small', {}, t(`role.${role}`)));

function detailOf(item, { level, layout }, { year, side, tables, set }) {
  const group = resolveTemplate(item.id, { level, layout, year, side }, tables), { asks } = item.levels[level];
  const levels = LEVELS.map(value => ({ value, label: t(`level.${value}`) }));
  const layouts = item.layouts.map(({ id, name }) => ({ value: id, label: capital(localName(name)) }));
  return [
    segmented({ label: t('templates.level'), value: level, options: levels, onChange: value => set({ level: value }) }),
    segmented({ label: t('templates.layout'), value: layout, options: layouts, onChange: value => set({ layout: value }) }),
    planOf(group, side, tables),
    el('p', {}, el('b', {}, t('templates.units', { n: group.units.length })), ' ', localName(asks)),
    note(composition({ category: 'vehicle', units: group.units })),
    note(t('templates.above')),
  ];
}

const capital = text => text[0].toUpperCase() + text.slice(1);

/** The group from above, its front to the top. A type is named once, where there is room; the line under the drawing says them all. */
function planOf({ units }, side, tables) {
  const reach = Math.max(...units.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)])) + VIEW_M, half = reach * 1.15;
  const letter = reach / 13, size = reach / 18, frame = [-half, -reach, half * 2, reach * 2].join(' ');
  const svg = shape('svg', { viewBox: frame, class: 'mg-plan', role: 'img', 'aria-label': t('templates.above') });
  const spots = units.map(({ x, y }) => ({ left: y - size, right: y + size, top: -x - size, bottom: -x + size }));
  svg.append(...units.map(({ x, y, headingDeg }) => shape('path', { d: `M0 ${-size * 1.2}L${size * 0.8} ${size}H${-size * 0.8}z`,
    fill: SIDE_COLOURS[side], transform: `translate(${y} ${-x}) rotate(${headingDeg})` })));
  for (const type of new Set(units.map(unit => unit.type))) {
    const text = typeName(tables, 'vehicle', type), width = text.length * letter * 0.52;
    const boxes = units.filter(unit => unit.type === type).flatMap(({ x, y }) => [y + size * 1.4, y - size * 1.4 - width]
      .map(left => ({ left, right: left + width, top: -x - letter * 0.6, bottom: -x + letter * 0.6 })));
    const box = boxes.find(one => Math.abs(one.left) < half && Math.abs(one.right) < half && !spots.some(other => overlap(one, other)));
    if (!box) continue;
    spots.push(box);
    svg.append(shape('text', { x: box.left, y: box.bottom - letter * 0.25, 'font-size': letter }, text));
  }
  return withRuler(svg, { reach, half, letter, size });
}

const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function withRuler(svg, { reach, half, letter, size }) {
  const { unit, kept } = heightField(), round = SCALES.find(one => kept(one) > reach / 4) ?? SCALES.at(-1), length = kept(round);
  const left = -half * 0.96, low = reach * 0.94;
  const line = `M${left} ${low - size / 2}v${size / 2}h${length}v${-size / 2}`;
  svg.append(shape('path', { class: 'mg-scale', d: line, 'stroke-width': size / 6 }),
    shape('text', { x: left + length + size, y: low, 'font-size': letter }, `${round} ${unit}`));
  return svg;
}

function shape(tag, attributes, text) {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (text) element.append(text);
  return element;
}
