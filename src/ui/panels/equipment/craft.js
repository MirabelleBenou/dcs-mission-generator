/**
 * The aircraft from the front with what it carries, and under it a button for each station, tied to its place by a line. Where there is
 * room the button says the weapon; on a phone with many stations, its sign only: the list below says the rest.
 */
import { el, shape } from '../../dom.js';
import { t } from '../../i18n.js';
import { moveByKey, note } from '../../kit.js';
import { storeAt, storeSign } from './stores.js';
import { drawInto } from './views.js';
import { pointName } from './weapon_names.js';

const GAP = 6, NAMED_PX = 96, FINGER_PX = 44, WIDEST_PX = 168, KNEE_PX = 14, LEAD_PX = 30, THREE_PX = 480, UNDER = { store: 15, hook: 4 };

/**
 * How the buttons of the stations stand in a width: in one row, or in two or three where each is set between those above. The first way
 * that leaves room for names, else the first one for a finger. Pure.
 * @returns {{ rows: number, cellPx: number, isNamed: boolean }}
 */
export function cellsIn(width, count) {
  const cell = rows => (count === 1 ? width : (rows * width - GAP * (count - 1)) / (count - 1 + rows));
  const first = (most, least) => Array.from({ length: most }, (_, i) => i + 1).find(rows => cell(rows) >= least);
  const named = first(width >= THREE_PX ? 3 : 2, NAMED_PX), rows = named ?? first(count, FINGER_PX) ?? count;
  return { rows, cellPx: Math.min(WIDEST_PX, cell(rows)), isNamed: named !== undefined };
}

/** The drawing with what hangs under it. @param {import('./views.js').View} view @param {Record<string, string>} pylons */
export function frontView(view, pylons, { chosen = null, wrong = {}, onPoint = null } = {}) {
  const { width, height, stations } = view, points = shape('svg', { viewBox: `0 0 ${width} ${height}`, class: 'mg-craft-points' });
  const box = el('div', { class: 'mg-craft-view', 'aria-hidden': 'true', style: `--ratio: ${width / height}` }, points);
  const mark = (now, chosenNow, wrongNow) => points.replaceChildren(...Object.entries(stations).map(([station, { x, y }]) => {
    const point = shape('g', { 'data-station': station, class: [station === chosenNow && 'mg-on', wrongNow[station] && 'mg-wrong']
      .filter(Boolean).join(' ') }, now[station] ? storeAt(now[station], x, y) : false,
    shape('circle', { cx: x, cy: y, r: now[station] ? 2.4 : 3.6, class: 'mg-hook' }),
    onPoint && shape('circle', { cx: x, cy: y + 5, r: 12, class: 'mg-touch' }));
    if (onPoint) point.addEventListener('click', () => onPoint(station));
    return point;
  }));
  mark(pylons, chosen, wrong);
  drawInto(view, box);
  return { element: box, mark };
}

export class Craft {
  /**
   * @param {{ view: import('./views.js').View | null, stations: string[], onPoint: (station: string, isByKey: boolean) => void,
   *   credit: HTMLElement }} options  without a view, the buttons stand alone, in the order of their numbers
   */
  constructor({ view, stations, onPoint, credit }) {
    this.view = view;
    this.order = view ? Object.keys(view.stations).sort((a, b) => view.stations[a].x - view.stations[b].x) : stations;
    this.cells = new Map(this.order.map(station => [station, el('button', { type: 'button', class: 'mg-cell', name: `cell.${station}`,
      onclick: event => onPoint(station, event.detail === 0) })]));
    this.strip = el('div', { class: 'mg-cells', role: 'group', 'aria-label': t('load.window.points'),
      onkeydown: event => moveByKey(event, [...this.cells.values()]) }, ...this.cells.values());
    this.leads = shape('svg', { class: 'mg-leads', 'aria-hidden': 'true' });
    this.front = view && frontView(view, {}, { onPoint: station => onPoint(station, false) });
    this.element = el('div', { class: view ? 'mg-craft' : 'mg-craft mg-undrawn' },
      view && el('div', { class: 'mg-craft-frame' }, this.front.element, credit), this.strip, this.leads,
      !view && note(t('load.window.undrawn')));
    new ResizeObserver(() => this.layout()).observe(this.element);
  }

