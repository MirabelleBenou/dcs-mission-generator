/**
 * The mission on the map. It is drawn again when the state, the choice, the tool, the view or the Display menu changes; each layer touches
 * only what is not the same as before.
 */
import { loadTables } from '../../core/tables.js';
import { groupById, groupOfUnit, groups, zones } from '../../core/views.js';
import { t } from '../i18n.js';
import { refsTogether } from '../sets.js';
import { groupOfRef, groupTitle, targetTitle } from '../titles.js';
import { display, map, mode, onDisplay, onLanguage, onMode, onUnits, showOnMap, toLatLng } from '../rp.js';
import { createCard } from './card.js';
import { createFoldedList } from './folded.js';
import { createGestures } from './gestures.js';
import { groupLayer, leadsOf } from './groups.js';
import { handleLayer, insertPoint } from './handles.js';
import { listenToHands } from './hands.js';
import { listenToKeyboard } from './keys.js';
import { createHint } from './hint.js';
import { labelLayer } from './labels.js';
import { outlineLayer } from './outlines.js';
import { routeLayer } from './routes.js';
import { threatLayer } from './threats.js';
import { thingsOf } from './things.js';
import { closeEnough, unitLayer } from './units.js';

const touch = matchMedia('(pointer: coarse)');
const narrow = matchMedia('(max-width: 1023.98px)');
const NEAR_ZOOM = 12, UNIT_ZOOM = 15, DEEPEST_ZOOM = 17;
const COVERED_PX = 26;           // closer than that, a symbol hides the other from the finger

/**
 * Draws the open mission of the page, and lets the hands change it. To call once the map is ready.
 * @param {import('../app.js').App} app
 * @param {(point: { x: number, y: number }) => void} tapGround  what a finger on the ground does
 */
export function drawMission(app, tapGround) {
  const layers = [], hint = createHint(), card = createCard(app), foldedList = createFoldedList();
  let planned = false, scene = null;
  const draw = () => {
    planned = false;
    foldedList.close();
    scene = app.store && sceneOf(app);
    document.body.classList.toggle('mg-marks-live', Boolean(scene?.touchable));
    document.body.dataset.mgMode = mode();
    document.body.classList.toggle('mg-placing', Boolean(scene?.editing && !scene.touchable));
    for (const layer of layers) layer.draw(scene ?? NOTHING);
    card.draw(scene ?? NOTHING);
  };
  const redraw = () => {
    if (!planned) queueMicrotask(draw);
    planned = true;
  };
  layers.push(threatLayer(), outlineLayer(), routeLayer(redraw), groupLayer(), unitLayer(), labelLayer(), handleLayer());

  app.onChange(what => {
    if (what === 'mission' && app.store) {
      const { store, session } = app;
      store.subscribe(() => app.store === store && redraw());
      session.onShow(ref => goTo(app, ref));
      if (thingsOf(store.state, loadTables()).length) showMission(app);      // an empty one leaves the view where it was
    }
    if (what === 'selection') followChoice(app);
    if (what !== 'view') redraw();
  });
  for (const listen of [onMode, onDisplay, onLanguage, onUnits]) listen(redraw);
  touch.addEventListener('change', redraw);
  map().on('moveend resize', redraw);
  map().on('click', () => mode() === 'read' && app.session?.selection.set(null));

  listenToKeyboard(app, tapGround);

  const holds = () => mode() === 'edit' && app.session?.tool.get().name === 'choose';
  const leadOf = grip => scene?.leads.find(({ thing }) => thing.key === grip);
  /** All that this symbol stands for when a choice is to be made: the objective comes first, without asking. */
  const folded = grip => {
    const lead = leadOf(grip);
    return lead?.under.length && !lead.thing.objective ? [lead.thing, ...lead.under] : [];
  };
  listenToHands({
    hold(grip, from) {
      if (!holds()) return null;
      const things = folded(grip), gestures = createGestures(app, hint);
      return things.length ? gestures.stay(t('map.folded.hold', { n: things.length })) : gestures.hold(grip, from);
    },
    nudge: grip => (holds() ? createGestures(app, hint).nudge(grip) : null),
    tap(grip) {
      const lead = leadOf(grip), again = Boolean(lead) && lead.thing === scene.selected;
      const things = again ? coveredBy(lead, scene.leads) : folded(grip);
      if (!things.length) return void tap(app, grip);
      const { tables, nameOf } = scene;
      foldedList.open(things, { tables, nameOf, onCloser: () => goCloser(things),
        onChoose: ({ kind, id }) => app.session.selection.set({ kind, id }) });
    },
  });
}

