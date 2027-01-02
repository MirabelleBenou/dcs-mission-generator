/**
 * Another base for a flight, on the map: its symbol, or the point where it comes down, dragged onto an airfield, which draws it in; or
 * « Base… », then a finger on it. While it lasts, each base says how many places it has for this flight.
 * From close, a parked flight that is dragged goes onto the stand where it is dropped, on its airfield or on another one, and one aircraft
 * in hand goes alone (stand_drag.js).
 */
import { standRef } from '../../core/stands.js';
import { loadTables } from '../../core/tables.js';
import { groupById } from '../../core/views.js';
import { baseOperations, baseText, basesFor, closestFit, endsOf, isParked } from '../bases.js';
import { pointRef } from '../held.js';
import { t } from '../i18n.js';
import { message, segmented } from '../kit.js';
import { lateNews, whileLate } from '../late.js';
import { refusalText, warningText } from '../refusals.js';
import { map, showOnMap } from '../rp.js';
import { pickOnMap } from '../panels/equipment/pick.js';
import { standsOfFlight } from '../stand_plan/model.js';
import { listText } from '../words.js';
import { aimedAt, isClose, isOnSymbol, rowAt } from './aim.js';
import { carry } from './carried.js';
import { markLayer } from './marks.js';
import { standDrag } from './stand_drag.js';
import { showFree } from './stand_marks.js';
import { where } from './where.js';

/** From so near, in pixels, a base draws the flight in; a finger hides more than an arrow. */
const MAGNET_PX = { mouse: 34, finger: 48 };
const LEAST_SEEN = 2, SHOWN = 4;
const LABELS = { both: 'op.start', start: 'op.start', end: 'op.landing' };

let layer = null;

/** A disc on each base that is not the enemy's: its places, green when there are enough for the flight, dashed when there are not. */
function show(bases) {
  layer ??= markLayer('bases', 655, 'mg-mark mg-base');
  const discOf = ({ key, x, y, free, why, isNow }) => {
    const look = ['mg-room', why ? 'mg-no' : 'mg-yes', isNow && 'mg-now'].filter(Boolean).join(' ');
    return [key, { at: where({ x, y }).at, size: 32, html: `<span class="${look}">${free ?? '✓'}</span>` }];
  };
  layer.draw(new Map(bases.filter(({ why }) => why !== 'side').map(discOf)));
}
const hide = () => layer?.draw(new Map());

const spotOf = place => map().latLngToContainerPoint(where(place).at);

/** The base under the hand, or null. @param {{ x: number, y: number, finger?: boolean }} spot  in pixels of the map */
function baseAt(bases, spot) {
  const far = bases.map(base => ({ base, px: spotOf(base).distanceTo([spot.x, spot.y]) })).sort((a, b) => a.px - b.px)[0];
  return far?.px <= (spot.finger ? MAGNET_PX.finger : MAGNET_PX.mouse) ? far.base : null;
}

/** Says what was done, and what the operations want to be known; a flight that came home may keep its former return. */
function sayDone(session, { state, before, end, base, was, more = [] }, result) {
  const [warning] = result.warnings ?? [], text = t(`base.done.${end}`, { name: before.name, base: base.name });
  const back = end === 'both' && was && { label: t('base.keepReturn', { base: was.name }),
    run: () => give(session, groupById(session.store.state, before.id), 'end', was) };
  const late = lateNews(session, before, state);
  const said = [text, ...more, late?.text ?? (warning && `⚠ ${warningText(warning)}`)].filter(Boolean);
  const takeAway = message(said.join(' '), { kind: 'done', ...((late || back) && { action: back || late.action }) });
  if (late) whileLate(session, before, takeAway);
}

/** Gives the flight a base. @returns {{ ok: boolean, error?: Object }} */
function give(session, flight, end, base) {
  const label = LABELS[end];
  return session.store.run('apply_batch', { label, operations: baseOperations(flight, end, base) }, label);
}

/** The closest base that the flight can really have instead of one that is refused, or null: each is tried, and left as it was. */
const otherThan = (session, { flight, end, bases, base }) => closestFit(bases, base, one => {
  const gesture = session.gesture(LABELS[end]);
  const { ok } = gesture.update('apply_batch', { label: LABELS[end], operations: baseOperations(flight, end, one) });
  gesture.cancel();
  return ok;
});

