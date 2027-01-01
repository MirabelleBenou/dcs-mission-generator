/**
 * The mission on the map. It is drawn again when the state, the choice, the tool, the view or the Display menu changes; each layer touches
 * only what is not the same as before.
 */
import { isLife, isLifeFlight } from '../../core/life.js';
import { loadTables } from '../../core/tables.js';
import { groupById, groupOfUnit, groups, zones } from '../../core/views.js';
import { heldBy, heldName, wholeRef } from '../held.js';
import { t } from '../i18n.js';
import { message } from '../kit.js';
import { isSiteLocked, setOf } from '../sets.js';
import { add, groupsInHand, middleOf, movable } from '../several.js';
import { groupOfRef, groupTitle, targetTitle } from '../titles.js';
import { display, isInSight, map, mode, onDisplay, onLanguage, onMode, onUnits, showOnMap, toDcs, toLatLng } from '../rp.js';
import { followSecondTaps } from './again.js';
import { createCard } from './card.js';
import { circleLayer, holdCircle, nudgeCircle } from './circle.js';
import { contourLayer, contoursOf, contoursOfMany } from './contour.js';
import { deckLayer } from './decks.js';
import { changesOnMap, draftLayer, goneTitle } from './draft.js';
import { placesDrawn } from './drawings.js';
import { createFoldedList } from './folded.js';
import { createFrame } from './frame.js';
import { createGestures } from './gestures.js';
import { ghostLayer } from './ghost.js';
import { groupLayer, leadsOf } from './groups.js';
import { COVERED_PX, handleLayer } from './handles.js';
import { listenToHands } from './hands.js';
import { listenToKeyboard } from './keys.js';
import { createHint } from './hint.js';
import { lettersIn } from '../letters.js';
import { isLifeShown, onLifeShown } from '../life.js';
import { labelLayer } from './labels.js';
import { isLifeGrip, lifeLayer, openLifeSign } from './life.js';
import { liftAboveBar } from './lift.js';
import { offerLayer } from './offer.js';
import { orbitsOf } from './orbits.js';
import { outlineLayer } from './outlines.js';
import { routeLayer } from './routes.js';
import { createSeveralGestures } from './several.js';
import { threatLayer } from './threats.js';
import { zoneLayer } from './zone.js';
import { thingsOf } from './things.js';
import { createTouch, foldedUnder } from './touch.js';
import { holdEnsemble, nudgeEnsemble } from './tools/ensemble.js';
import { closeEnough, unitLayer } from './units.js';
import { deckSpots } from '../../core/deck-order.js';
import { movedOnScreen, where } from './where.js';

