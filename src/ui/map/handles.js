/** The handles of the chosen group, in edit mode: its waypoints, a "+" between two of them, and the one that turns it. */
import { roadLegs } from '../../core/route.js';
import { groupById } from '../../core/views.js';
import { map } from '../rp.js';
import { pointRef } from '../held.js';
import { t } from '../i18n.js';
import { message } from '../kit.js';
import { groundText } from '../refusals.js';
import { groupOfRef } from '../titles.js';
import { headingLook } from './look.js';
import { markLayer } from './marks.js';
import { northDeg, where } from './where.js';

const HEADING_PX = 74, BEYOND_PX = 46, FARTHEST_PX = 260;
const ROOM_FOR_INSERT_PX = 90;
/** Closer than that, a mark hides the other from the finger. */
export const COVERED_PX = 26;
const HIDDEN_PX = 44;                          // the width of the handle for a finger

/**
 * Can its heading be set? DCS takes that of a group with a route from its first leg, unless it starts from the ground as an aircraft. A
 * group of ships turns its route with it. `isAlone`: one of its units is in hand by itself.
 */
export function canTurn({ category, route }, isAlone = false) {
  if (category === 'static' || (category === 'ship' && !isAlone)) return true;
  return (category === 'vehicle' || category === 'ship') && route.length < 2;
}

/** What `rotate_objects` takes to turn what is in hand. The routes go along when all those that are there are of ships. */
export function turnInput(state, refs, headingDeg) {
  const routed = refs.filter(({ kind }) => kind === 'group').map(({ id }) => groupById(state, id)).filter(({ route }) => route.length > 1);
  const isLed = routed.length > 0 && routed.every(({ category }) => category === 'ship');
  return { refs, pivot: refs.length > 1 ? 'together' : 'each', headingDeg, ...(isLed && { route: 'turn' }) };
}

/** Where a new point goes in a leg: halfway along the road, or halfway. */
export function middleOfLeg(route, index, terrain) {
  const { points } = roadLegs(route.slice(index, index + 2), terrain)[0], [a, b] = [route[index], route[index + 1]];
  const { x, y } = points ? points[Math.floor(points.length / 2)] : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  return { x, y };
}