/** Why a base is refused, with the closest one that is not, one touch away. */
function sayRefused(session, { flight, end, bases, base, why }) {
  const other = otherThan(session, { flight, end, bases, base });
  const take = () => {
    const { state } = session.store, now = groupById(state, flight.id), result = give(session, now, end, other);
    if (result.ok) sayDone(session, { state, before: now, end, base: other, was: null }, result);
    else message(refusalText(result.error), { kind: 'error' });
  };
  const label = other && t('base.rather', { base: baseText(other, flight.units.length) });
  message(why, { kind: 'error', ...(other && { action: { label, run: take } }) });
}

/** What is said of a flight that was dragged onto stands. */
function standsSaid({ name }, { stands, asked, isTaken }) {
  const names = stands.map(stand => stand.name);
  return [isTaken && t('tool.flight.standTaken', { stand: asked.name }), names.length > 1
    ? t('stand.flightMoved', { name, stands: listText(names) }) : t('stand.moved', { name, n: 1, stand: names[0] })].filter(Boolean);
}

/**
 * Drags the flight, or the point where it comes down, from base to base; from close, onto a stand, or one aircraft in hand from stand to
 * stand. In between, it is back where it was.
 * @param {import('../app.js').App} app @param {import('./hint.js').Hint} hint
 * @param {import('../../core/views.js').GroupView} flight @param {import('../bases.js').End} end
 * @param {number | null} [unitId]  the aircraft that is in hand alone, when it is the one that is dragged
 * @returns {import('./hands.js').Drag}
 */
export function baseDrag(app, hint, flight, end, unitId = null) {
  const { session } = app, { store } = session, { state } = store, count = flight.units.length, [{ airbaseId }] = flight.route;
  const index = flight.units.findIndex(({ id }) => id === unitId), home = store.terrain?.airfields.find(one => one.id === airbaseId);
  if (index >= 0 && count > 1 && isParked(flight) && home && isClose(home)) {
    let others = null;
    return standDrag(app, hint, flight, index, spot => {
      others ??= basesFor(store, flight, 'start');
      const base = baseAt(others, spot);
      return Boolean(base && !base.isNow);
    });
  }
  const onStands = end !== 'end' && isParked(flight), mine = standsOfFlight(store.terrain, flight);
  const subject = { side: flight.side, category: flight.category, type: flight.units[0].type, movingId: flight.id };
  const was = { at: null, base: null, row: null, refusal: '', result: null };
  let bases = null, gesture = null, ghost = null, from = null;

  const letGo = () => {
    gesture?.cancel();
    gesture = null;
    Object.assign(was, { at: null, base: null, row: null, refusal: '', result: null });
  };
  const start = spot => {
    session.selection.set(end === 'end' ? pointRef(session, flight.route.length - 1) : { kind: 'group', id: flight.id });
    bases = basesFor(store, flight, end);
    show(bases);
    if (onStands) showFree({ state, ...subject });
    from = spot;
    if (end !== 'end') ghost = carry([flight], loadTables(), spotOf(flight));
  };
  /** The base and the stands that a point means, from close; nothing from far, or on the mark of an airfield. */
  const standUnder = point => {
    const aimed = onStands && aimedAt(store.terrain, point);
    if (!aimed || isOnSymbol(aimed.field, point)) return {};
    const base = bases.find(({ key }) => key === `base ${aimed.field.id}`);
    return { base, row: base?.why ? null : rowAt({ state, terrain: store.terrain }, { ...subject, count }, point) };
  };
  /** What puts the flight there; nothing when it is there already. */
  const operationsTo = (base, row) => {
    if (!row) return baseOperations(flight, end, base);
    if (row.field.id === airbaseId && row.stands.every((stand, i) => stand.id === mine[i]?.id)) return [];
    return baseOperations(flight, end, base, row.stands.map(stand => standRef(row.field, stand)));
  };
  const over = (base, row) => {
    const at = row ? [base.key, row.asked.id, ...row.stands.map(({ id }) => id)].join(' ') : base.key;
    if (at === was.at) return;
    letGo();
    Object.assign(was, { at, base, row });
    if (base.why) return void (was.refusal = baseText(base, count));
    const operations = operationsTo(base, row);
    if (!operations.length) return;
    gesture = session.gesture(LABELS[end]);
    was.result = gesture.update('apply_batch', { label: LABELS[end], operations });
    if (!was.result.ok) was.refusal = refusalText(was.result.error);
  };
  const finish = () => {
    hide();
    showFree(null);
    ghost?.putDown();
    hint(null);
  };
  return {
    move(point, spot) {
      if (!bases) start(spot);
      ghost?.shift({ right: spot.x - from.x, down: spot.y - from.y });
      const { base = baseAt(bases, spot), row = null } = standUnder(point);
      if (base) over(base, row);
      else letGo();
      const there = () => (row?.isTaken ? t('tool.flight.standTaken', { stand: row.asked.name }) : baseText(base, count));
      hint(spot, base ? was.refusal || there() : t(flight.category === 'helicopter' ? 'base.drag.pad' : 'base.drag'),
        Boolean(was.refusal));
    },
    end() {
      const { base, row, refusal, result } = was, before = bases.find(({ isNow }) => isNow) ?? null, isChanged = Boolean(gesture);
      finish();
      if (!base) return message(t('base.nowhere', { name: flight.name }));
      if (refusal) {
        letGo();
        return sayRefused(session, { flight, end, bases, base, why: refusal });
      }
      const isMoved = base.key !== before?.key, more = row ? standsSaid(flight, row) : [];
      gesture?.commit();
      if (isMoved) return sayDone(session, { state, before: flight, end, base, was: before, more }, result);
      // on its own airfield: the stands are all that changes; put back where it was, only a stand that it cannot take is said
      if (!row) return false;
      const [warning] = result?.warnings ?? [], said = isChanged ? [...more, warning && `⚠ ${warningText(warning)}`] : more.slice(0, -1);
      return said.length && message(said.filter(Boolean).join(' '), { kind: 'done' });
    },
    cancel() {
      letGo();
      finish();
    },
  };
}

