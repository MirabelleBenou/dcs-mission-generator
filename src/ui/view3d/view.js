/**
 * The view in 3D, over the map: it follows the state and the choice of the page, and gives back what is chosen in it. Nothing is drawn
 * unless something changes.
 */
import { loadTables } from '../../core/tables.js';
import { groupById, groups } from '../../core/views.js';
import { el, rewrite } from '../dom.js';
import { heldBy, heldName, stepBack, touched } from '../held.js';
import { t } from '../i18n.js';
import { mode } from '../rp.js';
import { INK, SIDE_COLOURS } from '../map/look.js';
import { threatRange } from '../map/things.js';
import { setOf } from '../sets.js';
import { groupOfRef } from '../titles.js';
import { hitBuilding } from './buildings.js';
import { numbersOf, paintBoard, themeOf } from './board.js';
import { Camera, NARROW_PX } from './camera.js';
import { cardOf, createRuler, factsText, say, sightText } from './card.js';
import { Commands } from './commands.js';
import { Editing } from './edit.js';
import { PIECE_M, TABLE_M, toDcs, toView, touches } from './ground.js';
import { createLabels, namedGroups } from './labels.js';
import { landmarkOf } from './landmark.js';
import { createNotes } from './notes.js';
import { Place } from './place.js';
import { hiddenBy } from './sight.js';
import { NO_MARKS, Stage, calm } from './stage.js';
import { clearTrees } from './trees.js';
import { footOf, unitsOnTable } from './units.js';
import { clamp } from './vectors.js';

const FINGER_PX = 24;
const LOW_PX = 420;                            // a phone on its side
const NEAR_M = 6000;                           // the ground of another place comes under the same eye
const EDGE_M = 100;                            // nearer to the edge, what is chosen is as good as off the table
const CROWN_M = 20;                            // a unit so close to a piece may stand under one of its trees
const SIDES = Object.fromEntries(Object.entries({ ...SIDE_COLOURS, wrong: INK }).map(([side, colour]) => [side, numbersOf(colour)]));

export class View {
  /**
   * @param {import('../app.js').App} app
   * @param {(point: { x: number, y: number }) => void} tapGround  what a finger on the ground does, with the tool in hand
   * @param {() => void} onClose
   */
  constructor(app, tapGround, onClose) {
    Object.assign(this, { app, onClose, place: null, camera: null, units: [], named: [], held: null, mates: [], chosen: null,
      tapped: null, building: null, turn: 0, trees: new Map(), measured: null, unfolded: false });
    this.stage = new Stage({ marks: () => this.marks(), onDrawn: () => this.writeAround(), tap: at => this.tap(at),
      hold: at => this.editing.hold(at), hover: at => this.hover(at) });
    this.canvas = this.stage.canvas;
    this.stage.keys = this.element = el('section', { class: 'mg-3d', onkeydown: event => this.stepBack(event) }, this.canvas);
    this.labels = createLabels(id => this.chooseGroup(id));
    this.ruler = createRuler();
    this.sight = el('p', { class: 'mg-3d-sight', hidden: true }, el('b'), el('span'));
    this.notes = createNotes();
    this.card = el('section', { class: 'mg-3d-card', 'aria-live': 'polite', hidden: true });
    this.facts = el('span', { class: 'mg-data-3d' });
    this.commands = new Commands(this);
    /** What the panel and the bar show of it. */
    this.lent = { facts: this.facts, fromUnit: this.commands.fromUnit };
    this.editing = new Editing(this, tapGround);
    this.element.append(this.labels.element, this.editing.handles.element,
      el('div', { class: 'mg-3d-top' }, this.sight, this.notes.element), this.commands.element,
      this.bottom = el('div', { class: 'mg-3d-bottom' }, this.card, this.ruler.element));
  }

