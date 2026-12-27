/** The handles of the chosen group, in edit mode: its waypoints, a "+" between two of them, and the one that turns it. */
import { roadLegs } from '../../core/route.js';
import { map } from '../rp.js';
import { pointRef } from '../held.js';
import { t } from '../i18n.js';
import { groupOfRef } from '../titles.js';
import { headingLook } from './look.js';
import { markLayer } from './marks.js';
import { northDeg, where } from './where.js';

const HEADING_PX = 74, BEYOND_PX = 46, FARTHEST_PX = 260;
const ROOM_FOR_INSERT_PX = 90;

/** Can its heading be set? DCS takes that of a group with a route from its first leg, unless it starts from the ground as an aircraft. */
export function canTurn({ category, route }) {
  if (category === 'static') return true;
  return category === 'vehicle' && route.length < 2;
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

  const points = ({ view, side }, { selection, touch }) => view.route.slice(1).map((point, i) => [`point ${i + 1}`, {
    at: where(point).at, html: `<span class="mg-knob mg-${side}">${i + 1}</span>`, size: touch ? 44 : 32, grip: `point ${i + 1}`,
    look: selection.point === i + 1 ? 'mg-on' : '', title: t('map.point', { n: i + 1 }), focusable: true }]);

  const inserts = ({ view: { route } }, { terrain, touch }) => route.slice(1).map((point, i) => i)
    .filter(i => far(route[i], route[i + 1]) >= ROOM_FOR_INSERT_PX)
    .map(i => [`insert ${i}`, { at: where(middleOfLeg(route, i, terrain)).at, html: '<span class="mg-insert">+</span>',
      size: touch ? 44 : 28, grip: `insert ${i}`, title: t('map.insert'), focusable: true }]);

  /** How far the handle goes in this direction, to stand outside the line around the group: its units stay free for the finger. */
  const reach = ({ x, y }, angle, line) => {
    const [right, down] = [Math.sin(angle), -Math.cos(angle)];
    const edge = Math.max(0, ...(line?.shape ?? []).map(corner => (corner.x - x) * right + (corner.y - y) * down));
    return Math.round(Math.min(Math.max(HEADING_PX, edge + BEYOND_PX), FARTHEST_PX));
  };

  const heading = ({ view, side }, { selection, touch, contours }) => {
    const thing = view.units.find(({ id }) => selection.kind === 'unit' && id === selection.id) ?? view;
    const turnDeg = Math.round(thing.headingDeg + northDeg(thing)), angle = turnDeg * Math.PI / 180;
    const { x, y } = map().latLngToContainerPoint(where(thing).at), far = reach({ x, y }, angle, contours.at(-1));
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
      const { selected, editing, tool, gesturing, many } = scene;
      if (editing && tool.options.from) return layer.draw(new Map([start(tool.options)]));
      if (editing && many.size && tool.name === 'choose') return layer.draw(new Map(several(scene)));
      const group = editing && tool.name === 'choose' && selected?.kind === 'group' ? selected : null;
      if (!group) return layer.draw(new Map());
      if (scene.lockedInHand) return layer.draw(new Map(points(group, scene)));
      return layer.draw(new Map([
        ...points(group, scene),
        ...(gesturing ? [] : inserts(group, scene)),
        ...(canTurn(group.view) && !tool.options.addPoints ? heading(group, scene) : []),
      ]));
    },
  };
}

/** The "+" of a leg: a new point halfway, which goes on as the one before it. @param {import('../session.js').Session} session */
export function insertPoint(session, index) {
  const { store, selection } = session, group = groupOfRef(store.state, selection.get()), { id } = group;
  const pos = middleOfLeg(group.route, index, store.terrain);
  const result = session.run('add_waypoint', { groupId: id, point: { pos }, afterIndex: index }, 'op.addPoint');
  if (result.ok) selection.set(pointRef(session, result.index));
}
