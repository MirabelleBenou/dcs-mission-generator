/**
 * The group in 3D, on a flat ground or on the sea: the stage of the view in 3D, without a mission. A group that is wider than the table is
 * drawn closer together, so that the table holds all of it: its units then look as much larger.
 */
import { loadTables } from '../../../core/tables.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { SIDE_COLOURS } from '../../map/look.js';
import { number } from '../../words.js';
import { typeName } from '../../names.js';
import { numbersOf, paintBoard, themeOf } from '../../view3d/board.js';
import { Camera } from '../../view3d/camera.js';
import { Ground, TABLE_M, heightSource } from '../../view3d/ground.js';
import { createLabels } from '../../view3d/labels.js';
import { plainGround } from '../../view3d/picture.js';
import { NO_MARKS, Stage, calm } from '../../view3d/stage.js';
import { unitsOf } from '../../view3d/units.js';
import { sortName } from './plan.js';

const HERE = { x: 0, y: 0 };
const NO_LETTERS = '    ';                     // the front is not the north
const REACH_M = 0.37 * TABLE_M;                // from the middle of the group to its furthest unit, at most, on the table
// the units of a battery stand together: their names go up in a stair, then under them
const HEIGHTS_PX = [56, 84, 112, 140, 168, -16, -46, -76, -106];
/** A flotilla is seen closer than a battery, and from its quarter: ships that are seen from astern are sticks. */
const SEA_VIEW = { headingRad: 0.7, closer: 0.72 };
const SEA = '#86a9ad';                         // the water of the view in 3D, without waves

/** The units around the middle of the table, closer together when the table is too small for them; `scale`: by how much. */
export function onTable(units) {
  const mean = axis => units.reduce((sum, unit) => sum + unit[axis], 0) / (units.length || 1), [x, y] = [mean('x'), mean('y')];
  const reach = Math.max(0, ...units.map(unit => Math.hypot(unit.x - x, unit.y - y)));
  const scale = reach > REACH_M ? REACH_M / reach : 1;
  return { scale, units: units.map(unit => ({ ...unit, x: (unit.x - x) * scale, y: (unit.y - y) * scale })) };
}

/**
 * The names above the table. Ships are far apart and few: each says its name. On the ground, each sort is named once, over the unit that
 * stands closest to the middle of its sort, as in the view from above.
 */
function namesOf(shown, units, sea) {
  const tables = loadTables();
  if (sea) return shown.map(unit => ({ unit, title: typeName(tables, 'ship', unit.view.type) }));
  return [...new Set(units.map(unit => unit.type))].map(type => {
    const some = shown.filter(unit => unit.view.type === type);
    const mean = axis => some.reduce((sum, unit) => sum + unit[axis], 0) / some.length;
    const [x, z] = [mean('x'), mean('z')], far = unit => Math.hypot(unit.x - x, unit.z - z);
    return { unit: some.reduce((best, unit) => (far(unit) < far(best) ? unit : best), some[0]),
      title: sortName(tables, units.filter(unit => unit.type === type)) };
  }).filter(({ unit }) => unit);
}

/** Nothing but water, as a picture of the ground. */
function seaGround() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }), pen = canvas.getContext('2d');
  pen.fillStyle = SEA;
  pen.fillRect(0, 0, 8, 8);
  return { picture: canvas, country: numbersOf(SEA) };
}

/** One for a window, whatever it shows: a device has few contexts to give. */
export class Preview {
  constructor() {
    this.said = el('p', { class: 'mg-note' });
    this.stage = new Stage({ marks: () => NO_MARKS, onDrawn: () => this.drawn() });
    this.labels = createLabels(() => {});
    this.stage.canvas.setAttribute('aria-label', t('templates.in3d.canvas'));
    const recentre = el('button', { type: 'button', class: 'mg-plan-recentre', name: 'templates.recentre',
      onclick: () => this.frame() }, t('templates.in3d.recentre'));
    this.box = el('div', { class: 'mg-plan-3d' }, this.stage.canvas, this.labels.element, recentre);
    this.element = el('div', {}, this.box, this.said);
  }