  /** Puts the view over the map. @param {{ x: number, y: number }} centre */
  open(centre) {
    const wrap = document.querySelector('.mapwrap'), { session, store } = this.app;
    this.under = [...wrap.children].filter(child => !child.inert && !child.matches('.mg-tools'));     // the bar serves both
    this.under.forEach(child => child.toggleAttribute('inert', true));
    wrap.append(this.element);
    this.editing.begin();
    this.write();
    this.canvas.focus({ preventScroll: true });
    if (!this.stage.start()) return this.giveUp();
    this.renderer = this.stage.renderer;
    const watch = (run, ...elements) => {
      const observer = new ResizeObserver(() => {
        this.measured = null;
        run();
      });
      elements.forEach(element => observer.observe(element));
      return () => observer.disconnect();
    };
    this.leave = [watch(() => this.resize(), this.element),
      watch(() => this.uncover(), document.querySelector('.mg-tools')),                    // it grows once something is in hand
      watch(() => this.writeBottom(), this.bottom, this.ruler.element, this.commands.element, this.notes.element, this.sight),
      watch(() => this.writeCard(), this.facts),                                            // the panel shows it, or no longer does
      store.subscribe(() => this.followState()), session.selection.subscribe(() => this.followChoice()),
      session.onShow(() => this.goToChosen()), session.offer.subscribe(offer => this.camera && this.editing.showOffer(offer)),
      session.tool.subscribe(() => this.editing.followTool())];
    return this.load(centre);
  }

  /** The device cannot draw it: a sentence, and the way back. */
  giveUp() {
    this.element.classList.add('mg-3d-none');
    this.notes.write([t('view3d.noWebgl')], true);
  }

  close() {
    this.turn++;
    this.stage.close();
    this.place?.close();
    this.notes.stop();
    root.style.removeProperty('--mg-3d-height');
    this.leave?.forEach(stop => stop());
    this.element.remove();
    this.under.forEach(child => child.toggleAttribute('inert', false));
    this.onClose();
  }

  // ---- what it shows

  /** Gathers the ground around a point, then shows the table, and what is chosen on it. */
  async load(centre) {
    const mine = ++this.turn;
    this.wanted = centre;
    this.notes.write([t('view3d.loading')], true);
    const { renderer } = this, isMine = run => piece => mine === this.turn && run(piece);
    const told = { prepare: (piece, breathe) => renderer.prepare(piece, breathe), come: isMine(piece => this.come(piece)),
      gone: isMine(piece => this.lose(piece)), around: isMine(() => this.changeCountry()) };
    const place = await new Place(centre, this.app.terrain, told).gather();
    if (mine !== this.turn) return void place.close();
    this.place?.close();
    const pieces = [...place.pieces.values()], mean = i => pieces.reduce((sum, one) => sum + one.country[i], 0) / pieces.length;
    const country = [0, 1, 2].map(mean);
    Object.assign(this, { place, camera: new Camera({ ground: place.ground, calm }), units: [], trees: new Map(), building: null,
      known: new WeakMap(), hides: null, country: null });
    this.stage.camera = this.camera;
    renderer.setPlace({ ground: place.ground, country });
    pieces.forEach(piece => renderer.addPiece(piece));
    this.paintBoard();
    this.resize();
    this.camera.compute(performance.now());
    this.commands.write();
    this.followState();
    this.goToChosen();
    this.writeNotes();
  }

  /** The middle of the view, in the frame of DCS. */
  get centre() {
    return this.place.centre;
  }

  /** A piece of ground has come, with what stands on it. */
  come(piece) {
    this.renderer.addPiece(piece);
    this.renew(piece);
    this.writeNotes();
    // around the table, the ground is only made ready: nobody sees it yet
    if (this.camera.mode === 'unit' || touches(piece, this.place.ground.table, (TABLE_M + PIECE_M) / 2)) this.redraw();
  }

  lose(piece) {
    this.renderer.dropPiece(piece);
    this.trees.delete(piece.key);
    this.renew(piece);
  }

