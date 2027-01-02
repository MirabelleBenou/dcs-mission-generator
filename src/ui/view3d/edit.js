/**
 * What one changes in the view. The gestures, the refusals, the tools and the steps of undo are those of the map (src/ui/map): the view
 * only says which point of the ground is under the finger, and shows what they answer.
 */
import { loadTables } from '../../core/tables.js';
import { groupById, groupOfUnit } from '../../core/views.js';
import { t } from '../i18n.js';
import { createGestures } from '../map/gestures.js';
import { canTurn } from '../map/handles.js';
import { createHint } from '../map/hint.js';
import { leave } from '../map/keys.js';
import { laidInHand } from '../map/tools/ensemble.js';
import { mode } from '../rp.js';
import { isSiteLocked } from '../sets.js';
import { toDcs, toView } from './ground.js';
import { createHandles } from './handles.js';
import { footOf, unitsOf } from './units.js';
import { RADIANS } from './vectors.js';

const HANDLE_M = 9;
const ON_THE_MAP = ['target', 'flight'];       // these tools ask for what only the map shows

/** One metre along a heading, to the east and to the south. */
const headingWay = deg => [Math.sin(deg * RADIANS), -Math.cos(deg * RADIANS)];

export class Editing {
  /**
   * @param {import('./view.js').View} view
   * @param {(point: { x: number, y: number }) => void} tapGround  what a finger on the ground does, with the tool in hand
   */
  constructor(view, tapGround) {
    const say = createHint(view.element);
    /** At the end of the ground that is shown, what is held goes no further: that is said, unless it cannot even stay there. */
    const hint = (spot, text, refused) => say(spot, this.isAtEdge && !refused ? t('view3d.edge') : text, refused);
    Object.assign(this, { view, app: view.app, tapGround, hint, isAtEdge: false, last: { shown: null, place: null, units: [] } });
    this.handles = createHandles({ hold: event => this.holdHandle(event), nudge: grip => this.gestures().nudge(grip),
      take: () => this.app.session.offer.get()?.take() });
  }

  /** The tool in hand must be one of those that the view has. */
  begin() {
    const { tool } = this.app.session, { name, options } = tool.get();
    if (ON_THE_MAP.includes(name) || options.addPoints || options.several) tool.set('choose', { addPoints: false, several: false });
  }

  /** From a unit one only looks. */
  get isOn() {
    const { place, camera } = this.view;
    return mode() === 'edit' && Boolean(place) && camera.mode === 'table';
  }

  get isChoosing() {
    return this.isOn && this.app.session.tool.get().name === 'choose';
  }

  /** Is the chosen flight on the deck of a ship? */
  isOnDeck() {
    const { selection, store } = this.app.session, chosen = selection.get();
    const padId = chosen?.kind === 'group' ? groupById(store.state, chosen.id).route[0]?.padUnitId : null;
    return Boolean(padId) && groupOfUnit(store.state, padId)?.category === 'ship';
  }

  /** On the map, a parked flight is dragged from base to base: here the others are out of sight. */
  gestures() {
    const gestures = createGestures(this.app, this.hint, () => gestures.stay(t(this.isOnDeck() ? 'view3d.onDeck' : 'view3d.parked')));
    return gestures;
  }

  // ---- by hand

  /** What a finger that comes down there takes along; null leaves the view its turn. @param {[number, number]} at */
  hold(at) {
    const unit = this.isChoosing && this.view.unitAt(at);
    return unit ? this.drag(`unit ${unit.id}`, unit, at) : null;
  }

  holdHandle(event) {
    const { stage, camera } = this.view, turning = this.turning();
    if (event.button || !turning) return;
    const at = stage.placeOf(event), spot = this.view.pointAt(at);
    if (!spot) return;
    const { x, z } = toView(this.view.centre, spot);
    stage.hands.take(event, this.drag('heading', { x, y: camera.ground.heightAt(x, z), z }, at));
  }

