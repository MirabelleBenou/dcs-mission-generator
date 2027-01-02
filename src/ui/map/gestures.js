/**
 * What a drag does, on the map and in the view in 3D: one operation of the core, run again at each step from where the gesture began, and
 * one step of undo.
 */
import { distance, headingTo, normalDeg } from '../../core/geo.js';
import { isAircraft } from '../../core/kinds.js';
import { groupOfUnit } from '../../core/views.js';
import { comesHome, isOnBase } from '../bases.js';
import { groupRef, heldBy, pointRef, takenBy, wholeRef } from '../held.js';
import { hasText, t } from '../i18n.js';
import { message } from '../kit.js';
import { lateNews, whileLate } from '../late.js';
import { groundText, refusalText } from '../refusals.js';
import { isSiteLocked, refsOf } from '../sets.js';
import { groupOfRef } from '../titles.js';
import { wayText } from '../units.js';
import { spoken } from '../words.js';
import { baseDrag } from './bases.js';
import { turnInput } from './handles.js';
import { refuseAndOffer, roomAround, sayUnusual } from './offer.js';
import { sceneryNear } from './scenery.js';
import { movedOnScreen } from './where.js';
import { zoneMove } from './zone.js';

const STEP_DEG = 5;
const BESIDE_ITS_OWN_M = 8;      // a unit goes back beside those of its group
const DEG_PER_PIXEL = 0.5;       // for the arrows of the keyboard: one press, ten pixels, one step

/**
 * @param {import('../app.js').App} app
 * @param {import('./hint.js').Hint} hint  says next to the hand how far it goes, or why nothing moves
 * @param {typeof baseDrag} [dragToBase]  what the drag of a flight does when it goes from base to base
 * @returns {{ hold: (grip: string, from: Object) => Object, nudge: (grip: string) => Object, stay: (why: string) => Object }}
 *   see hands.js; null for what does not move; `stay` only says why
 */
