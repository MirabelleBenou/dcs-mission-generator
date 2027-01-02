/** The tool that chooses, moves and turns; and, while its option `addPoints` is on, draws the route of the chosen group. */
import { loadTables } from '../../../core/tables.js';
import { findGroup } from '../../../core/edit.js';
import { ON_ROAD, isAircraft } from '../../../core/kinds.js';
import { goesRound } from '../../../core/ops/place.js';
import { groupById, groupOfUnit, groups } from '../../../core/views.js';
import { map } from '../../rp.js';
import { changeCount, duplicate, remove } from '../../actions.js';
import { endsOf, isOnBase, isParked } from '../../bases.js';
import { el } from '../../dom.js';
import { groupRef, heldBy, heldName, pointRef, stepBack } from '../../held.js';
import { t } from '../../i18n.js';
import { button, message, numberField } from '../../kit.js';
import { typeName } from '../../names.js';
import { groundText } from '../../refusals.js';
import { landOn, padUnder } from '../../pads.js';
import { isLocked, isSiteLocked, setOf } from '../../sets.js';
import { LEAST_RADIUS_M, MOST_RADIUS_M, circleOf, inHandText, setCircle, startCircle } from '../../ensembles.js';
import { chooseSeveral, duplicateAll, isSeveral, lock, movable, removeAll } from '../../several.js';
import { groupOfRef, targetTitle } from '../../titles.js';
import { isClose } from '../aim.js';
import { pickBase } from '../bases.js';
import { COVERED_PX, canTurn } from '../handles.js';
import { refuseAndOffer, roomAround, sayUnusual } from '../offer.js';
import { tapText } from '../place.js';
import { openKeep } from '../../panels/templates/keep.js';
import { ROOM_M } from '../room.js';
import { pixelsPerMetre } from '../where.js';

const MOST = { vehicle: 99, plane: 4, helicopter: 4 };

/** @type {import('../../tools.js').Tool} */
export const chooseTool = {
  id: 'choose',
  in3d: true,
  icon: 'choose',
  wording: ({ addPoints, several, circle }, { session }) => `${addPoints} ${several} ${circle && several
    ? `${circle.radiusM} ${inHandText(session)}` : ''}`,
  options(app) {
    const { session, store } = app, chosen = session.selection.get();
    if (isSeveral(session)) return severalOptions(app);
    if (!chosen) return groups(store.state).length ? [!app.view3d && severalButton(session), tapText(t('tool.choose.text'))] : null;
    if (chosen.kind === 'target') return targetOptions(app, chosen);
    if (chosen.kind === 'zone') return null;
    return groupOptions(app, chosen, groupOfRef(store.state, chosen));
  },
  tap({ session }, point) {
    const { selection, many, tool } = session, chosen = selection.get(), { addPoints, several } = tool.get().options;
    if (several) return undefined;                    // what was gathered one by one is not lost by a finger that falls beside
    many.set([]);
    if (chosen?.kind === 'group' && addPoints) return extendRoute(session, chosen.id, point);
    return selection.set(stepBack(session));
  },
};

/** « Plusieurs »: from then on each touch adds a group or takes it out, and a drag draws a frame. */
const severalButton = session => {
  const { several = false } = session.tool.get().options;
  return button({ label: t('choose.several'), icon: 'several', name: 'choose-several', pressed: several,
    onClick: () => chooseSeveral(session, !several) });
};

/** « Dans un cercle »: what it holds is in hand, and can be kept as an ensemble. */
const circleButton = session => {
  const circle = circleOf(session);
  return button({ label: t('ensemble.circle'), icon: 'circle', name: 'choose-circle', pressed: Boolean(circle),
    onClick: () => (circle ? setCircle(session, null) : startCircle(session)) });
};