  /** The units over a piece that has come or gone. */
  renew(piece) {
    const isOver = unit => touches(toView(this.centre, unit), piece, PIECE_M / 2 + 1);
    const over = groups(this.app.store.state).filter(({ units }) => units.some(isOver));
    over.forEach(group => this.known.delete(group));
    this.hides = null;
    if (over.length) this.followState(false);
  }

  changeCountry() {
    this.renderer.setAround();
    this.country = null;
    this.redraw();
  }

  /** The terrain has come, or gone, even while the view was loading without it. */
  reload() {
    if (!this.renderer) return;
    const table = this.place?.ground.table;
    this.load(this.place && this.wanted === this.centre ? toDcs(this.centre, table) : this.wanted);
  }

  /** The units again, if what is on the table is not the same. @param {boolean} [goes]  the view goes after what has left the table */
  followState(goes = this.chosen !== null) {
    const { place, app, units } = this;
    if (!place || !app.store) return;
    const { state, gesturing } = app.store, isPutDown = this.wasHeld && !gesturing;
    this.wasHeld = gesturing;
    const now = unitsOnTable(state, loadTables(), place.centre, place.ground, this.known);
    const same = now.length === units.length && now.every((one, i) => one === units[i]);
    const isFirst = this.shownOn !== place, ghost = this.editing.ghostUnits();
    if (!same || isFirst || ghost !== this.ghost) this.renderer.setUnits([...now, ...(this.ghost = ghost)], side => SIDES[side]);
    if (isFirst || (!gesturing && (!same || this.treesLate))) this.clear(now);
    this.treesLate = gesturing && (!same || this.treesLate);
    this.commands.writeSteps();
    // the view waits for the hand before it goes after what was dragged to the edge
    if (same && this.units === units && this.shownOn === place && !isPutDown) return;
    this.shownOn = place;
    this.units = now;
    this.named = namedGroups(now);
    this.followChoice(goes);
  }

  /** The trees leave room for the units: those of the way are not felled at each step, only where a hand puts something down. */
  clear(units) {
    for (const piece of this.place.pieces.values()) {
      const reach = unit => PIECE_M / 2 + CROWN_M + unit.shape.radiusM * 1.2;
      const before = this.trees.get(piece.key) ?? piece.trees;
      const trees = clearTrees(piece.trees, units.filter(unit => !unit.flying && touches(unit, piece, reach(unit))));
      this.trees.set(piece.key, trees);
      if (before.length !== trees.length || trees.some((tree, i) => tree !== before[i])) this.renderer.setTrees(piece, trees);
    }
    this.hides = null;
  }

  /** What is chosen in the page is chosen here; when it is not on the table, the view goes there. */
  followChoice(goes = true) {
    if (!this.place) return;
    const { session, store: { state } } = this.app, ref = session.selection.get(), held = heldBy(session);
    const together = held?.level === 'site' ? setOf(state, held.group.id).members : held ? [held.group] : [];
    this.held = held;
    this.mates = this.units.filter(one => together.some(({ id }) => id === one.group.id));
    this.chosen = this.mates.find(({ id }) => id === (held.unitId ?? this.chosen?.id)) ?? this.mates[0] ?? null;
    if (this.chosen) this.building = null;
    this.camera.unit = this.chosen;
    if (this.chosen && this.camera.mode === 'unit') this.camera.seeFrom();
    if (!this.chosen && this.camera.mode !== 'table') this.camera.go(() => this.camera.seeAll(), performance.now());
    this.writeCard();
    this.redraw();
    const spot = ref && this.spotOf(ref);
    if (goes && spot && !this.holds(spot)) this.goAfter(spot);
  }

  /** From near, the eye goes over the ground to it, once that is there; from far, another place is shown. */
  async goAfter(spot) {
    const { store, session } = this.app, { place, turn } = this, at = toView(this.centre, spot), { table } = place.ground;
    if (store.gesturing) return;
    if (Math.hypot(at.x - table.x, at.z - table.z) > NEAR_M) return void this.load(spot);
    const chosen = session.selection.get();
    await place.bring(at);
    if (turn !== this.turn || chosen !== session.selection.get()) return;
    if (this.mates.length) this.goToChosen();
    else this.go(() => this.camera.seeSpot(at.x, at.z));
  }

