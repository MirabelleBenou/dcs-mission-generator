/**
 * The mission on the map. It is drawn again when the state, the choice, the tool, the view or the Display menu changes; each layer touches
 * only what is not the same as before.
 */
import { loadTables } from '../../core/tables.js';
import { groupById, groupOfUnit, groups, zones } from '../../core/views.js';
import { heldBy, heldName } from '../held.js';
import { t } from '../i18n.js';
import { setOf } from '../sets.js';
import { groupOfRef, groupTitle, targetTitle } from '../titles.js';
import { display, map, mode, onDisplay, onLanguage, onMode, onUnits, showOnMap, toDcs, toLatLng } from '../rp.js';
import { followSecondTaps } from './again.js';
import { createCard } from './card.js';
import { contourLayer, contoursOf } from './contour.js';
import { createFoldedList } from './folded.js';
import { createGestures } from './gestures.js';
import { groupLayer, leadsOf } from './groups.js';
import { handleLayer } from './handles.js';
import { listenToHands } from './hands.js';
import { listenToKeyboard } from './keys.js';
import { createHint } from './hint.js';
import { labelLayer } from './labels.js';
import { liftAboveBar } from './lift.js';
import { outlineLayer } from './outlines.js';
import { routeLayer } from './routes.js';
import { threatLayer } from './threats.js';
import { zoneLayer } from './zone.js';
import { thingsOf } from './things.js';
import { createTouch, foldedUnder } from './touch.js';
import { closeEnough, unitLayer } from './units.js';

const touch = matchMedia('(pointer: coarse)');
const narrow = matchMedia('(max-width: 1023.98px)');
const NEAR_ZOOM = 12, UNIT_ZOOM = 15;

/**
 * Draws the open mission of the page, and lets the hands change it. To call once the map is ready.
 * @param {import('../app.js').App} app
 * @param {(point: { x: number, y: number }) => void} tapGround  what a finger on the ground does
 */
export function drawMission(app, tapGround) {
  const layers = [], hint = createHint(), card = createCard(app), foldedList = createFoldedList(), secondTaps = followSecondTaps();
  let planned = false, scene = null, chosenAnew = false;
  const draw = () => {
    planned = false;
    foldedList.close();
    scene = app.store && sceneOf(app);
    document.body.classList.toggle('mg-marks-live', Boolean(scene?.touchable));
    document.body.classList.toggle('mg-in-a-row', Boolean(scene?.tool.options.inARow));
    document.body.dataset.mgMode = mode();
    document.body.classList.toggle('mg-placing', Boolean(scene?.editing && (scene.tool.name !== 'choose' || scene.tool.options.addPoints)));
    for (const layer of layers) layer.draw(scene ?? NOTHING);
    card.draw(scene ?? NOTHING);
    if (chosenAnew && !scene?.gesturing) {                    // under a hand that moves something, the map stays
      chosenAnew = false;
      if (scene?.editing) liftAboveBar(scene);
    }
    secondTaps.look();
  };
  const redraw = () => {
    if (!planned) queueMicrotask(draw);
    planned = true;
  };
  layers.push(threatLayer(), outlineLayer(), routeLayer(redraw), contourLayer(), groupLayer(), unitLayer(), labelLayer(), handleLayer(),
    zoneLayer());

  const chosen = () => { chosenAnew = true; };
  onMode(chosen);

  app.onChange(what => {
    if (what === 'mission' && app.store) {
      const { store, session } = app;
      store.subscribe(() => app.store === store && redraw());
      session.onShow(ref => {
        secondTaps.forget();
        goTo(app, ref);
      });
      if (thingsOf(store.state, loadTables()).length) showMission(app);      // an empty one leaves the view where it was
    }
    if (what === 'selection') {
      chosen();
      followChoice(app);
    }
    if (what !== 'view') redraw();
  });
  for (const listen of [onMode, onDisplay, onLanguage, onUnits]) listen(redraw);
  touch.addEventListener('change', redraw);
  map().on('moveend resize', redraw);
  map().on('click', () => mode() === 'read' && app.session?.selection.set(null));

  const touchThing = createTouch(app, () => scene, foldedList);
  listenToHands({
    hold(grip, from) {
      if (mode() !== 'edit' || app.session?.tool.get().name !== 'choose') return null;
      const things = foldedUnder(scene, grip), gestures = createGestures(app, hint);
      return things.length ? gestures.stay(t('map.folded.hold', { n: things.length })) : gestures.hold(grip, from);
    },
    nudge: grip => (mode() === 'edit' && app.session?.tool.get().name === 'choose' ? createGestures(app, hint).nudge(grip) : null),
    tap: touchThing,
  });
  listenToKeyboard(app, () => {
    const { left, top, width, height } = map().getContainer().getBoundingClientRect();
    const grip = document.elementFromPoint(left + width / 2, top + height / 2)?.closest('[data-grip]')?.dataset.grip;
    if (grip) touchThing(grip);
    else tapGround(toDcs(map().getCenter()));
  });
}

