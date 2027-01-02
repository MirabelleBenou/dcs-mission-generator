/** What a finger on a mark does: it chooses. The whole comes first, a step closer comes with the next touch (held.js says which). */
import { hasDeck } from '../../core/hulls.js';
import { loadTables } from '../../core/tables.js';
import { isAircraft } from '../../core/kinds.js';
import { groupOfUnit } from '../../core/views.js';
import { groupRef, pointRef, touched, wholeRef } from '../held.js';
import { t } from '../i18n.js';
import { message } from '../kit.js';
import { map, mode, showOnMap, toLatLng } from '../rp.js';
import { setOf } from '../sets.js';
import { toggle } from '../several.js';
import { aimedAt } from './aim.js';
import { COVERED_PX, insertPoint } from './handles.js';

const DEEPEST_ZOOM = 17;

const leadOf = (scene, grip) => scene?.leads.find(({ thing }) => thing.key === grip);

/** All that a symbol stands for when a choice is to be made: the objective comes first, without asking. */
export function foldedUnder(scene, grip, isRead = false) {
  const lead = leadOf(scene, grip);
  // in a proposal nothing is chosen to be changed: all of the pile is offered, the objective with the rest
  return lead?.under.length && (isRead || !lead.thing.objective) ? [lead.thing, ...lead.under] : [];
}

/** What the symbol in hand hides from the finger, with itself; nothing when it hides nothing. */
function coveredBy(lead, leads) {
  const hidden = leads.filter(other => other !== lead && Math.hypot(other.x - lead.x, other.y - lead.y) < COVERED_PX);
  return hidden.length ? [lead.thing, ...hidden.flatMap(({ thing, under }) => [thing, ...under])] : [];
}

/** Goes close enough for the things that are folded together to come apart. */
function goCloser(things) {
  const views = things.map(({ view }) => view), before = map().getZoom();
  showOnMap(views, DEEPEST_ZOOM);
  if (map().getZoom() <= before) map().setView(toLatLng(views[0]), before + 1, { animate: false });
}

/**
 * @param {import('../app.js').App} app
 * @param {() => Object | null} sceneNow  what is drawn: see map.js
 * @param {{ open: Function }} foldedList
 * @param {(point: { x: number, y: number }, place?: string) => void} tapGround  what a finger on the ground does
 * @returns {(grip: string, shift: boolean, point?: { x: number, y: number } | null) => void}  `point`: where the finger is, none for a key
 */