const touch = matchMedia('(pointer: coarse)');
const narrow = matchMedia('(max-width: 1023.98px)');
const NEAR_ZOOM = 12, UNIT_ZOOM = 15;
const MOST_LINED = 40;            // groups in hand that have a line around them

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
    if (app.view3d && app.store?.gesturing) return;                // the map lies under the view: the end of the gesture is enough
    foldedList.close();
    map().boxZoom[mode() === 'edit' ? 'disable' : 'enable']();                    // there, Shift takes several groups
    scene = shownIn(app).store && sceneOf(shownIn(app));
    document.body.classList.toggle('mg-marks-live', Boolean(scene?.touchable));
    document.body.classList.toggle('mg-in-a-row', Boolean(scene?.tool.options.inARow));
    document.body.dataset.mgMode = mode();
    document.body.classList.toggle('mg-placing', Boolean(scene?.editing && (scene.tool.name !== 'choose' || scene.tool.options.addPoints)));
    document.body.classList.toggle('mg-choosing-several', Boolean(scene?.editing && scene.tool.options.several));
    for (const layer of layers) layer.draw(scene ?? NOTHING);
    card.draw(cardScene() ?? NOTHING);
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
  layers.push(threatLayer(), outlineLayer(), routeLayer(redraw), contourLayer(), deckLayer(app), lifeLayer(), groupLayer(), unitLayer(),
    labelLayer(), handleLayer(), zoneLayer(), circleLayer(), ghostLayer(app), offerLayer(), draftLayer());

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
    if (what === 'draft') app.draft?.session.selection.subscribe(redraw);
    if (what !== 'view') redraw();
  });
  for (const listen of [onMode, onDisplay, onLanguage, onUnits, onLifeShown]) listen(redraw);
  touch.addEventListener('change', redraw);
  map().on('moveend resize', redraw);
  map().on('click', () => mode() === 'read' && shownIn(app).session?.selection.set(null));

  const touchMission = createTouch(app, () => scene, foldedList, tapGround);
  // in a proposal a touch only says what a thing is: it is chosen there, and nothing of the mission is
  const touchDraft = createTouch({ isDraft: true, get session() { return app.draft.session; }, show() {} }, () => scene, foldedList,
    () => {});
  // what a proposal takes away is in no state that the session knows: which one is being read is kept here
  let gone = null;
  const readGone = (id) => {
    app.draft.session.selection.set(null);
    gone = { base: app.draft.base, id };
    redraw();
  };
  const closeGone = () => {
    gone = null;
    redraw();
  };
  const goneThing = (view) => ({ kind: 'group', id: view.id, key: `group ${view.id}`, view, isGone: true, close: closeGone });
  function cardScene() {
    if (gone && (app.draft?.base !== gone.base || app.draft.session.selection.get())) gone = null;
    const view = gone && scene?.proposed?.left.find(({ id }) => id === gone.id);
    return view ? { ...scene, selected: goneThing(view) } : scene;
  }
  /** A cross says what goes away; with other things under the finger, they are all offered. */
  function touchCross(id) {
    const { left, moved } = scene.proposed, view = left.find((one) => one.id === id);
    // the cross of what moved stands where it was: the group itself says where it goes
    if (!view) return void (moved.some(({ to }) => to.id === id) && app.draft.session.selection.set(wholeRef(scene.state, id)));
    const spot = (one) => map().latLngToContainerPoint(where(one).at), near = (one) => spot(one).distanceTo(spot(view)) < COVERED_PX;
    const live = scene.leads.filter(({ thing }) => near(thing.view)).flatMap(({ thing, under }) => [thing, ...under]);
    const things = [goneThing(view), ...left.filter((one) => one !== view && near(one)).map(goneThing), ...live];
    if (things.length === 1) return void readGone(id);
    foldedList.open(things, { tables: scene.tables, onCloser: () => showOnMap(things.map((one) => one.view), 17),
      nameOf: (thing) => (thing.isGone ? goneTitle(thing.view) : scene.nameOf(thing)),
      onChoose: ({ isGone, kind, id: chosen }) => (isGone ? readGone(chosen)
        : app.draft.session.selection.set(kind === 'group' ? wholeRef(scene.state, chosen) : { kind, id: chosen })) });
  }
  const touchThing = (grip, shift) => {
    if (isLifeGrip(grip)) return openLifeSign(scene.state, grip);
    if (!app.draft) return touchMission(grip, shift);
    if (grip.startsWith('gone ')) return touchCross(Number(grip.slice(5)));
    closeGone();
    return touchDraft(grip, shift);
  };
  const drawFrame = createFrame(corners => groupsInFrame(scene, corners));
  const choosing = () => mode() === 'edit' && app.session?.tool.get().name === 'choose';
  const isTaken = grip => scene?.many.has(grip.startsWith('unit ') ? scene.groupOfUnit(grip) : grip);
  const isGhost = grip => grip.startsWith('ghost'), isCircle = grip => grip.startsWith('circle');
  listenToHands({
    hold(grip, from) {
      if (isGhost(grip)) return holdEnsemble(app, grip, from, hint);
      if (isCircle(grip)) return holdCircle(app.session, grip, from, hint);
      if (!choosing() || grip === 'offer' || isLifeGrip(grip)) return null;
      const things = foldedUnder(scene, grip), gestures = createGestures(app, hint);
      const several = createSeveralGestures(app.session, gestures.stay, hint);
      if (grip.startsWith('several') || isTaken(grip)) return several.hold(grip, from);
      if (app.session.tool.get().options.several) return null;                  // a frame starts there as well as beside
      return things.length ? gestures.stay(t('map.folded.hold', { n: things.length })) : gestures.hold(grip, from);
    },
    frame(from, shift) {
      if (!choosing() || !(shift || app.session.tool.get().options.several)) return null;
      const { session } = app;
      return drawFrame(from, ids => (ids.length ? add(session, ids) : message(t('several.none'))));
    },
    nudge(grip) {
      if (isGhost(grip)) return nudgeEnsemble(app, grip, movedOnScreen);
      if (isCircle(grip)) return nudgeCircle(app.session, grip, movedOnScreen);
      if (!choosing() || grip === 'offer') return null;
      const gestures = createGestures(app, hint);
      return (grip.startsWith('several') ? createSeveralGestures(app.session, gestures.stay, hint) : gestures).nudge(grip);
    },
    tap: touchThing,
  });
  listenToKeyboard(app, () => {
    const { left, top, width, height } = map().getContainer().getBoundingClientRect();
    const grip = document.elementFromPoint(left + width / 2, top + height / 2)?.closest('[data-grip]')?.dataset.grip;
    if (grip) touchThing(grip, false);
    else tapGround(toDcs(map().getCenter()));
  });
}

