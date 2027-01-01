/**
 * What an earlier draw left in the mission. The next one is worked out on the mission without it, as if it had never been there: that is
 * what makes the same order give the same mission again.
 */

import { runOperation } from '../core/ops/registry.js';
import { carriages } from '../core/carriage.js';
import { hasLife } from '../core/life.js';
import { tankerOf } from '../core/refuel-point.js';
import { guardsOf } from '../core/rescue.js';
import { airbaseSides, groups, startsFrom } from '../core/views.js';
import { isRouteOurs, isStartOurs } from './flights.js';
import { partIn } from './tuning.js';

const isDrawn = ({ meta }) => Boolean(meta) && meta.source === 'generated';
/** A site is one thing, whatever the number of its groups. A mission saved before sites had a name has one per group. */
export const siteOf = ({ id, meta }) => meta.site || `#${id}`;

/**
 * The sites of earlier draws that stay: somebody touched one of their groups, locked it or named it. Two forces at grips are two sites,
 * and one mission: whoever holds one holds the other.
 * @param {object} tables
 * @param {(group: object) => boolean} [isNamed]
 * @returns {Set<string>} their names, as `siteOf` gives them
 */
export function heldSites(state, tables, isNamed = () => false) {
  const drawn = groups(state).filter(isDrawn);
  const held = new Set(drawn.filter((g) => g.meta.touched || g.meta.locked || isNamed(g)).map(siteOf));
  const { groupId, friendsId } = state.meta.generator?.summary?.success ?? {};
  for (const pair of [friendsId === undefined ? [] : [groupId, friendsId], ...notesOf(state).signals.map(({ waits = [] }) => waits)]) {
    const atGrips = drawn.filter(({ id }) => pair.includes(id)).map(siteOf);
    if (atGrips.some((site) => held.has(site))) atGrips.forEach((site) => held.add(site));
  }
  // a flight that stays where it is keeps the pad that it stands on
  const isStaying = staysIn(state, held);
  const standsOn = drawn.filter((g) => g.route[0]?.padUnitId && isStaying(g)).map((g) => g.route[0].padUnitId);
  drawn.filter((g) => g.units.some(({ id }) => standsOn.includes(id))).forEach((g) => held.add(siteOf(g)));
  // one whose way goes by a tanker keeps the tanker
  drawn.filter((g) => g.category === 'plane' && isStaying(g)).map((g) => tankerOf(state, g)).filter((g) => g && isDrawn(g))
    .forEach((g) => held.add(siteOf(g)));
  // one that carries men goes its own way: they wait where it comes for them, and somebody holds the place where it puts them down
  const taken = liftsStaying(state, tables, held).flatMap(({ troops }) => troops);
  if (taken.length) drawn.filter(({ id }) => taken.includes(id) || id === groupId).forEach((g) => held.add(siteOf(g)));
  return held;
}

/** Does a group stay where its author, or a padlock, has put its way? @param {Set<string>} held the sites that stay */
function staysIn(state, held) {
  const { routes } = notesOf(state);
  return (g) => held.has(siteOf(g)) && !isRouteOurs(g, routes.find((r) => r.groupId === g.id));
}

/** What the flights that keep their way carry, from where and to where: of players or of the AI. */
function liftsStaying(state, tables, held) {
  const isStaying = staysIn(state, held);
  const goesItsWay = ({ flightId }) => groups(state).some((g) => g.id === flightId && isDrawn(g) && isStaying(g));
  return carriages(state, tables).filter((one) => one.from && one.to && one.troops.length && goesItsWay(one));
}

/**
 * A group of an earlier draw goes away unless somebody touched it, locked it, or names it in the order; its whole site stays with it.
 *
 * @param {object} before
 * @param {object} order a read order
 * @param {{ terrain: object, tables: object }} context
 * @returns {{ state: object, removals: { op: string, input: object }[], kept: object[], objective: object, last: object,
 *             fromSunk: object[], heldSides: object[], signals: object[], fights: object[],
 *             lifts: import('../core/carriage.js').Carriage[] }}
 *   state: the mission without what goes away; removals: the operations that take it away; kept: the groups of earlier draws that stay;
 *   objective: that of the order, or the last one when its site stays; last: what the last draw noted, `waits` being the fights that
 *   waited for its flights; heldSides: of the airfields that it
 *   gave to a side, those that stay as they are: somebody changed them, or a flight stays there; signals: the smoke of the sites that stay;
 *   fights: those of two forces that stay, and that this draw is not about: they go on waiting;
 *   lifts: whom the flights that keep their way take, and where
 */