export function createTouch(app, sceneNow, foldedList, tapGround) {
  // what the last touch chose: only then does the next one go closer. What was just put, or chosen in the panel, is touched whole first
  let last = null;
  const choose = ref => {
    const { selection, tool } = app.session;
    if (tool.get().name !== 'choose') tool.set('choose');
    selection.set(ref);
    last = mode() === 'edit' ? selection.get() : null;
  };

  const offer = things => {
    const { tables, nameOf } = sceneNow();
    foldedList.open(things, { tables, nameOf, onChoose: ({ kind, id }) => choose({ kind, id }), onCloser: () => goCloser(things) });
  };

  /** Chooses, or, when it changes nothing, gives what lies under the symbol in hand. */
  const chooseOrOffer = (grip, ref) => {
    const { selection } = app.session, now = selection.get(), scene = sceneNow(), lead = leadOf(scene, grip);
    const things = now !== null && now === last && lead ? coveredBy(lead, scene.leads) : [];
    choose(ref);
    if (things.length && selection.get() === now) offer(things);
  };

  /** The ref of a group, or of one of its units, that a finger has just touched. */
  const refOf = (groupId, unitId) => {
    const { session } = app, { state } = session.store, now = session.selection.get();
    if (mode() !== 'edit') return wholeRef(state, groupId);
    const inSite = new Set(setOf(state, groupId).members.map(({ id }) => `group ${id}`));
    const apart = unitId !== null || sceneNow().leads.filter(({ thing }) => inSite.has(thing.key)).length > 1;
    return touched(session, { groupId, unitId, again: now !== null && now === last, apart });
  };

  /** Adds what is under the finger to the groups in hand, or takes it out: all that a symbol stands for, or the group of a unit. */
  const addOrTakeOut = grip => {
    const { session } = app, [kind, number] = grip.split(' '), id = Number(number), lead = leadOf(sceneNow(), grip);
    const things = lead ? [lead.thing, ...lead.under].filter(thing => thing.kind === 'group') : [];
    if (things.length) return toggle(session, things.map(thing => thing.id));
    if (kind === 'unit') return toggle(session, [groupOfUnit(session.store.state, id).id]);
    if (kind === 'target') return void message(t('several.noTarget'));
    return ['group', 'whole', 'site'].includes(kind) && toggle(session, [id]);
  };

  /** The airfield where a flight under this symbol is parked, or undefined. */
  const airfieldUnder = grip => {
    const [kind, number] = grip.split(' '), { state, terrain } = app.session.store, lead = leadOf(sceneNow(), grip);
    const views = kind === 'unit' ? [groupOfUnit(state, Number(number))] : lead ? [lead.thing, ...lead.under].map(({ view }) => view) : [];
    const base = views.map(({ category, route }) => isAircraft(category) && route[0]?.airbaseId).find(Boolean);
    return terrain?.airfields.find(({ id }) => id === base);
  };

  /** The ship under this symbol, one with a deck first, or undefined. */
  const shipAt = grip => {
    const [kind, number] = grip.split(' '), { state } = app.session.store, lead = leadOf(sceneNow(), grip);
    if (kind === 'unit') {
      const group = groupOfUnit(state, Number(number));
      return group?.category === 'ship' ? group.units.find(({ id }) => id === Number(number)) : undefined;
    }
    const units = (lead ? [lead.thing, ...lead.under] : []).filter(thing => thing.kind === 'group' && thing.view.category === 'ship')
      .flatMap(thing => thing.view.units);
    return units.find(({ type }) => hasDeck(loadTables(), type)) ?? units[0];
  };

  return (grip, shift, point = null) => {
    const [kind, number] = grip.split(' '), id = Number(number), { session } = app, { state } = session.store, tool = session.tool.get();
    if (kind === 'offer') return void session.offer.get()?.take();
    if (kind.startsWith('ghost') || kind.startsWith('circle')) return;                   // they are there to be dragged
    if (kind.startsWith('several')) return void app.show('mission');
    if (mode() === 'edit' && tool.name === 'choose' && (tool.options.several || shift)) return void addOrTakeOut(grip);
    // with the flight tool in hand, a flight on its parking hides the base from the finger: it is the base that is meant
    const airfield = mode() === 'edit' && tool.name === 'flight' && airfieldUnder(grip);
    if (airfield) {
      // from close the finger means the stand that it is on; else it means the airfield, as on its mark
      if (point && aimedAt(session.store.terrain, point)) return void tapGround(point);
      return void tapGround(airfield, airfield.name);
    }
    // and a ship takes a flight as an airfield does: the tool says so when it does not take the aircraft
    const ship = mode() === 'edit' && tool.name === 'flight' && shipAt(grip);
    if (ship) return void tapGround(ship);
    const things = foldedUnder(sceneNow(), grip, app.isDraft);
    if (things.length) offer(things);
    else if (kind === 'insert') insertPoint(session, id);
    else if (kind === 'point') session.selection.set(pointRef(session, session.selection.get().point === id ? null : id));
    else if (kind === 'zone') choose({ kind, id });
    else if (kind === 'target') chooseOrOffer(grip, { kind, id });
    else if (kind === 'group') chooseOrOffer(grip, refOf(id, null));
    else if (kind === 'unit') choose(refOf(groupOfUnit(state, id).id, id));
    else choose(kind === 'site' ? wholeRef(state, id) : groupRef(state, id));
    return undefined;
  };
}