/** The groups whose place is in a frame, whether their symbol is seen or folded under another. */
function groupsInFrame({ things }, { left, top, right, bottom }) {
  return things.filter(({ kind, view }) => {
    const { x, y } = map().latLngToContainerPoint(where(view).at);
    return kind === 'group' && x >= left && x <= right && y >= top && y <= bottom;
  }).map(({ id }) => id);
}

const NOTHING = { state: { meta: { targets: [] } }, things: [], passing: [], leads: [], contours: [], many: new Set(), held: null,
  company: new Set(), close: new Set(), display: { routes: 'none', threats: false }, tool: { name: 'choose', options: {} },
  selection: null, selected: null, objective: null, editing: false, reading: false, terrain: null };

/** The mission, or what the assistant proposes in its place for as long as it waits. */
const shownIn = app => (app.draft ? { ...app, ...app.draft, work: app.work ?? NO_WORK } : app);
/** A proposal may be there before any mission is open. */
const NO_WORK = { side: null };

/** All that the layers need to know, once for all of them. Nothing of a proposal is there to be taken: a touch only says what it is. */
function sceneOf(app) {
  const { store, session } = app, { state, terrain } = store, tables = loadTables(), selection = session.selection.get();
  const key = keyOf(state, selection), tool = session.tool.get(), inHand = new Set(session.many.get());
  // what gives life to a base has its own layer, and is a thing like another once it is in hand
  const things = thingsOf(state, tables).filter(thing => thing.key === key || inHand.has(thing.id) || !isLife(thing.view));
  const isPassing = ({ kind, view }) => kind === 'group' && isLifeFlight(view) && !inHand.has(view.id) && `group ${view.id}` !== key;
  const passing = isLifeShown() && state.docs ? thingsOf(state, tables).filter(isPassing) : [];
  const isDraft = Boolean(app.draft), editing = mode() === 'edit' && !isDraft, reading = mode() === 'read' && !isDraft;
  const selected = things.find(thing => thing.key === key) ?? null;
  const many = new Set(session.many.get().map(id => `group ${id}`)), taken = things.filter(thing => many.has(thing.key));
  const held = heldBy(session), company = new Set((held ? setOf(state, held.group.id).members : []).map(({ id }) => `group ${id}`));
  const spots = deckSpots(groups(state), tables);
  return { state, terrain, tables, spots, letters: lettersIn(app), company, things, passing, tool, selection, selected, held, editing,
    reading, proposed: isDraft ? changesOnMap({ base: app.draft.base, state }) : null,
    offer: session.offer.get(), display: display(), touch: touch.matches, gesturing: store.gesturing,
    objective: things.find(thing => thing.objective) ?? null,
    close: closeEnough(things, spots), leads: leadsOf(things, selected), 
    contours: many.size ? contoursOfMany(taken.slice(0, MOST_LINED)) : contoursOf(state, held), many,
    middle: many.size ? middleOfHand(session) : null, lockedInHand: Boolean(held) && isSiteLocked(state, held.group.id),
    groupOfUnit: grip => `group ${groupOfUnit(state, Number(grip.split(' ')[1]))?.id}`,
    becomes: app.draft?.becomes, touchable: reading || isDraft || (editing && takesThings(tool)),
    nameOf: (thing, count = 0) => (held && thing === selected ? heldName(state, held) : nameOf(thing, state, count)) };
}

