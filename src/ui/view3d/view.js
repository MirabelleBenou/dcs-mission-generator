/**
 * The view in 3D, over the map: it follows the state and the choice of the page, and gives back what is chosen in it. Nothing is drawn
 * unless something changes.
 */
import { loadTables } from '../../core/tables.js';
import { groupById } from '../../core/views.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button } from '../kit.js';
import { SIDE_COLOURS } from '../map/look.js';
import { threatRange } from '../map/things.js';
import { groupOfRef, groupTitle } from '../titles.js';
import { hitBuilding } from './buildings.js';
import { numbersOf, paintBoard, themeOf } from './board.js';
import { Camera, NARROW_PX } from './camera.js';
import { cardOf, createRuler, say, sightText } from './card.js';
import { TABLE_M, toView } from './ground.js';
import { listenToHands } from './hands.js';
import { createLabels } from './labels.js';
import { gatherCountry, gatherPlace } from './place.js';
import { createRenderer } from './renderer.js';
import { hiddenBy } from './sight.js';
import { clearTrees } from './trees.js';
import { unitsOnTable } from './units.js';

const calmly = matchMedia('(prefers-reduced-motion: reduce)');
const FINGER_PX = 24;
const LOW_PX = 420, CARD_PX = 404;             // a phone on its side; what the card takes of its width
const EDGE_M = 100;                            // nearer to the edge, what is chosen is as good as off the table
const COARSE = 0.55, SLOW_MS = 42, QUICK_MS = 24;       // on a slow device, fewer pixels as long as something moves
const NO_CIRCLE = [0, 0, 0, 0];
const SIDES = Object.fromEntries(Object.entries(SIDE_COLOURS).map(([side, colour]) => [side, numbersOf(colour)]));

/** @param {import('../app.js').App} app @param {() => void} onClose */
export class View {
  constructor(app, onClose) {
    Object.assign(this, { app, onClose, place: null, camera: null, units: [], named: [], chosen: null, building: null, turn: 0,
      planned: 0, share: 1, pace: 0, last: 0 });
    this.canvas = el('canvas', { tabindex: 0, role: 'application' });
    this.labels = createLabels(id => this.chooseGroup(id));
    this.ruler = createRuler();
    this.sight = el('p', { class: 'mg-3d-sight', hidden: true }, el('b'), el('span'));
    this.notes = el('p', { class: 'mg-3d-notes', role: 'status' });
    this.card = el('section', { class: 'mg-3d-card', 'aria-live': 'polite' });
    this.commands = el('div', { class: 'mg-3d-commands' });
    this.element = el('section', { class: 'mg-3d', onkeydown: event => this.stepBack(event) }, this.canvas, this.labels.element,
      el('div', { class: 'mg-3d-top' }, this.sight, this.notes), this.commands,
      el('div', { class: 'mg-3d-bottom' }, this.card, this.ruler.element));
  }

  /** Puts the view over the map. @param {{ x: number, y: number }} centre */
  open(centre) {
    const wrap = document.querySelector('.mapwrap'), { session, store } = this.app;
    this.under = [...wrap.children].filter(child => !child.inert);
    this.under.forEach(child => child.toggleAttribute('inert', true));
    wrap.append(this.element);
    this.write();
    this.canvas.focus({ preventScroll: true });
    try {
      this.renderer = createRenderer(this.canvas, () => this.redraw());
    } catch (error) {
      console.error(error);
    }
    if (!this.renderer) return this.giveUp();
    this.theme = themeOf(this.element);
    this.hands = listenToHands(this.canvas, { camera: () => this.camera, redraw: () => this.redraw(), tap: at => this.tap(at) });
    this.size = new ResizeObserver(() => this.resize());
    this.size.observe(this.element);
    this.leave = [store.subscribe(() => this.followState()), session.selection.subscribe(() => this.followChoice()),
      session.onShow(() => this.goToChosen())];
    return this.load(centre);
  }

  /** The device cannot draw it: a sentence, and the way back. */
  giveUp() {
    this.element.classList.add('mg-3d-none');
    this.notes.textContent = t('view3d.noWebgl');
  }

  close() {
    this.turn++;
    this.gone = true;
    cancelAnimationFrame(this.planned);
    this.hands?.stop();
    this.size?.disconnect();
    this.leave?.forEach(stop => stop());
    this.renderer?.dispose();
    this.element.remove();
    this.under.forEach(child => child.toggleAttribute('inert', false));
    this.onClose();
  }

  // ---- what it shows