export function clearLastDraw(before, order, { terrain, tables }) {
  const run = (from, op, input) => runOperation({ state: from, terrain, tables }, op, input).state;
  // the life of the bases goes first: nothing is drawn around it, and it comes back around what is drawn
  const lively = hasLife(before) ? [{ op: 'set_life', input: { asked: null } }] : [];
  const state = lively.reduce((from, { op, input }) => run(from, op, input), before);
  const all = groups(state);
  const last = notesOf(state), signals = signalsIn(state, last, tables);
  const isNamed = ({ id }) => id === order.objective.groupId || order.players.flights.some((f) => f.groupId === id);
  const drawn = all.filter(isDrawn);
  const keptSites = heldSites(state, tables, isNamed), lifts = liftsStaying(state, tables, keptSites);
  const kept = drawn.filter((g) => keptSites.has(siteOf(g)));
  const objective = objectiveOf(state, order, kept);

  const leaving = drawn.filter((g) => !keptSites.has(siteOf(g)));
  const sunk = leaving.filter((g) => g.category === 'ship').flatMap((g) => g.units.map(({ id }) => id));
  const refs = [
    ...[...leaving, ...guardsOf(state, sunk)].map(({ id }) => ({ kind: 'group', id })),
    ...state.meta.targets.filter((t) => t.source === 'generated' && t.id !== objective.targetId).map(({ id }) => ({ kind: 'target', id })),
  ];
  // what carries the men is written again around them: it brings back those who would appear, whatever stays
  // the fight that this draw is about waits for its flights: what made it wait for those of the last one is written again
  const waits = signals.filter((s) => s.waits), staying = signals.filter((s) => !s.waits && keptSites.has(s.site));
  const isThere = (id) => all.some((g) => g.id === id) && !leaving.some((g) => g.id === id);
  const isAbout = (pair) => order.genre === 'support' && pair.includes(objective.groupId);
  const fights = waits.filter((s) => s.waits.every(isThere) && !isAbout(s.waits));
  const removals = [
    ...sentencesIn(state, last.carried, tables).map((sentenceId) => ({ op: 'delete_trigger', input: { sentenceId } })),
    ...signals.filter((s) => !staying.includes(s) && !fights.includes(s))
      .map(({ sentenceId }) => ({ op: 'delete_trigger', input: { sentenceId } })),
    ...(refs.length ? [{ op: 'delete_objects', input: { refs, evenIfReferenced: true } }] : []),
    ...fights.flatMap(({ sentenceId, values }) => stillWaitedFor(values, isThere)
      .map((left) => ({ op: 'set_trigger', input: { sentenceId, values: left } }))),
  ];
  const without = removals.reduce((from, { op, input }) => run(from, op, input), state);
  const sides = airbaseSides(state);
  // a flight that the draw may move holds no airfield: it would keep one that was only lent, wherever the new objective is
  const moves = (g, written = last.routes.find((r) => r.groupId === g.id)) => isNamed(g) && isDrawn(g)
    && isRouteOurs(g, written) && isStartOurs(g, written);
  const bases = new Set(groups(without).filter((g) => !moves(g)).map(startsFrom));
  const lent = last.airbases.filter(({ airbaseId, side }) => sides[airbaseId] === side && !bases.has(airbaseId));
  return {
    state: lent.reduce((from, { airbaseId }) => run(from, 'set_airbase', { airbaseId, side: 'neutrals' }), without),
    removals: [...lively, ...removals], kept, objective, last: { ...last, waits },
    /** The flights whose ship goes away, as they were on it: only what they were says whose their route and their start are. */
    fromSunk: all.filter((g) => sunk.includes(g.route[0]?.padUnitId)),
    signals: staying, fights: fights.map(({ values, ...note }) => note), lifts,
    heldSides: last.airbases.filter((a) => sides[a.airbaseId] !== undefined && !lent.includes(a)),
  };
}

/**
 * What a fight that goes on waiting waits for once some of its flights are gone: those that are still there, or any aircraft of the side.
 * @returns {object[]} the values to change, or nothing when everybody is there
 */