/** « Base… »: the bases show how much room they have, and the next touch gives one to the flight. */
export function pickBase(app, flight, wanted = endsOf(flight)[0]) {
  const { session } = app, { store } = session, count = flight.units.length;
  let end = wanted, bases = basesFor(store, flight, end);
  if (!bases.length) return message(t('refusal.NO_TERRAIN_DATA'), { kind: 'error' });
  const text = () => t(`base.pick.${end}${flight.category === 'helicopter' ? '.pad' : ''}`, { name: flight.name });
  const choice = endsOf(flight).length > 1 && segmented({ label: t('base.ends'), name: 'base.end', value: end,
    options: endsOf(flight).map(value => ({ value, label: t(`base.end.${value}`) })),
    onChange: value => {
      end = value;
      bases = basesFor(store, flight, end);
      show(bases);
      picking.say(text());
    } });
  const take = base => {
    const { state } = store, now = groupById(state, flight.id), before = bases.find(({ isNow }) => isNow) ?? null;
    const result = give(session, now, end, base);
    if (!result.ok) return refusalText(result.error);
    if (base.key !== before?.key) sayDone(session, { state, before: now, end, base, was: before }, result);
    return '';
  };
  const refused = (base, why) => {
    const other = otherThan(session, { flight: groupById(store.state, flight.id), end, bases, base });
    return { text: why, ...(other && { action: { label: t('base.rather', { base: baseText(other, count) }), run: () => take(other) } }) };
  };
  const picking = pickOnMap(app, { text: text(), extra: choice || null, onEnd: hide, onTouch: ({ point, isFinger }) => {
    const { x, y } = spotOf(point), base = baseAt(bases, { x, y, finger: isFinger });
    if (!base) return t('base.none');
    const why = base.why ? baseText(base, count) : take(base);
    return why && refused(base, why);
  } });
  // where the flight is, and where it may go: a view of its stand alone shows no other base
  const inView = place => map().getBounds().contains(where(place).at), fits = bases.filter(({ why, isNow }) => !why && !isNow);
  const near = fits.toSorted((a, b) => spotOf(a).distanceTo(spotOf(flight)) - spotOf(b).distanceTo(spotOf(flight))).slice(0, SHOWN);
  queueMicrotask(() => {
    if (fits.filter(inView).length < LEAST_SEEN) showOnMap([flight, ...near]);
    show(bases);
  });
  return undefined;
}