  /** Back to what is chosen, else to the objective of the mission. */
  recentre() {
    const { session, store: { state } } = this.app, ref = session.selection.get();
    this.goAfter((ref && this.spotOf(ref)) ?? landmarkOf(state) ?? this.centre);
  }

  /** Is this point of the view in the picture, clear of its edges and of what is written over it? */
  isInPicture(unit) {
    const { camera } = this, { top, bottom } = this.wordsOver();
    const [left, down, ahead] = camera.toScreen([unit.x, footOf(unit, camera.stretch), unit.z]);
    const isBetween = (value, least, most) => value > least + FINGER_PX && value < most - FINGER_PX;
    return ahead > 0 && isBetween(left, 0, camera.width) && isBetween(down, top, camera.height - bottom);
  }

  /**
   * The point under a pixel, in the frame of DCS: on the ground, or at a height for what flies. Off the table, null, or with `isHeld` the
   * closest one that is on it, near enough to its edge for the view to follow once it is put there.
   */
  pointAt(at, height = null, isHeld = false) {
    const { camera, centre } = this, { eye, stretch } = camera.frame, way = camera.ray(at);
    const metres = height === null ? camera.hitGround(way) : (height * stretch - eye[1]) / way[1];
    const [x, z] = [0, 2].map(axis => eye[axis] + way[axis] * metres);
    if (!(metres > 0)) return null;
    const { table } = camera.ground, within = (value, middle) => clamp(value, middle + 1 - TABLE_M / 2, middle + TABLE_M / 2 - 1);
    if (table.holds(x, z)) return toDcs(centre, { x, z });
    return isHeld ? toDcs(centre, { x: within(x, table.x), z: within(z, table.z) }) : null;
  }

  /** Where the chosen thing is, in the frame of DCS. */
  spotOf({ kind, id }) {
    const { state } = this.app.store, group = groupOfRef(state, { kind, id });
    if (group) return group.units.find(unit => kind === 'unit' && unit.id === id) ?? group.units[0];
    return kind === 'target' ? state.meta.targets.find(target => target.id === id) : null;
  }

  holds(spot) {
    return touches(toView(this.centre, spot), this.place.ground.table, TABLE_M / 2 - EDGE_M);
  }

  goToChosen() {
    const { camera, mates } = this;
    if (camera && mates.length) this.go(() => camera.seeUnits(mates, this.wordsOver(), this.editing.room()));
  }

  /**
   * What is over the picture, from its top and from its bottom, in pixels: the editing bar, and where there is little room the words. What
   * one unfolds lies over it for a moment, and moves nothing.
   */
  wordsOver() {
    return this.measure().over;
  }

  /** Where the words and the commands are: read once, until one of them changes. */
  measure() {
    if (this.measured) return this.measured;
    const { element, card, sight, ruler: { element: ruler }, commands: { element: commands } } = this;
    const low = element.classList.contains('mg-3d-low');
    const boxOf = part => part.getBoundingClientRect(), all = boxOf(element), bar = boxOf(document.querySelector('.mg-tools'));
    const isSmall = low || element.classList.contains('mg-3d-narrow');
    const under = [bar, ...(isSmall ? [ruler, card.firstElementChild ?? card].map(boxOf) : [])];
    const over = { top: low ? boxOf(commands).bottom - all.top : 0,
      bottom: Math.max(0, ...under.filter(isThere).map(({ top }) => all.bottom - top)) };
    // the names keep out of there
    const covered = [sight, this.notes.element, commands, card, ruler].map(boxOf).filter(isThere)
      .map(box => ({ left: box.left - all.left, top: box.top - all.top, wide: box.width, tall: box.height }));
    this.measured = { over, covered };
    return this.measured;
  }