  /** One gesture of the map. The foot of what is held stays as far from the finger as when it was taken. */
  drag(grip, held, at) {
    const { x, y, z, flying } = held;
    const { view } = this, { camera, centre } = view, gesture = this.gestures().hold(grip, toDcs(centre, { x, z })), editing = this;
    if (!gesture) return null;
    const leaving = done => (...given) => {
      this.isAtEdge = false;
      return done(...given);
    };
    const foot = camera.toScreen([x, footOf(held, camera.stretch), z]), aside = [at[0] - foot[0], at[1] - foot[1]];
    return {
      move([left, top], finger) {
        const under = [left - aside[0], top - aside[1]], height = flying ? y : null, point = view.pointAt(under, height);
        editing.isAtEdge = !point;
        const held = point ?? view.pointAt(under, height, true);
        if (held) gesture.move(held, { x: left, y: top, finger });
      },
      end: leaving(gesture.end),
      cancel: leaving(gesture.cancel),
    };
  }

  /** Something is put there, with the tool in hand. @returns {boolean}  false when it is the one that chooses */
  put(at) {
    if (!this.isOn || this.isChoosing) return false;
    const point = this.view.pointAt(at);
    if (point) this.tapGround(point);
    return true;
  }

  /**
   * The units of the ensemble in hand, where they would be put, those that cannot stand in another colour; the same list as long as nothing
   * of it changes.
   */
  ghostUnits() {
    const { app, view: { place } } = this, shown = this.isOn ? laidInHand(app) : null, { last } = this;
    if (shown === last.shown && place === last.place) return last.units;
    const groups = (shown?.laid.units ?? []).map((unit, i) => ({ id: -1 - i, category: unit.category, side: unit.why ? 'wrong' : unit.side,
      route: [], units: [{ kind: null, linkedTo: null, ...unit, id: -1 - i }] }));
    this.last = { shown, place, units: groups.length ? unitsOf(groups, loadTables(), place.centre, place.ground) : [] };
    return this.last.units;
  }

  /** The tool in hand has changed, or what it holds. */
  followTool() {
    const { view } = this;
    if (view.place && view.ghost !== this.ghostUnits()) view.followState(false);
    view.redraw();
  }

  /** One thing at a time: the place that is offered, then the tool. @returns {boolean}  was there anything to leave? */
  stepBack() {
    const { session } = this.app;
    if (!this.isOn || (this.isChoosing && !session.offer.get())) return false;
    leave(session);
    return true;
  }

  // ---- what is seen of it

  /** What the handle turns, or null. */
  turning() {
    const { view, app } = this, { held, chosen, mates, place } = view;
    const isAlone = held?.level === 'unit';
    if (!this.isChoosing || !chosen || !canTurn(held.group, isAlone) || isSiteLocked(app.store.state, held.group.id)) return null;
    const thing = isAlone ? chosen.view : held.group, { x, z } = toView(place.centre, thing);
    if (!mates.length || !view.camera.ground.table.holds(x, z)) return null;
    const [east, south, radiusM] = view.marks().ring, way = headingWay(thing.headingDeg), aside = [x - east, z - south];
    const along = aside[0] * way[0] + aside[1] * way[1], within = radiusM ** 2 - aside[0] ** 2 - aside[1] ** 2 + along ** 2;
    return { x, z, headingDeg: thing.headingDeg, outM: Math.max(0, Math.sqrt(Math.max(0, within)) - along) };
  }

  /** Where the handle of what is in hand is going to be, for the view to hold it too. @returns {Object[]}  as a unit, or nothing */
  room() {
    const turning = this.turning();
    if (!turning) return [];
    const { x, z, headingDeg, outM } = turning, far = outM * 1.1 + HANDLE_M, [east, south] = headingWay(headingDeg);
    return [{ x: x + east * far, z: z + south * far, y: 0, flying: false }];
  }

  write(bottomPx) {
    const { view, app } = this;
    const offer = this.isOn ? app.session.offer.get() : null;
    this.handles.place(view.camera, { turning: this.turning(), offer, centre: view.centre, bottomPx });
  }

  /** The place that is offered comes in sight, with the one that was refused. */
  async showOffer(offer) {
    const { view, app: { session } } = this, { camera } = view;
    if (!offer || !this.isOn) return view.redraw();
    if (!view.holds(offer.to)) await view.place.bring(toView(view.centre, offer.to));
    if (session.offer.get() !== offer || !this.isOn) return undefined;
    const spots = [offer.from, offer.to].map(point => {
      const { x, z } = toView(view.centre, point);
      return { x, z, y: camera.ground.heightAt(x, z), flying: false };
    });
    return spots.every(spot => view.isInPicture(spot)) ? view.redraw() : view.go(() => camera.seeUnits(spots, view.wordsOver()));
  }
}