/** What is chosen stands over the rest: a second tap gives it with all that its symbol hides, or nothing when it hides nothing. */
function coveredBy(lead, leads) {
  const hidden = leads.filter(other => other !== lead && Math.hypot(other.x - lead.x, other.y - lead.y) < COVERED_PX);
  return hidden.length ? [lead.thing, ...hidden.flatMap(({ thing, under }) => [thing, ...under])] : [];
}

const NOTHING = { state: { meta: { targets: [] } }, things: [], leads: [], company: new Set(), close: new Set(),
  display: { routes: 'none', threats: false }, tool: { name: 'choose', options: {} }, selection: null, selected: null, objective: null,
  editing: false, reading: false, terrain: null };

/** All that the layers need to know, once for all of them. */
function sceneOf({ store, session }) {
  const { state, terrain } = store, tables = loadTables(), selection = session.selection.get();
  const things = thingsOf(state, tables), key = keyOf(state, selection), tool = session.tool.get(), editing = mode() === 'edit';
  const selected = things.find(thing => thing.key === key) ?? null, choosing = tool.name === 'choose' && !tool.options.addPoints;
  const company = new Set(selection ? refsTogether(session, selection).map(ref => `${ref.kind} ${ref.id}`) : []);
  return { state, terrain, tables, company, things, tool, selection, selected, editing, reading: mode() === 'read', display: display(),
    touch: touch.matches, gesturing: store.gesturing, objective: things.find(thing => thing.objective) ?? null, close: closeEnough(things),
    leads: leadsOf(things, selected), touchable: mode() === 'read' || (editing && choosing),
    nameOf: (thing, count = 0) => nameOf(thing, state, count) };
}

function keyOf(state, selection) {
  const group = selection && groupOfRef(state, selection);
  return group ? `group ${group.id}` : selection && `${selection.kind} ${selection.id}`;
}

function nameOf({ kind, view }, state, count) {
  const name = kind === 'target' ? targetTitle(state, view) : groupTitle(view);
  return count ? `${name} ${t('map.folded', { n: count })}` : name;
}

/** The panel shows what is chosen in edit mode, where there is room for both. */
function followChoice(app) {
  if (app.session.selection.get() && mode() === 'edit' && !narrow.matches && app.panel !== 'mission') app.show('mission');
}

/** A tap on a mark chooses it; a second one lets it go. In edit mode, a unit is chosen alone. */
function tap({ session }, grip) {
  const [kind, number] = grip.split(' '), id = Number(number), { selection, store } = session, now = selection.get();
  const toggle = ref => selection.set(now?.kind === ref.kind && now.id === ref.id && mode() === 'edit' ? ref.instead ?? null : ref);
  if (kind === 'point') selection.set({ kind: 'group', id: groupOfRef(store.state, now).id, point: now.point === id ? null : id });
  if (kind === 'insert') insertPoint(session, id);
  if (kind === 'group' || kind === 'target') toggle({ kind, id });
  if (kind !== 'unit') return;
  const group = { kind: 'group', id: groupOfUnit(store.state, id).id };
  if (mode() === 'edit') toggle({ kind, id, instead: group });
  else selection.set(group);
}

/** Goes close enough for the things that are folded together to come apart. */
function goCloser(things) {
  const views = things.map(({ view }) => view), before = map().getZoom();
  showOnMap(views, DEEPEST_ZOOM);
  if (map().getZoom() <= before) map().setView(toLatLng(views[0]), before + 1, { animate: false });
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