  /** What one looks at stays in the middle of what they leave. */
  leaveRoom() {
    const { top, bottom } = this.wordsOver(), { classList } = this.element, isBeside = this.unfolded && classList.contains('mg-3d-low');
    return this.camera.leave((bottom - top) / 2, isBeside && !this.card.hidden ? this.card.offsetWidth / 2 : 0);
  }

  /** What was just taken in hand comes up from under the bar, as far as the top leaves room. */
  uncover() {
    if (!this.camera?.frame) return;
    this.leaveRoom();
    const { camera, held, chosen, mates, element } = this, { top, bottom } = this.wordsOver();
    this.redraw();
    if (!bottom || !chosen || camera.mode !== 'table') return;
    const heights = (held?.level === 'unit' ? [chosen] : mates)
      .map(unit => camera.toScreen([unit.x, footOf(unit, camera.stretch), unit.z])[1]);
    if (Math.max(...heights) > element.clientHeight) return;                              // it is not looked at
    const under = Math.max(...heights) + FINGER_PX - (element.clientHeight - bottom), room = Math.min(...heights) - 2 * FINGER_PX - top;
    if (Math.min(under, room) > 0) this.go(() => camera.slide(0, -Math.min(under, room)), 300);
  }

  /** The messages of the page go above the words at the bottom. */
  writeBottom() {
    root.style.setProperty('--mg-3d-height', `${this.bottom.offsetHeight}px`);
    if (!this.camera?.frame) return;
    if (this.leaveRoom()) this.redraw();
    else this.writeAround();                                             // the names alone may have more room, or less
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

  /**
   * A tap chooses, as on the map: all that stands together first, then, with the next taps, the group and the unit under the finger.
   * On a building, it says what it is; elsewhere, nothing is chosen any more.
   */
  tap(at) {
    const { camera, place, app: { session } } = this, unit = this.unitAt(at), now = session.selection.get();
    camera.byHand = true;                                      // what grows in the bar does not take the ground away from the finger
    if (unit) {
      if (session.tool.get().name !== 'choose') session.tool.set('choose');
      this.chosen = unit;                                      // from there one looks, even when its whole group is in hand
      this.choose(touched(session, { groupId: unit.group.id, unitId: unit.id, again: now !== null && now === this.tapped, apart: true }));
      this.tapped = session.selection.get();
      this.followChoice();
      return this.uncover();
    }
    if (camera.mode !== 'table' || this.editing.put(at)) return;
    const way = camera.ray(at), { eye, stretch } = camera.frame;
    const onTable = place.buildings.filter(({ x, z }) => camera.ground.table.holds(x, z));
    this.choose(mode() === 'edit' ? stepBack(session) : null);
    this.building = this.held ? null : hitBuilding(onTable, eye, way, camera.hitGround(way), stretch).building;
    this.writeCard();
  }

  /** A mouse says what it can take along. */
  hover(at) {
    this.canvas.classList.toggle('mg-3d-hold', this.editing.isChoosing && this.unitAt(at) !== null);
  }

  /** The unit under a finger: its body or the head of its pin. */
  unitAt([px, py]) {
    const { camera, chosen } = this;
    let [best, least] = [null, FINGER_PX];
    for (const unit of this.units) {
      if (camera.mode === 'unit' ? unit === chosen : !camera.ground.table.holds(unit.x, unit.z)) continue;
      const grown = camera.growthOf(unit), sizePx = 2 * unit.shape.radiusM * grown * camera.frame.focalPx / camera.distanceTo(unit);
      const away = (share, up) => {
        const height = footOf(unit, camera.stretch) + unit.shape.heightM * grown * share;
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
    this.stage.go(change, ms);
    this.writeCard();
    this.commands.write();
  }

  look(mode) {
    const { camera } = this;
    this.go(() => (mode === 'unit' ? camera.seeFromUnit() : camera.seeTable()), 900);
    this.canvas.focus({ preventScroll: true });
    if (mode !== 'table') this.fetchCountry();
  }

  /** From the table, nobody sees the country around it: its map is only asked for when somebody looks further. */
  async fetchCountry() {
    const { place } = this, { x, z } = this.chosen, { around } = place.ground, { asked } = this;
    if (asked?.around === around && Math.hypot(asked.x - x, asked.z - z) < NEAR_M / 4) return;
    this.asked = { around, x, z };
    const country = await place.gatherCountry({ x, z });
    if (place !== this.place || around !== place.ground.around) return;
    Object.assign(this, { country, hides: null });
    this.renderer.setCountry(country);
    this.redraw();
  }

  /** What hides a unit from where the eye is going to be. */
  hiddenBy(unit) {
    const { camera, place, trees } = this;
    this.hides ??= { ground: place.ground, buildings: [...place.buildings, ...(this.country?.buildings ?? [])],
      trees: [...place.pieces.keys()].flatMap(key => trees.get(key) ?? []) };
    return hiddenBy(camera.aim(unit), camera.pose().eye, this.hides);
  }

  /** One thing at a time: the eye comes back to the table, one step back in what is in hand, then the view goes away. */
  stepBack(event) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    if (this.stage.hands?.drop()) return;
    if (this.camera && this.camera.mode !== 'table') this.look('table');
    else if (this.editing.stepBack()) return;
    else if (this.held) this.choose(stepBack(this.app.session));
    else if (this.building) this.forget();
    else this.close();
  }

  forget() {
    this.camera.byHand = true;
    this.building = null;
    this.choose(null);
    this.writeCard();
  }

  // ---- a picture

  redraw() {
    this.stage.redraw();
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.element;
    const narrow = width < NARROW_PX, { classList } = this.element, before = classList.value;
    classList.toggle('mg-3d-narrow', narrow);
    const low = height < LOW_PX && !narrow;
    classList.toggle('mg-3d-low', low);
    if (!width || !height || !this.camera) return;
    this.writeCard();                                                    // the panel may be beside it now, or no longer
    this.measured = null;
    const { top, bottom } = this.wordsOver();
    this.camera.lift = (bottom - top) / 2;
    this.camera.resize(width, height);
    this.redraw();
    if (classList.value !== before && this.camera.mode === 'table') this.goToChosen();                // the words are elsewhere
  }

  /** Is a whole in hand, and not one unit? From a unit, one looks at a unit all the same. */
  holdsMany() {
    return this.camera?.mode === 'table' && this.held?.level !== 'unit' && this.mates.length > 1;
  }

  many() {
    return { mates: this.mates, held: this.held, name: heldName(this.app.store.state, this.held) };
  }

  /** The circle around what is in hand, and that of the range of its group. */
  marks() {
    const { camera, chosen } = this;
    if (!chosen) return NO_MARKS;
    const { x, z, group, shape } = chosen, rangeM = threatRange(group, loadTables());
    const around = one => 1.44 * one.shape.radiusM * camera.growthOf(one), radius = around(chosen);
    const marks = { ...NO_MARKS, rangeColour: SIDES[group.side] };
    if (rangeM > 0 && rangeM < TABLE_M * 0.8) marks.range = [x, z, rangeM, Math.round(rangeM / 14)];
    if (this.holdsMany()) return { ...marks, ring: [...circleAround(this.mates, around), 1] };
    return camera.mode === 'unit' ? marks : { ...marks, ring: [x, z, Math.max(radius, 2), 1], chosen: this.units.indexOf(chosen) };
  }

  // ---- words

  /** Everything that is written, again: at the start, and in another language. */
  write() {
    this.element.setAttribute('aria-label', t('view3d.title'));
    this.canvas.setAttribute('aria-label', t('view3d.canvas'));
    this.commands.write();
    this.writeCard();
    if (!this.place) return;
    this.named = namedGroups(this.units);
    this.paintBoard();
    this.writeNotes();
    this.redraw();
  }

  /** One reads the mission, or one changes it: the mode is that of the map. */
  followMode() {
    this.commands.write();
    this.writeCard();
    this.redraw();
  }

  /** One line, unless the panel already says who it is: then the panel has what only the view knows. */
  writeCard() {
    const { camera, chosen: unit, building, place } = this;
    const shown = { unit, building, many: this.holdsMany() && this.many(), baseM: place?.ground.baseM };
    say(this.facts, camera ? factsText(shown) : '');
    const isKnown = unit && this.facts.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true });
    const about = unit ? 'unit' : building ? 'building' : 'nothing';
    if (about !== this.card.dataset.about) this.unfolded = false;
    this.card.dataset.about = about;
    this.card.hidden = about === 'nothing' || Boolean(isKnown);
    rewrite(this.card, cardOf(shown, this.unfolded, { close: () => this.forget(), fold: () => {
      camera.byHand = true;
      this.unfolded = !this.unfolded;
      this.writeCard();
    } }));
    this.measured = null;
    this.commands.writeFromUnit();
    if (camera?.frame) this.leaveRoom();
    if (place) this.writeNotes();
  }