  /** Gathers the ground around a point, then shows the table, and what is chosen on it. */
  async load(centre) {
    const mine = ++this.turn;
    this.centre = centre;
    this.notes.textContent = t('view3d.loading');
    const place = await gatherPlace(centre, this.app.terrain);
    if (mine !== this.turn) return;
    Object.assign(this, { place, camera: new Camera({ ground: place.ground, calm: () => calmly.matches }), units: [], trees: null,
      building: null });
    this.renderer.setPlace(place);
    this.paintBoard();
    this.resize();
    this.writeCommands();
    this.writeNotes();
    this.followState();
    this.goToChosen();
  }

  /** The terrain has come, or gone, even while the view was loading without it. */
  reload() {
    if (this.renderer) this.load(this.centre);
  }

  /** The units again, if what is on the table is not the same. */
  followState() {
    const { place, app, units } = this;
    if (!place || !app.store) return;
    const now = unitsOnTable(app.store.state, loadTables(), place.centre, place.ground);
    const same = (one, i) => one.group === units[i].group && one.view === units[i].view;
    if (this.trees && now.length === units.length && now.every(same)) return;
    this.units = now;
    this.renderer.setUnits(now, side => SIDES[side]);
    const trees = clearTrees(place.trees, now);
    if (this.trees?.length !== trees.length || trees.some((tree, i) => tree !== this.trees[i])) this.renderer.setTrees(trees);
    this.trees = trees;
    this.named = namedGroups(now);
    this.followChoice();
  }

  /** What is chosen in the page is chosen here; when it is not on the table, the view goes there. */
  followChoice() {
    if (!this.place) return;
    const ref = this.app.session.selection.get(), { chosen } = this, group = ref && groupOfRef(this.app.store.state, ref);
    const mates = group ? this.units.filter(one => one.group.id === group.id) : [];
    this.chosen = mates.find(({ id }) => id === (ref.kind === 'unit' ? ref.id : chosen?.id)) ?? mates[0] ?? null;
    if (this.chosen) this.building = null;
    this.camera.unit = this.chosen;
    if (!this.chosen && this.camera.mode !== 'table') this.camera.go(() => this.camera.seeAll(), performance.now());
    this.writeCard();
    this.redraw();
    const spot = ref && this.spotOf(ref);
    if (spot && !this.holds(spot)) this.load(spot);
  }

  /** Where the chosen thing is, in the frame of DCS. */
  spotOf({ kind, id }) {
    const { state } = this.app.store, group = groupOfRef(state, { kind, id });
    if (group) return group.units.find(unit => kind === 'unit' && unit.id === id) ?? group.units[0];
    return kind === 'target' ? state.meta.targets.find(target => target.id === id) : null;
  }

  holds(spot) {
    const { x, z } = toView(this.place.centre, spot);
    return Math.max(Math.abs(x), Math.abs(z)) < TABLE_M / 2 - EDGE_M;
  }

  goToChosen() {
    const { camera, chosen } = this;
    if (camera && chosen) this.go(() => camera.seeUnits(this.units.filter(one => one.group === chosen.group)));
  }

  // ---- what is done in it

  choose(ref) {
    this.app.session.selection.set(ref);
  }

  chooseGroup(id) {
    if (groupById(this.app.store.state, id)) this.choose({ kind: 'group', id });
    this.goToChosen();
    this.canvas.focus({ preventScroll: true });
  }

  /** A tap chooses a unit; on a building, it says what it is; elsewhere, nothing is chosen any more. */
  tap(at) {
    const { camera, place } = this, unit = this.unitAt(at);
    if (unit) return this.choose({ kind: 'unit', id: unit.id });
    if (camera.mode !== 'table') return;
    const way = camera.ray(at), { eye, stretch } = camera.frame, onTable = place.buildings.filter(building => building.onTable);
    this.choose(null);
    this.building = hitBuilding(onTable, eye, way, camera.hitGround(way), stretch).building;
    this.writeCard();
  }

  /** The unit under a finger: its body or the head of its pin. */
  unitAt([px, py]) {
    const { camera, chosen } = this;
    let [best, least] = [null, FINGER_PX];
    for (const unit of this.units) {
      if (camera.mode === 'unit' && unit === chosen) continue;
      const grown = camera.growthOf(unit), sizePx = 2 * unit.shape.radiusM * grown * camera.frame.focalPx / camera.distanceTo(unit);
      const away = (share, up) => {
        const height = unit.y * camera.stretch + unit.shape.heightM * grown * share;
        const [x, y, ahead] = camera.toScreen([unit.x, height, unit.z]);
        return ahead > 0 ? Math.hypot(x - px, y - up - py) : Infinity;
      };
      const body = away(0.4, 0) * FINGER_PX / Math.max(FINGER_PX, sizePx * 0.45);
      const far = Math.min(body, sizePx < 50 ? away(1, unit === chosen ? 34 : 22) : Infinity);
      if (far < least) [best, least] = [unit, far];
    }
    return best;
  }

