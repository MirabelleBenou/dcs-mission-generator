/** The tool that chooses, moves and turns; and, while its option `addPoints` is on, draws the route of the chosen group. */
import { groupById } from '../../../core/views.js';
import { changeCount, duplicate, remove } from '../../actions.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button } from '../../kit.js';
import { isTogether, setOf } from '../../sets.js';
import { groupOfRef, groupTitle, targetTitle } from '../../titles.js';
import { canTurn } from '../handles.js';
import { tapText } from '../place.js';

const MOST = { vehicle: 99, plane: 4, helicopter: 4 };

/** @type {import('../../tools.js').Tool} */
export const chooseTool = {
  id: 'choose',
  icon: 'choose',
  wording: ({ addPoints, alone }) => `${addPoints} ${alone}`,
  options(app) {
    const { session, store } = app, chosen = session.selection.get();
    if (!chosen) return null;
    if (chosen.kind === 'target') return targetOptions(app, chosen);
    if (chosen.kind === 'zone') return null;
    return groupOptions(app, chosen, groupOfRef(store.state, chosen));
  },
  tap({ session }, point) {
    const { selection, tool } = session, chosen = selection.get();
    if (chosen?.kind === 'group' && tool.get().options.addPoints) return extendRoute(session, chosen.id, point);
    if (chosen?.kind === 'unit') return selection.set({ kind: 'group', id: groupOfRef(session.store.state, chosen).id });
    return selection.set(chosen?.kind === 'group' && chosen.point !== null ? { kind: 'group', id: chosen.id } : null);
  },
};

function targetOptions(app, { id }) {
  const { state } = app.store, target = state.meta.targets.find(item => item.id === id);
  return [el('b', { class: 'mg-tool-name' }, targetTitle(state, target)),
    tapText(t(target.kind === 'free' ? 'choose.drag' : 'choose.dragTarget')), details(app), deleteButton(app)];
}

function groupOptions(app, chosen, group) {
  const { session } = app, { addPoints } = session.tool.get().options, { point } = chosen;
  const hasRoute = group.category !== 'static', more = MOST[group.category] ?? 1;
  return [
    el('b', { class: 'mg-tool-name' }, groupTitle(group)),
    tapText(textFor(chosen, group, addPoints)),
    !addPoints && point === null && more > 1 && counter(session, group.units.length, more),
    point > 0 && button({ label: t('choose.removePoint'), name: 'choose-point', onClick: () => removePoint(session, chosen) }),
    !addPoints && togetherButton(session, group),
    hasRoute && button({ label: t(addPoints ? 'choose.points.done' : 'choose.points'), icon: addPoints ? '' : 'plus', name: 'choose-points',
      pressed: Boolean(addPoints), onClick: () => togglePoints(app, group.id) }),
    details(app),
    !addPoints && button({ label: t('choose.duplicate'), name: 'choose-duplicate', onClick: () => duplicate(session, group.id) }),
    deleteButton(app),
  ];
}

/** « Tout le site » first: a launcher without its radar is no battery. Pressed, the whole set follows the group. */
function togetherButton(session, { id }) {
  const { key, members } = setOf(session.store.state, id), together = isTogether(session, id);
  return members.length > 1 && button({ label: t(together ? 'choose.wholeSite' : 'choose.thisGroup'), name: 'choose-together',
    pressed: together, onClick: () => session.tool.set('choose', { alone: together ? key : null }) });
}

function textFor({ kind, id, point }, group, addPoints) {
  const { units, route } = group;
  if (addPoints) return t('choose.addPoints');
  if (point !== null) return t('choose.point', { n: point });
  if (kind === 'unit') return t(canTurn(group) ? 'choose.unit' : 'choose.unit.onRoute', { n: units.findIndex(unit => unit.id === id) + 1 });
  if (isParkedView(route[0])) return t('choose.parked');
  return t(units.length > 1 ? 'choose.dragGroup' : 'choose.drag');
}

/** A flight on a stand stays there: DCS ties it to its base. */
const isParkedView = start => Boolean(start) && (start.airbaseId !== null || start.padUnitId !== null);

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

function togglePoints({ session }, id) {
  const { addPoints } = session.tool.get().options;
  if (!addPoints) session.selection.set({ kind: 'group', id });
  session.tool.set('choose', { addPoints: !addPoints });
}

/** Takes away the chosen point of a route. */
export function removePoint(session, { id, point }) {
  session.run('delete_waypoint', { groupId: id, index: point }, 'op.deletePoint');
  session.selection.set({ kind: 'group', id });
}

/** The first point of a ground group makes it follow the roads, when there is a way. */
function extendRoute(session, id, pos) {
  const { state, terrain } = session.store, { category, route } = groupById(state, id);
  const add = { op: 'add_waypoint', input: { groupId: id, point: { pos } } };
  const follows = category === 'vehicle' && route.length === 1 && terrain?.roads.path(route[0], pos);
  if (!follows) return session.run(add.op, add.input, 'op.addPoint');
  const follow = { op: 'set_road_mode', input: { groupId: id, follow: true } };
  return session.run('apply_batch', { label: 'op.addPoint', operations: [add, follow] }, 'op.addPoint');
}