  writeNotes() {
    const { chosen, building, place } = this;
    this.notes.write([!chosen && !building && t('view3d.touch'), ...place.lacks.map(what => t(`view3d.lack.${what}`))].filter(Boolean));
  }

  /** What follows the eye: the names, the compass, the scale, and what is in sight. */
  writeAround() {
    const { camera, place, units, chosen } = this, { table } = camera.frame, { ground } = place, isOutside = camera.mode === 'unit';
    place.follow(table);
    const under = table.map(value => Math.floor((value - TABLE_M / 2) / PIECE_M)).join();
    if (under !== this.under3d) this.writeNotes();                                   // other pieces lack other things
    this.under3d = under;
    const named = this.named.filter(({ unit: { x, z } }) => isOutside || ground.table.holds(x, z)), sight = chosen && sightText(camera);
    this.commands.needle.style.transform = `rotate(${camera.northDeg}deg)`;
    this.sight.hidden = !sight;
    if (sight) [...this.sight.children].forEach((child, i) => say(child, i ? ` · ${sight[i]}` : sight[i]));
    this.editing.write(this.wordsOver().bottom);
    this.labels.write(named);
    // what is in hand has its card and needs no name; with a unit in hand, the name of its group gives the whole back
    this.labels.place(named, camera, { chosen, isHeld: id => this.held?.level !== 'unit' && this.held?.group.id === id,
      isHidden: unit => this.hiddenBy(unit) !== null, covered: this.measure().covered });
    this.ruler.show(camera, { growth: Math.max(1, ...units.map(unit => camera.growthOf(unit))),
      supposed: this.supposed() });
  }

  /** What of the table is only supposed. */
  supposed() {
    const { place: { pieces, ground: { table } } } = this;
    const all = [...pieces.values()].filter(one => touches(one, table, (TABLE_M + PIECE_M) / 2));
    return [['heights', 'buildings'], ['trees', 'trees']].filter(([, what]) => all.some(piece => piece[what].length)).map(([id]) => id);
  }

  paintBoard() {
    const theme = themeOf(this.element);
    this.renderer.setBoard(paintBoard(theme.css, t('view3d.cardinals')), theme);
  }

  /** The colours of the page have changed. */
  dress() {
    if (!this.place) return;
    this.labels.measure();
    this.paintBoard();
    this.redraw();
  }
}

const isThere = ({ width }) => width > 0;
const root = document.documentElement;

/** The smallest circle, or nearly, that holds these units with the one of each: x, z, radius. */
function circleAround(units, radiusOf) {
  const [x, z] = ['x', 'z'].map(axis => {
    const all = units.map(unit => unit[axis]);
    return (Math.min(...all) + Math.max(...all)) / 2;
  });
  return [x, z, Math.max(...units.map(unit => Math.hypot(unit.x - x, unit.z - z) + radiusOf(unit)))];
}