/** « Garder en ensemble… » */
export function keepButton(app, name, primary = false) {
  const takeIt = ({ id, side }) => {
    chooseSeveral(app.session, false);
    app.session.tool.set('template', { template: id, side: side === 'red' ? 'red' : 'blue', spot: null, isTurned: false });
  };
  return button({ label: t('ensemble.keep'), icon: 'template', name, primary, onClick: () => openKeep(app, takeIt) });
}

function circleOptions(app, circle) {
  const { session } = app;
  return [
    el('b', { class: 'mg-tool-name', role: 'status' }, inHandText(session)),
    severalButton(session), circleButton(session),
    numberField({ label: t('ensemble.radius'), name: 'ensemble.radius', value: circle.radiusM, min: LEAST_RADIUS_M, max: MOST_RADIUS_M,
      step: 50, unit: 'm', onChange: radiusM => setCircle(session, { ...circleOf(session), radiusM }) }),
    tapText(t('ensemble.circle.text')), details(app), keepButton(app, 'choose-keep', true),
  ];
}

function severalOptions(app) {
  const { session } = app, { state } = session.store, ids = session.many.get(), n = ids.length, circle = !app.view3d && circleOf(session);
  if (circle) return circleOptions(app, circle);
  if (!n) return [severalButton(session), tapText(t('several.start')), !app.view3d && circleButton(session)];
  const allLocked = ids.every(id => isLocked(groupById(state, id)));
  return [
    el('b', { class: 'mg-tool-name', role: 'status' }, t('several.chosen', { n })),
    severalButton(session),
    tapText(t(movable(session).groups.length ? 'several.drag' : 'several.allStay')),
    !app.view3d && circleButton(session),
    details(app),
    keepButton(app, 'choose-keep'),
    button({ label: t('choose.duplicate'), name: 'choose-duplicate', onClick: () => duplicateAll(session) }),
    button({ label: t(allLocked ? 'lock.off' : 'lock.on'), icon: allLocked ? 'lock' : 'unlock', name: 'choose-lock', pressed: allLocked,
      onClick: () => lock(session, ids, !allLocked) }),
    button({ label: t('choose.delete'), name: 'choose-delete', onClick: () => removeAll(session) }),
  ];
}

function targetOptions(app, { id }) {
  const { state } = app.store, target = state.meta.targets.find(item => item.id === id);
  return [el('b', { class: 'mg-tool-name' }, targetTitle(state, target)),
    tapText(t(target.kind === 'free' ? 'choose.drag' : 'choose.dragTarget')), details(app), deleteButton(app)];
}

function groupOptions(app, chosen, group) {
  const { session } = app, { addPoints } = session.tool.get().options, { point } = chosen, held = heldBy(session);
  const locked = isSiteLocked(session.store.state, group.id), onMap = !app.view3d;                // the view in 3D has no routes
  const hasRoute = group.category !== 'static', more = MOST[group.category] ?? 1, counted = held.level !== 'site' && point === null;
  return [
    el('b', { class: 'mg-tool-name' }, heldText(session.store.state, held)),
    wholeButton(session, held),
    !addPoints && onMap && severalButton(session),
    locked ? tapText(t('choose.locked')) : followingZoom(() => textFor(app, chosen, held, addPoints)),
    locked && button({ label: t('lock.off'), icon: 'lock', name: 'choose-lock', pressed: true,
      onClick: () => lock(session, [group.id], false) }),
    app.in3d?.fromUnit,
    !addPoints && counted && more > 1 && counter(session, group.units.length, more),
    !addPoints && !locked && onMap && baseButton(app, group, point),
    point > 0 && button({ label: t('choose.removePoint'), name: 'choose-point', onClick: () => removePoint(session, chosen) }),
    hasRoute && onMap && button({ label: t(addPoints ? 'choose.points.done' : 'choose.points'), icon: addPoints ? '' : 'plus',
      name: 'choose-points', pressed: Boolean(addPoints), onClick: () => togglePoints(session) }),
    details(app),
    !addPoints && button({ label: t('choose.duplicate'), name: 'choose-duplicate', onClick: () => duplicate(session, group.id) }),
    deleteButton(app),
  ];
}