  /** @param {{ pylons: Record<string, string>, chosen: string | null, twin: string | null, wrong: Record<string, string> }} now */
  draw({ pylons, chosen, twin, wrong }) {
    Object.assign(this, { chosen, pylons });
    this.front?.mark(pylons, chosen, wrong);
    for (const [station, cell] of this.cells) {
      const clsid = pylons[station], name = clsid ? pointName(clsid) : t('load.pylon.empty');
      cell.setAttribute('aria-pressed', String(station === chosen));
      cell.setAttribute('aria-label', [`${t('load.pylon', { station })}, ${name}`, wrong[station]].filter(Boolean).join('. '));
      cell.title = wrong[station] ?? '';
      cell.className = ['mg-cell', clsid && 'mg-has', wrong[station] && 'mg-wrong', station === twin && 'mg-twin'].filter(Boolean)
        .join(' ');
      cell.replaceChildren(el('b', {}, wrong[station] ? `⚠ ${station}` : station), ...(clsid ? [storeSign(clsid)] : []),
        el('span', {}, name));
    }
    this.layout();
  }

  /** Sets the buttons in their rows, as high as the longest name of each, and draws the lines. */
  layout() {
    const { width } = this.strip.getBoundingClientRect(), all = this.order.map(station => this.cells.get(station));
    if (!width || !all.length) return;
    const { rows, cellPx, isNamed } = cellsIn(width, all.length), step = all.length > 1 ? (width - cellPx) / (all.length - 1) : 0;
    this.element.classList.toggle('mg-short', !isNamed);
    for (const cell of all) Object.assign(cell.style, { width: `${cellPx}px`, minHeight: '' });
    const highest = Array.from({ length: rows }, (_, row) => Math.max(...all.filter((_cell, i) => i % rows === row)
      .map(cell => cell.offsetHeight)));
    let top = this.view ? LEAD_PX : 0;
    const tops = highest.map(height => (top += height + GAP) - height - GAP);
    all.forEach((cell, i) => Object.assign(cell.style, { left: `${all.length > 1 ? i * step : (width - cellPx) / 2}px`,
      top: `${tops[i % rows]}px`, minHeight: `${highest[i % rows]}px` }));
    this.strip.style.height = `${top - GAP}px`;
    if (this.view) this.drawLeads(cell => tops[all.indexOf(cell) % rows]);
  }

  drawLeads(topOf) {
    const frame = this.element.getBoundingClientRect(), box = this.front.element.getBoundingClientRect(),
      strip = this.strip.getBoundingClientRect(), knee = strip.top - frame.top + KNEE_PX - 8;
    this.leads.setAttribute('viewBox', `0 0 ${frame.width} ${frame.height}`);
    this.leads.replaceChildren(...this.order.map(station => {
      const { x, y } = this.view.stations[station], cell = this.cells.get(station), half = cell.offsetWidth / 2;
      const from = box.left - frame.left + x / this.view.width * box.width, 
        high = box.top - frame.top + (y + (this.pylons[station] ? UNDER.store : UNDER.hook)) / this.view.height * box.height;
      const to = strip.left - frame.left + cell.offsetLeft + half, low = strip.top - frame.top + topOf(cell);
      return shape('path', { class: station === this.chosen ? 'mg-on' : '',
        d: `M${from.toFixed(1)} ${high.toFixed(1)}V${knee.toFixed(1)}L${to.toFixed(1)} ${(knee + 14).toFixed(1)}V${low.toFixed(1)}` });
    }));
  }
}