const NOTHING = { state: { meta: { targets: [] } }, things: [], leads: [], contours: [], held: null, company: new Set(), close: new Set(),
  display: { routes: 'none', threats: false }, tool: { name: 'choose', options: {} }, selection: null, selected: null, objective: null,
  editing: false, reading: false, terrain: null };

/** All that the layers need to know, once for all of them. */
function sceneOf({ store, session }) {
  const { state, terrain } = store, tables = loadTables(), selection = session.selection.get();
  const things = thingsOf(state, tables), key = keyOf(state, selection), tool = session.tool.get(), editing = mode() === 'edit';
  const selected = things.find(thing => thing.key === key) ?? null;
  const held = heldBy(session), company = new Set((held ? setOf(state, held.group.id).members : []).map(({ id }) => `group ${id}`));
  return { state, terrain, tables, company, things, tool, selection, selected, held, editing, reading: mode() === 'read',
    display: display(), touch: touch.matches, gesturing: store.gesturing, objective: things.find(thing => thing.objective) ?? null,
    close: closeEnough(things), leads: leadsOf(things, selected), contours: contoursOf(state, held),
    touchable: mode() === 'read' || (editing && takesThings(tool)),
    nameOf: (thing, count = 0) => (held && thing === selected ? heldName(state, held) : nameOf(thing, state, count)) };
}

/** What is there already is chosen by a touch with any tool that puts things; the points of a route and the targets may go under it. */
const takesThings = ({ name, options }) => (name === 'choose' ? !options.addPoints : name !== 'target' && !options.from);

function keyOf(state, selection) {
  const group = selection && groupOfRef(state, selection);
  return group ? `group ${group.id}` : selection && `${selection.kind} ${selection.id}`;
}

function nameOf({ kind, view }, state, count) {
  const name = kind === 'target' ? targetTitle(state, view) : groupTitle(view);
  return count ? `${name} ${t('map.folded', { n: count })}` : name;
}

/** The panel shows what is chosen in edit mode, where there is room for both. A zone belongs to its sentence, in the triggers. */
function followChoice(app) {
  const chosen = app.session.selection.get();
  if (chosen && chosen.kind !== 'zone' && mode() === 'edit' && !narrow.matches && app.panel !== 'mission') app.show('mission');
}

/** Shows a thing of the mission; what is seen already does not move the map. */
function goTo(app, { kind, id, point = null }) {
  const { state } = app.store;
  if (!app.onMap && narrow.matches) app.show('map');
  const thing = { group: () => groupById(state, id), unit: () => groupOfUnit(state, id).units.find(unit => unit.id === id),
    zone: () => zones(state).find(zone => zone.id === id), target: () => state.meta.targets.find(target => target.id === id) }[kind]();
  if (!thing) return;
  const place = toLatLng(point === null ? thing : thing.route[point]);
  const near = Math.max(map().getZoom(), kind === 'unit' ? UNIT_ZOOM : NEAR_ZOOM);
  if (near > map().getZoom() || !map().getBounds().pad(-0.15).contains(place)) map().setView(place, near, { animate: false });
}

/** The whole mission: its groups, its buildings, its targets and its routes; the whole theatre when nothing is placed. */
export function showMission({ store: { state } }) {
  showOnMap([...groups(state), ...state.meta.targets].flatMap(thing => [thing, ...(thing.route ?? [])]));
}
