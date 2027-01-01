/**
 * Reads a mission after a draw on a map that a front line parts in two, and says who is on the wrong side of it. Like the other judges, it
 * borrows nothing from the generator.
 */
import { airbaseSides, groups } from '../../../src/core/views.js';

/** The middle of a group is where the draw places it, and its first vehicle may be so far from there. */
const FORMATION_M = 400;
const LEAST_M = 2000;
/** The middle of a runway is not that of its airfield. */
const RUNWAY_M = 2000;
/** A base that somebody chose deep in the ground of the enemy knows no such limit. */
const MOST_M = 80000 + RUNWAY_M;
const CONTACT_M = 2300;
const OTHER = { blue: 'red', red: 'blue' };

/** Further than a fight on the line. */
const isDeep = (behindM) => Boolean(behindM) && !(behindM[0] >= 0 && behindM[1] <= CONTACT_M);

/**
 * How deep a place is in the ground of a side, less than nothing in that of the other: the line and a way round by the east make a field of
 * the East, and a ray to the north says who is in it.
 */
export function depthOf({ front, bullseyes }) {
  const isInField = (p) => front.reduce((isIn, [bx, by], i) => {
    const [ax, ay] = front.at(i - 1);
    return (ay > p.y) !== (by > p.y) && p.x < ax + (p.y - ay) / (by - ay) * (bx - ax) ? !isIn : isIn;
  }, false);
  const isRedField = isInField(bullseyes.red);
  const metres = (p) => Math.min(...front.slice(1).map(([bx, by], i) => {
    const [ax, ay] = front[i], long = Math.hypot(bx - ax, by - ay);
    const along = Math.min(long, Math.max(0, ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / long));
    return Math.hypot(ax + (bx - ax) * along / long - p.x, ay + (by - ay) * along / long - p.y);
  }));
  return (p, side) => ((isInField(p) === isRedField) === (side === 'red') ? 1 : -1) * metres(p);
}

/** « Just in front », for men who are taken to a place, and for those who hold it. */
const AHEAD_M = 1600;

/** @returns {string[]} one line per broken rule, as `judge` does; none on a map without a line */
export function judgeFront({ before, after }, order, result, { terrain, tables }) {
  const theatre = tables.theatres.theatres[after.theatre];
  // an invented country has no line, whatever its name
  if (!theatre.front?.some(([x, y]) => terrain.ground({ x, y }) === 'free')) return [];
  const wrong = [];
  const say = (rule, name, metres) => wrong.push(`${rule} ${name} ${Math.round(metres)}`);
  const depth = depthOf(theatre), enemy = OTHER[order.side], told = result.refused.map(({ code }) => code);
  const { summary } = result, { near, behindM, groupId, targetId } = order.objective;
  // the place of a training is no wish of anybody: it is held to what `behindM` says
  const isAsked = (Boolean(near) && !behindM) || groupId !== undefined || targetId !== undefined;
  const lent = new Map((before.meta.generator?.summary?.airbases ?? []).map((a) => [a.airbaseId, a.side]));
  const [was, now] = [before, after].map(airbaseSides);
  const isGiven = (id) => ['blue', 'red'].includes(was[id]) && lent.get(id) !== was[id];
  const struck = after.meta.targets.find((t) => t.id === after.meta.objective?.target && t.kind === 'runway')?.airfieldId;
  const objectiveM = depth(summary.objective, enemy), baseM = depth(summary.base, order.side);

  // men are taken to our own side, or just in front: further, it is said
  const isHome = order.genre === 'transport';
  if (isHome && !behindM && objectiveM > AHEAD_M && !told.includes('DROP_ACROSS_THE_LINE'))
    say('F1 across the line and not told', 'drop-off', objectiveM);
  if (!isHome && objectiveM < 0 && !told.includes('OBJECTIVE_ON_OUR_SIDE')) say('F1 on our side and not told', 'objective', objectiveM);
  if (behindM && !isGiven(struck) && (objectiveM < behindM[0] - RUNWAY_M || objectiveM > behindM[1] + RUNWAY_M)) {
    say('F1 not as deep as the real one', 'objective', objectiveM);
  }
  if (!isAsked && !behindM && !isGiven(struck) && !isHome) {
    const [least, most] = order.genre === 'support' ? [0, CONTACT_M] : [LEAST_M - 1, baseM < 0 ? Infinity : MOST_M];
    if (objectiveM < least || objectiveM > most) say('F1 not where the enemy is', 'objective', objectiveM);
  }
  if (baseM < 0 && !told.includes('BASE_ACROSS_THE_LINE')) say('F2 across the line and not told', summary.base.name, baseM);

  const old = new Set(groups(before));
  const drawn = groups(after).filter((g) => !old.has(g) && g.meta?.source === 'generated' && !g.meta.touched && !g.meta.locked);
  const deepest = (g, side) => Math.min(...[g, ...g.route].map((p) => depth(p, side)));
  const isFlight = (g) => ['plane', 'helicopter'].includes(g.category);
  // an objective on our side is the wish of the user, and what guards it comes with it
  if (objectiveM >= 0 || isHome) {
    // the patrol that comes too late for the men drives to where they got off: it starts at home
    const isLate = (g) => isHome && g.meta.slot === 'late' && depth(g, enemy) >= 0;
    drawn.filter((g) => g.side === enemy && deepest(g, enemy) < -FORMATION_M && !isLate(g))
      .forEach((g) => say('F3 on our side', g.name, deepest(g, enemy)));
  }
  // in front of what somebody asked for, the troops to help are where it is, and that is said
  const isTold = (isAsked || isDeep(behindM)) && told.includes('FRIENDS_ACROSS_THE_LINE');
  const across = drawn.filter((g) => g.side === order.side && !isFlight(g) && deepest(g, order.side) < -FORMATION_M);
  // who holds the place is no further ahead than the men who are taken there
  const isAhead = (g) => isHome && g.meta.slot === 'objective' && deepest(g, order.side) >= Math.min(0, -objectiveM) - FORMATION_M;
  // the men wait near the base: across the line too, when somebody chose one there, and that is said
  const isNearBase = (g) => isHome && g.meta.slot === 'pickup' && told.includes('BASE_ACROSS_THE_LINE');
  across.filter((g) => !(isTold && g.meta.slot === 'friends') && !isAhead(g) && !isNearBase(g))
    .forEach((g) => say('F4 ours across the line', g.name, deepest(g, order.side)));
  const isAnyAcross = drawn.some((g) => g.meta.slot === 'friends' && deepest(g, order.side) < FORMATION_M);
  if (told.includes('FRIENDS_ACROSS_THE_LINE') && !isAnyAcross) say('F4 told, and nobody is across', 'friends', 0);

  const homes = new Set(groups(after).filter(isFlight).flatMap((g) => g.route.map((p) => p.airbaseId)));
  const isHeld = (a, side) => groups(after).some((g) => g.category === 'vehicle' && g.side === OTHER[side]
    && Math.hypot(g.x - a.x, g.y - a.y) < 4000);
  terrain.airfields.filter(({ id }) => id in now && !homes.has(id) && id !== struck && !isGiven(id) && !lent.has(id)).forEach((a) => {
    const side = depth(a, 'blue') >= 0 ? 'blue' : 'red';
    if (now[a.id] !== side && !isHeld(a, side)) say(`F5 ${now[a.id]}`, a.name, depth(a, side));
  });
  return wrong;
}