  /** Moves the eye in a moment. */
  go(change, ms) {
    this.camera.go(change, performance.now(), ms);
    this.writeCard();
    this.writeCommands();
    this.redraw();
  }

  look(mode) {
    const { camera } = this;
    this.go({ table: () => camera.seeTable(), unit: () => camera.seeFromUnit(),
      helicopter: () => camera.seeFromHelicopter(() => this.hiddenBy(camera.unit) !== null) }[mode], 900);
    this.canvas.focus({ preventScroll: true });
    if (mode !== 'table') this.fetchCountry();
  }

  /** From the table, nobody sees the country around it: its map is only asked for when somebody looks further. */
  async fetchCountry() {
    const { turn, place } = this;
    if (this.country === place) return;
    this.country = place;
    const picture = await gatherCountry(place.centre);
    if (!picture || turn !== this.turn) return;
    this.renderer.setCountry(picture);
    this.redraw();
  }

  setDistance(metres) {
    this.go(() => {
      this.camera.helicopter.distanceM = metres;
    }, 300);
  }

  /** What hides a unit from where the eye is going to be. */
  hiddenBy(unit) {
    const { camera, place, trees } = this;
    return hiddenBy(camera.aim(unit), camera.pose().eye, { ground: place.ground, buildings: place.buildings, trees });
  }