export function createGestures(app, hint, dragToBase = baseDrag) {
  const { session } = app, { state } = session.store;
  const locked = grip => isGripLocked(session, grip) && t('choose.locked');

  /** What a grip moves: its operation, its input for a new place, and where it is now. */
  const moves = grip => {
    const [kind, number] = grip.split(' '), id = Number(number), chosen = session.selection.get();
    if (kind === 'heading') return turning(state, chosen);
    if (kind === 'point') return pointMove(session, id);
    if (kind === 'target') return targetMove(app, id);
    if (kind === 'zone') return zoneMove(state, id);
    if (kind === 'site') return objectMove(state, wholeRef(state, id));
    if (kind === 'whole') return objectMove(state, groupRef(state, id));
    if (kind === 'group') return objectMove(state, takenBy(session, id));
    if (kind !== 'unit') return null;
    // a unit goes alone once it is the one in hand; before that, it takes its group along
    const inHand = chosen?.kind === 'unit' && chosen.id === id;
    return objectMove(state, inHand ? { kind, id } : takenBy(session, groupOfUnit(state, id).id));
  };

  /** A flight on its base, or the end of its route on one, goes from base to base: the drag that does so, or null. */
  const toBase = grip => {
    const [kind, number] = grip.split(' '), id = Number(number), isPoint = kind === 'point';
    if (!isPoint && !['group', 'whole', 'site', 'unit'].includes(kind)) return null;
    const flight = isPoint ? heldBy(session).group : kind === 'unit' ? groupOfUnit(state, id) : groupOfRef(state, { kind: 'group', id });
    if (!flight || !isAircraft(flight.category) || refsOf(state, wholeRef(state, flight.id)).length > 1) return null;
    if (isPoint) return id === flight.route.length - 1 && isOnBase(flight.route[id]) ? dragToBase(app, hint, flight, 'end') : null;
    const chosen = session.selection.get(), alone = kind === 'unit' && chosen?.kind === 'unit' && chosen.id === id ? id : null;
    return isOnBase(flight.route[0]) ? dragToBase(app, hint, flight, comesHome(flight) ? 'both' : 'start', alone) : null;
  };

  /** Where a group, or a unit, could go instead of the place that was wanted: what is looked for around it. */
  const orderOf = ({ op, ref, label, inputAt }, wanted) => {
    if (op !== 'move_objects' || !['group', 'unit'].includes(ref.kind)) return null;
    const { state: now } = session.store;
    const moved = new Set(inputAt(wanted).refs.flatMap(one => (one.kind === 'unit' ? [one.id]
      : groupOfRef(now, one).units.map(({ id }) => id))));
    return { label, category: groupOfRef(now, ref).category, moved, apartM: ref.kind === 'unit' ? BESIDE_ITS_OWN_M : undefined,
      operationsAt: ({ x, y }) => [[{ op, input: inputAt({ x, y }) }]] };
  };

  /**
   * Nothing goes there: why, and the closest free place that takes what is moved, when it is closer than where it stayed, or when the
   * ground where it stayed has something wrong, which is said too.
   */
  const refuse = (what, { error, wanted, after }, { unusual = null } = {}) => {
    const why = [after, unusual && groundText(unusual)].filter(Boolean).join(' ');
    const order = orderOf(what, wanted);
    if (!order) return void message(why, { kind: 'error' });
    const now = thingOf(session.store.state, what.ref);
    return refuseAndOffer(session, error, wanted, { ...order, why, withinM: unusual ? undefined : distance(now, wanted) });
  };

  /** It stays where it was let go, and the ground there is not the usual one: said, with the closest free place. */
  const warn = (what, { result: { unusual }, wanted }, more) => {
    const { op, label, inputAt } = what;
    const order = op === 'move_waypoint' ? { label, category: heldBy(session).group.category, apartM: 0,
      operationsAt: ({ x, y }) => [[{ op, input: inputAt({ x, y }) }]] } : wanted && orderOf(what, wanted);
    const said = [t('tool.placed'), groundText(unusual), ...more].join(' ');
    sayUnusual(session, { said, from: wanted, room: order && roomAround(session.store, wanted, order), label });
  };

  const run = what => {
    const { op, label, ref, at, turns } = what;
    let gesture = null, refused = null, followed = [], last = null;
    return {
      to(input, spot) {
        if (!gesture && ref) session.selection.set(ref);
        gesture ??= session.gesture(label);
        const result = input && gesture.update(op, input);
        refused = !input ? stopped(t('map.no.scenery')) : result.ok ? null
          : { ...reasonOf(result.error), error: result.error, wanted: input.to };
        if (result?.ok) [followed, last] = [result.followed ?? [], { result, wanted: input.to }];
        if (refused) hint(spot, refused.near, true);
        else hint(spot, turns ? null : wayText(at, input.to ?? input.pos));
      },
      end() {
        gesture?.commit();
        hint(null);
        const flight = gesture && op === 'move_waypoint' && heldBy(session).group, late = flight && lateNews(session, flight, state);
        if (refused?.wanted) refuse(what, refused, last?.result);
        else if (refused) message(refused.after, { kind: 'error' });
        else if (last?.result.unusual) warn(what, last, followed.length ? [followedText(followed)] : []);
        else if (late) whileLate(session, flight, message(late.text, { action: late.action }));
        else if (followed.length) message(followedText(followed), { kind: 'done' });
      },
      cancel() {
        gesture?.cancel();
        hint(null);
      },
    };
  };

  const stay = why => ({
    move: (point, spot) => hint(spot, why, true),
    end() {
      hint(null);
      message(why);
    },
    cancel: () => hint(null),
  });

  return {
    stay,
    hold(grip, from) {
      if (locked(grip)) return stay(locked(grip));
      const base = toBase(grip);
      if (base) return base;
      const what = moves(grip);
      if (!what) return null;
      const { at, turns, inputAt } = what, drag = run(what);
      // what moves keeps its place under the finger; what turns looks at it
      const place = point => (turns ? point : { x: at.x + point.x - from.x, y: at.y + point.y - from.y });
      return { move: (point, spot) => drag.to(inputAt(place(point)), spot), end: drag.end, cancel: drag.cancel };
    },
    nudge(grip) {
      if (locked(grip)) return { shift: () => {}, end: () => message(locked(grip)) };
      const what = moves(grip);
      if (!what) return null;
      const { at, turns, inputAt, inputBy } = what, drag = run(what);
      const inputFor = ({ right, down }) => (turns ? inputBy((right - down) * DEG_PER_PIXEL) : inputAt(movedOnScreen(at, right, down)));
      return { shift: pixels => drag.to(inputFor(pixels), null), end: drag.end };
    },
  };
}