  /** To call once its element is in the page. @param {import('./plan.js').PlanUnit[]} units @param {'blue'|'red'} side */
  show(units, side) {
    if (!this.camera && !this.start()) return;
    const sea = units.length > 0 && units.every(unit => unit.category === 'ship'), table = onTable(units);
    this.scale = table.scale;
    if (sea !== this.sea) this.paint(sea);
    const sorts = [...new Set(table.units.map(unit => `${unit.category} ${unit.side ?? side}`))].map(sort => sort.split(' '));
    const groups = sorts.map(([category, whose]) => ({ side: whose, category, route: [],
      units: table.units.filter(unit => unit.category === category && (unit.side ?? side) === whose)
        .map((unit, id) => ({ kind: null, ...unit, id: `${category} ${whose} ${id}` })) }));
    this.units = unitsOf(groups, loadTables(), HERE, this.ground);
    const colour = SIDE_COLOURS[side];
    this.stage.renderer.setUnits(this.units, whose => numbersOf(SIDE_COLOURS[whose]));
    this.named = namesOf(this.units, table.units, sea).map(one => ({ ...one, id: one.unit.id, colour, rank: 0 }));
    this.labels.write([]);
    this.labels.write(this.named);
    this.frame();
  }

  /** The eye goes back to where it sees all the units. */
  frame() {
    const { camera, units, sea } = this;
    if (!camera || !units?.length) return;
    camera.orbit.heading = sea ? SEA_VIEW.headingRad : 0;
    camera.seeUnits(units);
    if (sea) camera.orbit.distanceM *= SEA_VIEW.closer;
    this.stage.redraw();
  }

  /** The table and the country: sand, or the sea. */
  paint(sea) {
    this.sea = sea;
    const { picture, country } = sea ? seaGround() : plainGround(), { renderer } = this.stage, theme = themeOf(this.box);
    renderer.setPlace({ ground: this.ground, country });
    const bare = { picture, buildings: [], trees: [], lines: { wires: [], pylons: [] } };
    for (const [key, grid] of this.ground.pieces) renderer.addPiece({ key, x: grid.x, z: grid.z, grid, ...bare });
    renderer.setBoard(paintBoard(theme.css, NO_LETTERS), theme);
  }

  start() {
    if (this.tried) return false;
    this.tried = true;
    if (!this.stage.start()) {
      this.box.remove();
      this.said.textContent = t('view3d.noWebgl');
      return false;
    }
    this.ground = new Ground(heightSource({ centre: HERE, relief: null, terrain: null }));
    this.camera = this.stage.camera = new Camera({ ground: this.ground, calm });
    this.size = new ResizeObserver(() => this.resize());
    this.size.observe(this.box);
    this.resize();
    return true;
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.box;
    if (!width || !height || (width === this.camera.width && height === this.camera.height)) return;
    this.camera.resize(width, height);
    this.stage.redraw();
  }

  drawn() {
    const { camera, units, scale } = this;
    if (this.named.length) this.labels.place(this.named, camera,
      { chosen: null, isHeld: () => false, isHidden: () => false, covered: [], heights: HEIGHTS_PX });
    // what is closer together looks as much larger
    const growth = Math.max(1, ...units.map(unit => camera.growthOf(unit))) / scale;
    const grown = growth > 1.05 ? t('view3d.grown', { times: number(Math.round(growth * 10) / 10) }) : t('view3d.realSize');
    this.said.textContent = scale < 1 ? `${grown}. ${t('templates.in3d.wide', { km: number(Math.round(TABLE_M / scale / 1000)) })}` : grown;
  }

  close() {
    this.size?.disconnect();
    this.stage.close();
  }
}