/** The line of the bar that says what a drag does: some of it depends on the zoom, and is then written again where it is. */
function followingZoom(text) {
  const line = tapText(text()), say = () => (line.isConnected ? (line.textContent = text()) : map().off('zoomend', say));
  map().on('zoomend', say);
  return line;
}

/** Is the map close enough to the airfield of a parked flight for one of its aircraft to go alone? */
const isSeenClose = ({ store }, { route: [{ airbaseId }] }) => {
  const field = store.terrain?.airfields.find(one => one.id === airbaseId);
  return Boolean(field) && isClose(field);
};

/** « PTL-01 · 4 unités », « PTL-01 › BMP-2 n° 3 », « Section SA-8 · 3 groupes ». */
function heldText(state, held) {
  const { level, group, unitId } = held, { units, category } = group, name = heldName(state, held);
  const place = units.findIndex(({ id }) => id === unitId);
  if (level === 'site') return t('choose.held.site', { name, n: setOf(state, group.id).members.length });
  if (level === 'group') return t('choose.held.group', { name, n: units.length });
  return t('choose.held.unit', { name, type: typeName(loadTables(), category, units[place].type), index: place + 1 });
}

/** One step back, always the same button in the same place; pressed when the whole is in hand, and then it gives the main group alone. */
function wholeButton(session, { level, group, inSite }) {
  const { state } = session.store, whole = level === 'site', top = level === 'group' && !inSite;
  if (top && group.units.length < 2) return null;
  return button({ label: t(level === 'unit' || top ? 'choose.wholeGroup' : 'choose.wholeSite'), name: 'choose-together', disabled: top,
    pressed: whole || top, onClick: () => session.selection.set(whole ? groupRef(state, group.id) : stepBack(session)) });
}

function textFor(app, { point }, { level, group }, addPoints) {
  const { state } = app.store, { units, route } = group;
  if (addPoints) return t('choose.addPoints');
  if (point !== null) {
    const onBase = point === route.length - 1 ? 'choose.point.home' : 'choose.point.onBase';
    return t(isOnBase(route[point]) ? onBase : 'choose.point', { n: point });
  }
  const parked = isOnBase(route[0]), onRoute = route.length > 1 && !parked;          // its stand, or its first leg, gives its heading
  // on the map, a parked aircraft of an airfield has stands to go to: alone from close, else with its flight; the view in 3D has none
  if (level === 'unit' && !app.view3d && isAircraft(group.category) && isParked(group) && route[0].airbaseId !== null) {
    return t(units.length > 1 && isSeenClose(app, group) ? 'choose.unit.parked' : 'choose.parked');
  }
  if (level === 'unit') return t(canTurn(group, true) ? 'choose.unit' : onRoute ? 'choose.unit.onRoute' : 'choose.unit.alone');
  if (level === 'group' && parked) {
    const padId = group.route[0]?.padUnitId;
    if (padId && groupOfUnit(state, padId)?.category === 'ship') return t('choose.onDeck');
    return t(app.view3d ? 'choose.parked.in3d' : 'choose.parked');
  }
  const drag = level === 'site' ? t('choose.dragSite') : units.length > 1 && t('choose.dragGroup');
  const turn = onRoute && t(routeHelp(group));
  // a column that does not go round keeps its way: a drag moves where it sets off from, and nothing else
  const startOnly = onRoute && !isAircraft(group.category) && !goesRound(state, findGroup(state, group.id)) && t('choose.startOnly');
  return [drag, turn, startOnly].filter(Boolean).join(' ') || t('choose.drag');
}

/** What is said of the heading of a group on its route; a group of ships turns it with its handle. */
function routeHelp({ category, route }) {
  if (category === 'ship') return 'choose.onRoute.ship';
  return isOnBase(route[1]) ? 'choose.onRoute.tied' : 'choose.onRoute';
}