/** Does this grip move something that is locked, or whose site is? */
function isGripLocked({ store: { state }, selection }, grip) {
  const [kind, number] = grip.split(' '), id = Number(number), chosen = selection.get();
  if (kind === 'target' || kind === 'zone') return false;                 // their numbers are their own
  const group = kind === 'unit' ? groupOfUnit(state, id) : ['heading', 'point'].includes(kind) ? groupOfRef(state, chosen)
    : groupOfRef(state, { kind: 'group', id });
  return Boolean(group) && isSiteLocked(state, group.id);
}

/** The flights whose route went with the objective. */
const followedText = flights => t('map.followed', { n: flights.length, flights: spoken().list(flights.map(({ name }) => name)) });

/** The group, or the unit, with its place and its heading. */
function thingOf(state, ref) {
  const group = groupOfRef(state, ref);
  return ref.kind === 'group' ? group : group.units.find(({ id }) => id === ref.id);
}

/**
 * A site goes whole: a battery without its radar is no battery. A patrol goes with its round; another route stays where it leads.
 * @param {import('../held.js').Ref} ref
 */
function objectMove(state, ref) {
  const at = thingOf(state, ref), refs = refsOf(state, ref);
  return { ref, at, op: 'move_objects', label: 'op.move', inputAt: ({ x, y }) => ({ refs, to: { x, y }, route: 'loop' }) };
}

function pointMove(session, index) {
  const { id, route } = heldBy(session).group, at = route[index];
  return { ref: pointRef(session, index), at, op: 'move_waypoint', label: 'op.movePoint',
    inputAt: ({ x, y }) => ({ groupId: id, index, to: { x, y } }) };
}

/** A bridge, a building and a runway do not move: the target goes from one to another. */
function targetMove({ store }, id) {
  const ref = { kind: 'target', id }, at = store.state.meta.targets.find(target => target.id === id);
  const inputAt = ({ x, y }) => {
    if (at.kind === 'free') return { targetId: id, pos: { x, y } };
    const found = sceneryNear(store.terrain, at.kind, { x, y });
    return found && { targetId: id, ...found };
  };
  return { ref, at, op: 'set_target', label: 'op.move', inputAt };
}

function turning(state, ref) {
  const at = thingOf(state, ref), refs = refsOf(state, ref);
  const inputOf = deg => turnInput(state, refs, normalDeg(Math.round(deg / STEP_DEG) * STEP_DEG));
  return { at, turns: true, op: 'rotate_objects', label: 'op.turn', inputAt: point => inputOf(headingTo(at, point)),
    inputBy: byDeg => inputOf(at.headingDeg + byDeg) };
}

/** Why it goes no further: a few words, `near` the finger, and the sentence for `after`. */
const stopped = why => ({ near: why, after: t('map.stayed', { why }) });

/** What does not move at all has a sentence of its own, which says what to do. */
function reasonOf({ code, params }) {
  const key = code === 'OUTSIDE_THEATRE' ? 'map.no.outside' : `map.no.${params.why}`, own = refusalText({ code, params });
  return hasText(key) ? stopped(t(key)) : { near: own, after: own };
}