function stillWaitedFor({ flights = [], others = [] }, isThere) {
  const [now, later] = [flights, others].map((ids) => ids.filter(isThere));
  if (now.length === flights.length && later.length === others.length) return [];
  const isLater = now.length > 0 && later.length > 0, left = now.length ? now : later;
  return [{ flights: left.length ? left : null, others: isLater ? later : null,
    ...(!isLater && { othersAfterS: null, othersM: null }) }];
}

/** What the mission strikes stays as long as its site does, unless the order now wants another sort of objective, or one elsewhere. */
function objectiveOf(state, { genre, objective, side }, kept) {
  const { objective: held, targets, generator } = state.meta;
  const isNamed = objective.groupId !== undefined || objective.targetId !== undefined;
  if (!held || isNamed || (generator?.order?.genre ?? 'strike') !== genre) return objective;
  if (!isSameWish(objective, generator?.order?.objective)) return objective;
  // men are taken to troops of ours; any other genre goes for the enemy
  const stays = kept.filter((g) => g.meta.slot === 'objective' && (genre === 'transport' ? g.side === side : g.side !== side));
  if (stays.some((g) => g.id === held.group)) return { ...objective, groupId: held.group, isKept: true };
  const isOurs = targets.some((t) => t.id === held.target && t.source === 'generated');
  return isOurs && stays.length ? { ...objective, targetId: held.target, isKept: true } : objective;
}

const isSameWish = (now, then) => !then || then.groupId !== undefined || then.targetId !== undefined
  || (now.kind === (then.kind ?? 'any') && now.near?.x === then.near?.x && now.near?.y === then.near?.y);

/** The smoke that earlier draws put on the radio, and the fights that wait, as long as the mission still says it. */
function signalsIn(state, last, tables) {
  if (!last.signals.length) return [];
  const { sentences } = runOperation({ state, terrain: null, tables }, 'list_triggers', {});
  return last.signals.flatMap((signal) => {
    const sentence = sentences.find(({ id }) => id === signal.sentenceId);
    return sentence ? [signal.waits ? { ...signal, values: sentence.values } : signal] : [];
  });
}

/** Those of these sentences that the mission still has. */
function sentencesIn(state, ids, tables) {
  if (!ids.length) return [];
  const { sentences } = runOperation({ state, terrain: null, tables }, 'list_triggers', {});
  return ids.filter((id) => sentences.some((s) => s.id === id));
}

/** The notes of the last draw. They come from the file, so anything may be in them. */
function notesOf(state) {
  const { summary } = state.meta.generator || {};
  const listOf = (name, isGood) => (summary && Array.isArray(summary[name]) ? summary[name].filter((v) => v && isGood(v)) : []);
  const { base, objective, meeting, lift, contact, success } = summary || {};
  const isPlace = (p) => Boolean(p) && Number.isFinite(p.x) && Number.isFinite(p.y);
  return {
    airbases: listOf('airbases', (a) => Number.isInteger(a.airbaseId) && (a.side === 'blue' || a.side === 'red')),
    routes: listOf('routes', (r) => Number.isInteger(r.groupId) && Array.isArray(r.points) && r.points.every(Boolean)),
    baseId: base && Number.isInteger(base.airfieldId) ? base.airfieldId : null,
    signals: listOf('signals', (s) => Number.isInteger(s.sentenceId) && typeof s.site === 'string'
      && (s.waits === undefined || Array.isArray(s.waits))),
    /** Two forces that fought from the start, as somebody asked: they may be made to wait as well as those that did. */
    atOnce: contact?.atOnce ? [success?.groupId, success?.friendsId] : [],
    // what each flight went for
    aimOf: (group) => {
      const targetId = partIn(state.meta.generator, group)?.targetId;
      return Number.isInteger(targetId) ? targetId : null;
    },
    /** The sentences that carried the men, and where these got off. */
    carried: [lift?.sentences ?? []].flat().filter(Number.isInteger),
    drop: isPlace(lift?.drop) ? { x: lift.drop.x, y: lift.drop.y } : null,
    objective: isPlace(objective) ? { x: objective.x, y: objective.y } : null,
    meeting: isPlace(meeting) && Number.isFinite(meeting.atS) ? { x: meeting.x, y: meeting.y, atS: meeting.atS } : null,
  };
}