/** Where the disc of several groups goes: in the middle of those that can move, which is what they turn around. */
function middleOfHand(session) {
  const { groups: free } = movable(session);
  return middleOf(free.length ? free : groupsInHand(session));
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
  const { selection, many } = app.session, chosen = selection.get(), isGroup = chosen && chosen.kind !== 'zone';
  if ((isGroup || many.get().length) && mode() === 'edit' && !narrow.matches && app.panel !== 'mission') app.show('mission');
}

/** Shows a thing of the mission, or with `way` all of its route; what is seen already does not move the map. */
function goTo(app, { kind, id, point = null, way = false }) {
  const { state } = app.store;
  if (!app.onMap && narrow.matches) app.show('map');
  // once the card, which says what it is, has taken its place
  if (way) return queueMicrotask(() => showOnMap(extentOf(state, [groupById(state, id)])));
  const thing = { group: () => groupById(state, id), unit: () => groupOfUnit(state, id).units.find(unit => unit.id === id),
    zone: () => zones(state).find(zone => zone.id === id), target: () => state.meta.targets.find(target => target.id === id) }[kind]();
  if (!thing) return undefined;
  const place = toLatLng(point === null ? thing : thing.route[point]);
  const near = Math.max(map().getZoom(), kind === 'unit' ? UNIT_ZOOM : NEAR_ZOOM);
  if (near > map().getZoom() || !map().getBounds().pad(-0.15).contains(place)) map().setView(place, near, { animate: false });
  return undefined;
}

/** All the places where these groups and targets are drawn: with their routes, and the ovals where the flights wait. */
const extentOf = (state, things) => things
  .flatMap(thing => (thing.route ? [thing, ...thing.route, ...orbitsOf(state, thing).flat()] : [thing]));

/** Shows all these places on the map. @param {import('../app.js').App} app @param {{ x: number, y: number }[]} places */
export function showPlaces(app, places) {
  if (!app.onMap && narrow.matches) app.show('map');
  queueMicrotask(() => showOnMap(places));               // once the map has its size
}

/** What a proposal changes, when it is not in sight: where things are, where they were, and where they go. */
export function showChanges({ store: { state }, base }) {
  const { keys, left, moved } = changesOnMap({ base, state }), ofKind = (kind, all) => all.filter(({ id }) => keys.has(`${kind} ${id}`));
  const places = [...extentOf(state, [...ofKind('group', groups(state)), ...ofKind('target', state.meta.targets)]), ...left,
    ...moved.map(({ from }) => from)];
  if (places.length) queueMicrotask(() => isInSight(places) || showOnMap(places));
}

/** The whole mission: its groups, its buildings, its targets, its routes and its drawings; the whole theatre when nothing is placed. */
export function showMission(app) {
  const { state } = shownIn(app).store;
  showOnMap([...extentOf(state, [...groups(state), ...state.meta.targets]), ...placesDrawn(shownIn(app))]);
}

/**
 * What the last draw placed, all of it, with the flights of its order that somebody touched, which it keeps, and those of the players: the
 * rest of a mission that was opened may be far away.
 */
export function showDraw({ store: { state } }) {
  const { objective, targets, generator } = state.meta, drawn = new Set(Object.values(generator.slots).flat());
  const isOfIt = ({ id, players, meta }) => drawn.has(id) || players > 0 || id === objective?.group
    || (meta?.source === 'generated' && meta.role === 'flight');
  showOnMap(extentOf(state, [...groups(state).filter(isOfIt), ...targets.filter(({ id }) => id === objective?.target)]));
}