export function handleLayer() {
  const layer = markLayer('handles', 645, 'mg-mark mg-handle');
  const far = (a, b) => map().latLngToContainerPoint(where(a).at).distanceTo(map().latLngToContainerPoint(where(b).at));

  /**
   * Is this place under the group, or under one of its units? A patrol comes back to its start, a flight to its base: there the hand takes
   * the group. While the points are in hand (« Waypoints »), they come first.
   */
  const underGroup = ({ key, view }, { close, tool }) => {
    const marks = tool.options.addPoints ? [] : [view, ...(close.has(key) ? view.units : [])];
    return place => marks.some(mark => far(mark, place) < COVERED_PX);
  };

  /** The numbers of the points under the group, in one mark beside its symbol; from close, ahead of the unit that the others follow. */
  const numbersOf = ({ side, key, view }, { close }, under) => {
    const ahead = close.has(key) && { look: 'mg-aside mg-ahead', turnDeg: Math.round(view.headingDeg + northDeg(view)) };
    return under.length ? [['aside', { at: where(view).at, html: `<span class="mg-knob mg-${side}">${under.join(', ')}</span>`, size: 32,
      look: 'mg-aside', ...ahead }]] : [];
  };

  const points = (group, scene) => {
    const { selection, touch } = scene, isUnder = underGroup(group, scene), under = [];
    const marks = group.view.route.slice(1).flatMap((point, i) => {
      const n = i + 1, chosen = selection.point === n;
      if (!chosen && isUnder(point)) {
        under.push(n);
        return [];
      }
      return [[`point ${n}`, { at: where(point).at, html: `<span class="mg-knob mg-${group.side}">${n}</span>`, size: touch ? 44 : 32,
        look: chosen ? 'mg-on' : '', grip: `point ${n}`, title: t('map.point', { n }), focusable: true }]];
    });
    return [...marks, ...numbersOf(group, scene, under)];
  };

  const inserts = (group, scene) => {
    const { route } = group.view, { terrain, touch } = scene, isUnder = underGroup(group, scene);
    return route.slice(1).map((point, i) => i).filter(i => far(route[i], route[i + 1]) >= ROOM_FOR_INSERT_PX)
      .map(i => [i, middleOfLeg(route, i, terrain)]).filter(([, middle]) => !isUnder(middle))
      .map(([i, middle]) => [`insert ${i}`, { at: where(middle).at, html: '<span class="mg-insert">+</span>',
        size: touch ? 44 : 28, grip: `insert ${i}`, title: t('map.insert'), focusable: true }]);
  };

  /** How far the handle goes in this direction, to stand outside the line around the group: its units stay free for the finger. */
  const reach = ({ x, y }, angle, line) => {
    const [right, down] = [Math.sin(angle), -Math.cos(angle)];
    const edge = Math.max(0, ...(line?.shape ?? []).map(corner => (corner.x - x) * right + (corner.y - y) * down));
    return Math.round(Math.min(Math.max(HEADING_PX, edge + BEYOND_PX), FARTHEST_PX));
  };

  /** A group of ships looks along its first leg: its handle goes past the « + » and the points that it would hide. */
  const clearOf = ({ x, y }, angle, reached, marks) => {
    const taken = marks.map(([, { at }]) => map().latLngToContainerPoint(at));
    const hides = far => taken.some(mark => mark.distanceTo([x + far * Math.sin(angle), y - far * Math.cos(angle)]) < HIDDEN_PX);
    let far = reached;
    while (far < FARTHEST_PX && hides(far)) far += 8;
    return far;
  };

  const heading = ({ view, side }, { selection, touch, contours }, marks) => {
    const thing = view.units.find(({ id }) => selection.kind === 'unit' && id === selection.id) ?? view;
    const turnDeg = Math.round(thing.headingDeg + northDeg(thing)), angle = turnDeg * Math.PI / 180;
    const { x, y } = map().latLngToContainerPoint(where(thing).at);
    const far = clearOf({ x, y }, angle, reach({ x, y }, angle, contours.at(-1)), marks);
    const line = `<i class="mg-stem mg-${side}" style="height:${far}px"></i>`;
    const spot = [x + far * Math.sin(angle), y - far * Math.cos(angle)];
    return [['heading', { at: map().containerPointToLatLng(spot), html: line + headingLook(side).html, size: 44, grip: 'heading', turnDeg,
      title: t('map.turn', { n: Math.round(thing.headingDeg) }), focusable: true, front: touch ? 1 : 0 }]];
  };

  /** A disc in the middle of several groups says how many are in hand: it moves them all; its handle turns them around it. */
  const several = ({ many, middle }) => {
    const { x, y } = map().latLngToContainerPoint(where(middle).at), line = `<i class="mg-stem mg-ink" style="height:${HEADING_PX}px"></i>`;
    return [
      ['several', { at: where(middle).at, html: `<span class="mg-puck">${many.size}</span>`, size: 48, grip: 'several', focusable: true,
        title: t('several.disc', { n: many.size }) }],
      ...(many.size > 1 ? [['several-turn', { at: map().containerPointToLatLng([x, y - HEADING_PX]), html: line + headingLook('ink').html,
        size: 44, grip: 'several-turn', title: t('several.turn'), focusable: true }]] : []),
    ];
  };

  // a flight in the air exists once its first point is there: until then, only this says where it starts
  const start = ({ from, side = 'blue' }) => ['start', { at: where(from).at, html: `<span class="mg-knob mg-${side}">0</span>`, size: 32 }];

  return {
    draw(scene) {
      const { selected, selection, editing, tool, gesturing, many } = scene;
      if (editing && tool.options.from) return layer.draw(new Map([start(tool.options)]));
      const isGathering = Boolean(tool.options.several && tool.options.circle);      // the circle has handles of its own
      if (editing && many.size && tool.name === 'choose') return layer.draw(new Map(isGathering ? [] : several(scene)));
      const group = editing && tool.name === 'choose' && selected?.kind === 'group' ? selected : null;
      if (!group) return layer.draw(new Map());
      if (scene.lockedInHand) return layer.draw(new Map(points(group, scene)));
      // the « + » is not shown while the hand moves, and the handle stays as far all the same
      const shown = points(group, scene), between = inserts(group, scene);
      return layer.draw(new Map([
        ...shown,
        ...(gesturing ? [] : between),
        ...(canTurn(group.view, selection.kind === 'unit') && !tool.options.addPoints ? heading(group, scene, [...shown, ...between]) : []),
      ]));
    },
  };
}

/** The "+" of a leg: a new point halfway, which goes on as the one before it. @param {import('../session.js').Session} session */
export function insertPoint(session, index) {
  const { store, selection } = session, group = groupOfRef(store.state, selection.get()), { id } = group;
  const pos = middleOfLeg(group.route, index, store.terrain);
  const result = session.run('add_waypoint', { groupId: id, point: { pos }, afterIndex: index }, 'op.addPoint');
  if (!result.ok) return;
  selection.set(pointRef(session, result.index));
  if (result.unusual) message(groundText(result.unusual));
}
