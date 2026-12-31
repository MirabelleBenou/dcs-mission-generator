/** The group in 3D, on a flat ground: the stage of the view in 3D, without a mission. */
import { loadTables } from '../../../core/tables.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { SIDE_COLOURS } from '../../map/look.js';
import { number } from '../../words.js';
import { numbersOf, paintBoard, themeOf } from '../../view3d/board.js';
import { Camera } from '../../view3d/camera.js';
import { Ground, heightSource } from '../../view3d/ground.js';
import { plainGround } from '../../view3d/picture.js';
import { NO_MARKS, Stage, calm } from '../../view3d/stage.js';
import { unitsOf } from '../../view3d/units.js';

const HERE = { x: 0, y: 0 };
const NO_LETTERS = '    ';                     // the front is not the north

/** One for a window, whatever it shows: a device has few contexts to give. */
export class Preview {
  constructor() {
    this.said = el('p', { class: 'mg-note' });
    this.stage = new Stage({ marks: () => NO_MARKS, onDrawn: () => this.sayGrowth() });
    this.stage.canvas.setAttribute('aria-label', t('templates.in3d.canvas'));
    this.box = el('div', { class: 'mg-plan-3d' }, this.stage.canvas);
    this.element = el('div', {}, this.box, this.said);
  }

  /** To call once its element is in the page. @param {import('./plan.js').PlanUnit[]} units @param {'blue'|'red'} side */
  show(units, side) {
    if (!this.camera && !this.start()) return;
    const groups = ['vehicle', 'static', 'ship'].map(category => ({ side, category, route: [],
      units: units.filter(unit => unit.category === category).map((unit, id) => ({ id, kind: null, ...unit })) }));
    this.units = unitsOf(groups, loadTables(), HERE, this.ground);
    this.stage.renderer.setUnits(this.units, () => numbersOf(SIDE_COLOURS[side]));
    if (this.units.length) this.camera.seeUnits(this.units);
    this.stage.redraw();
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
    const { picture, country } = plainGround();
    const { renderer } = this.stage, theme = themeOf(this.box);
    renderer.setPlace({ ground: this.ground, country });
    for (const [key, grid] of this.ground.pieces) renderer.addPiece({ key, x: grid.x, z: grid.z, grid, picture, buildings: [], trees: [] });
    renderer.setBoard(paintBoard(theme.css, NO_LETTERS), theme);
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

  sayGrowth() {
    const growth = Math.max(1, ...this.units.map(unit => this.camera.growthOf(unit)));
    this.said.textContent = growth > 1.05 ? t('view3d.grown', { times: number(Math.round(growth * 10) / 10) }) : t('view3d.realSize');
  }

  close() {
    this.size?.disconnect();
    this.stage.close();
  }
}