  /** One thing at a time: the eye comes back to the table, nothing is chosen any more, the view goes away. */
  stepBack(event) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    if (this.camera && this.camera.mode !== 'table') this.look('table');
    else if (this.chosen || this.building) this.forget();
    else this.close();
  }

  forget() {
    this.building = null;
    this.choose(null);
    this.writeCard();
  }

  // ---- a picture

  redraw() {
    if (!this.planned && !this.gone && this.camera) this.planned = requestAnimationFrame(now => this.draw(now));
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.element;
    this.element.classList.toggle('mg-3d-narrow', width < NARROW_PX);
    const low = height < LOW_PX && width >= NARROW_PX;
    this.element.classList.toggle('mg-3d-low', low);
    if (!width || !height || !this.camera) return;
    this.camera.resize(width, height, low ? Math.min(CARD_PX, width * 0.6) / 2 : 0);          // beside the card, not under it
    this.redraw();
  }

  draw(now) {
    this.planned = 0;
    const { camera, canvas, renderer, chosen } = this, { width, height } = camera;
    const moving = this.hands.busy || camera.journey !== null, pixel = Math.min(2, devicePixelRatio || 1) * this.shareOfPixels(moving, now);
    const [across, down] = [width, height].map(size => Math.max(1, Math.round(size * pixel)));
    if (canvas.width !== across || canvas.height !== down) Object.assign(canvas, { width: across, height: down });
    const frame = camera.compute(now);
    renderer.draw(frame, { ...this.marks(), chosen: camera.mode === 'unit' ? -1 : this.units.indexOf(chosen), pixel });
    this.writeAround();
    if (camera.journey || (this.share < 1 && !this.hands.busy)) this.redraw();
  }

  shareOfPixels(moving, now) {
    const took = now - this.last;
    this.last = now;
    if (!moving) this.share = 1;
    else if (took < 400) {
      this.pace += (took - this.pace) * 0.2;
      this.share = this.pace > SLOW_MS ? COARSE : this.pace < QUICK_MS ? 1 : this.share;
    }
    return this.share;
  }

  /** The circle around the chosen unit, and that of the range of its group. */
  marks() {
    const { camera, chosen } = this;
    if (!chosen) return { ring: NO_CIRCLE, range: NO_CIRCLE, rangeColour: [0, 0, 0] };
    const { x, z, group, shape } = chosen, rangeM = threatRange(group, loadTables());
    const radius = 1.44 * shape.radiusM * camera.growthOf(chosen);
    return { ring: camera.mode === 'unit' ? NO_CIRCLE : [x, z, Math.max(radius, 2), 1], rangeColour: SIDES[group.side],
      range: rangeM > 0 && rangeM < TABLE_M * 0.8 ? [x, z, rangeM, Math.round(rangeM / 14)] : NO_CIRCLE };
  }

  // ---- words

  /** Everything that is written, again: at the start, and in another language. */
  write() {
    this.element.setAttribute('aria-label', t('view3d.title'));
    this.canvas.setAttribute('aria-label', t('view3d.canvas'));
    this.writeCommands();
    this.writeCard();
    if (!this.place) return;
    this.named = namedGroups(this.units);
    this.paintBoard();
    this.writeNotes();
    this.redraw();
  }

  writeCommands() {
    const { camera } = this, stretched = camera?.wantedStretch > 1;
    const command = (id, picture, onClick) => button({ label: t(`view3d.${id}`), icon: picture, iconOnly: true, name: `view3d.${id}`,
      disabled: !camera, onClick });
    const north = command('north', 'north', () => this.go(() => camera.faceNorth()));
    const all = command('all', 'overview', () => this.go(() => camera.seeAll()));
    const exaggerate = () => {
      camera.wantedStretch = stretched ? 1 : 2;
    };
    const stretch = button({ label: stretched ? '×2' : '×1', name: 'view3d.stretch', pressed: stretched,
      disabled: camera?.mode !== 'table', onClick: () => this.go(exaggerate, 450) });
    for (const name of ['title', 'aria-label']) stretch.setAttribute(name, t('view3d.stretch'));
    const close = button({ label: t('view3d.close'), icon: 'close', iconOnly: true, name: 'view3d.close', onClick: () => this.close() });
    this.needle = north.querySelector('svg');
    keepFocus(this.commands, [close, north, stretch, all]);
  }

  writeCard() {
    const { camera, chosen: unit, building, place } = this;
    const shown = { unit, building, mode: camera?.mode ?? 'table', distanceM: camera?.helicopter.distanceM, baseM: place?.ground.baseM };
    keepFocus(this.card, cardOf(shown, { look: mode => this.look(mode), setDistance: metres => this.setDistance(metres),
      close: () => this.forget() }));
  }

  writeNotes() {
    this.notes.textContent = this.place.lacks.map(what => t(`view3d.lack.${what}`)).join(' ');
  }

  /** What follows the eye: the names, the compass, the scale, and what is in sight. */
  writeAround() {
    const { camera, place, units, chosen } = this, sight = chosen && sightText(camera, unit => this.hiddenBy(unit));
    this.needle.style.transform = `rotate(${camera.northDeg}deg)`;
    this.sight.hidden = !sight;
    if (sight) [...this.sight.children].forEach((child, i) => say(child, i ? ` · ${sight[i]}` : sight[i]));
    this.labels.write(this.named);
    this.labels.place(this.named, camera, { chosen, isHidden: unit => this.hiddenBy(unit) !== null, covered: this.covered() });
    this.ruler.show(camera, { growth: Math.max(1, ...units.map(unit => camera.growthOf(unit))),
      supposed: [place.buildings.some(building => building.onTable) && 'heights', this.trees.length > 0 && 'trees'].filter(Boolean) });
  }

  /** Where the words and the commands are: the names keep out of there. */
  covered() {
    const { left, top } = this.element.getBoundingClientRect();
    return [this.sight, this.notes, this.commands, this.card, this.ruler.element].map(element => element.getBoundingClientRect())
      .filter(({ width }) => width > 0).map(box => ({ left: box.left - left, top: box.top - top, wide: box.width, tall: box.height }));
  }

  paintBoard() {
    this.theme = themeOf(this.element);
    this.renderer.setBoard(paintBoard(this.theme.css, t('view3d.cardinals')), this.theme);
  }

  /** The colours of the page have changed. */
  dress() {
    if (!this.place) return;
    this.labels.measure();
    this.paintBoard();
    this.redraw();
  }
}

/** The groups that are named: a site of several groups goes by its main one, and buildings give way to units. */
function namedGroups(units) {
  const byGroup = new Map();
  for (const unit of units) byGroup.set(unit.group, [...(byGroup.get(unit.group) ?? []), unit]);
  return [...byGroup].filter(([group]) => !group.meta?.set).map(([group, mates]) => {
    const mean = axis => mates.reduce((sum, unit) => sum + unit[axis], 0) / mates.length, [x, z] = [mean('x'), mean('z')];
    const far = unit => Math.hypot(unit.x - x, unit.z - z);
    return { id: group.id, title: groupTitle(group), colour: SIDE_COLOURS[group.side], rank: group.category === 'static' ? 1 : 0,
      units: mates, unit: mates.reduce((best, unit) => (far(unit) < far(best) ? unit : best)) };
  });
}

/** Writes the children again; the button or the field that had the focus keeps it. */
function keepFocus(element, children) {
  const { activeElement } = document, name = element.contains(activeElement) ? activeElement.name : '';
  element.replaceChildren(...children);
  if (name) element.querySelector(`[name="${CSS.escape(name)}"]`)?.focus({ preventScroll: true });
}