/** « Base… »: where the flight starts and comes back, or, with its last point in hand, where it comes down. */
function baseButton(app, group, point) {
  const isEnd = point > 0 && point === group.route.length - 1;
  if (!endsOf(group).length || (point > 0 && !isEnd)) return null;
  return button({ label: t(isEnd ? 'choose.base.end' : 'choose.base'), name: 'choose-base',
    onClick: () => pickBase(app, group, isEnd ? 'end' : undefined) });
}

const counter = (session, count, most) => el('span', { class: 'mg-counter', role: 'group', 'aria-label': t('choose.count') },
  button({ label: t('choose.count.less'), icon: 'minus', iconOnly: true, name: 'choose-less', disabled: count < 2,
    onClick: () => changeCount(session, -1) }),
  el('output', {}, String(count)),
  button({ label: t('choose.count.more'), icon: 'plus', iconOnly: true, name: 'choose-more', disabled: count >= most,
    onClick: () => changeCount(session, 1) }));

/** On a narrow screen the settings are in another tab. */
const details = app => el('span', { class: 'mg-narrow-only' },
  button({ label: t('choose.details'), name: 'choose-details', onClick: () => app.show('mission') }));

const deleteButton = ({ session }) => button({ label: t('choose.delete'), name: 'choose-delete',
  onClick: () => remove(session, session.selection.get()) });

function togglePoints(session) {
  const { addPoints } = session.tool.get().options;
  if (!addPoints) session.selection.set(pointRef(session, null));
  session.tool.set('choose', { addPoints: !addPoints });
}

/** Takes away the chosen point of a route. */
export function removePoint(session, { id, point }) {
  session.run('delete_waypoint', { groupId: id, index: point }, 'op.deletePoint');
  session.selection.set(pointRef(session, null));
}

/** The first point of a ground group makes it follow the roads, when there is a way. */
function extendRoute(session, id, pos) {
  const { state, terrain } = session.store, { category, route } = groupById(state, id), label = 'op.addPoint';
  const operationsAt = ({ x, y, isOnRoad }) => {
    const follows = category === 'vehicle' && route.length === 1 && terrain?.roads.path(route[0], { x, y });
    const point = { pos: { x, y }, ...(isOnRoad && { formation: ON_ROAD }) }, add = { op: 'add_waypoint', input: { groupId: id, point } };
    return [follows ? [add, { op: 'set_road_mode', input: { groupId: id, follow: true } }] : [add]];
  };
  const isMarch = category === 'vehicle' && (route.length === 1 || route.at(-1).formation === ON_ROAD);
  const spotsFirst = ({ roads }, point) => [isMarch && roads.nearest(point, ROOM_M)].filter(Boolean)
    .map(({ x, y }) => ({ x, y, isOnRoad: true }));
  const order = { label, category, operationsAt, spotsFirst, apartM: 0 }, input = { label, operations: operationsAt(pos)[0] };
  // looked for before the point is there, when the ground has something wrong and lets it there all the same
  const isAsIs = !session.store.dry('apply_batch', input).ok && session.store.run('apply_batch', { ...input, dryRun: true }, label).ok;
  const room = isAsIs && roomAround(session.store, pos, order);
  const result = session.store.run('apply_batch', input, label);
  if (!result.ok) return refuseAndOffer(session, result.error, pos, order);
  if (!result.unusual) return category === 'helicopter' && offerPad(session, id, pos, result.results[0].index);
  return sayUnusual(session, { said: `${t('tool.placed')} ${groundText(result.unusual)}`, from: pos, room, label, isNew: true });
}

/** A point that falls on a pad of its side may be where the flight comes down: said, never done without asking. */
function offerPad(session, id, pos, index) {
  const { state } = session.store, pad = padUnder(state, groupById(state, id), pos, COVERED_PX / pixelsPerMetre(pos));
  if (!pad) return;
  message(t('pad.offer', { pad: pad.name }), { action: { label: t('pad.land'), run: () => landOn(session, id, index, pad.id) } });
}
