/** The route of a group: its points in a table; on the map they are dragged. */
import { hasGround } from '../../core/ground.js';
import { refuelPart } from './fuel.js';
import { MARCH_FORMATIONS, NEAR_ROAD_M, USUAL, roadLegs } from '../../core/route.js';
import { act, tryTo } from './run.js';
import { routeLengthM } from '../way_there.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, refusable, section, tick } from '../kit.js';
import { setMode, toMgrs } from '../rp.js';
import { landOn, padUnder } from '../pads.js';
import { distanceText, heightField, speedField } from '../units.js';

const MOST_ALTITUDE_M = 30000;
const DETOUR = 3;

/**
 * @param {import('../app.js').App} app @param {import('../../core/views.js').GroupView} group
 * @param {import('./order.js').Generator} generator
 */
export function routeSection(app, group, generator) {
  const { route, category } = group, legs = roadLegs(route, app.terrain), long = routeLengthM(group, app.terrain);
  const ground = category === 'vehicle', moves = route.length > 1;
  return section({ id: 'group.route', title: t('route.title'), summary: moves ? distanceText(long) : t('route.stays'), body: [
    // where the fuel is spoken of first: the tanker is there for the whole way
    ...refuelPart(app, group, generator),
    ground && moves && tick({ label: t('route.followRoads'), value: group.followsRoads, name: 'route.roads',
      onChange: follow => act(app, 'set_road_mode', { groupId: group.id, follow }, 'op.roads') }),
    moves && pointsTable(app, group, legs),
    addButton(app, moves),
    ...roadNotes(legs, app.terrain),
    note(t(adding(app) ? 'route.adding' : moves ? 'route.help' : 'route.none')),
  ].filter(Boolean) });
}

const adding = ({ session }) => Boolean(session.tool.get().options.addPoints);

function addButton(app, moves) {
  const on = adding(app);
  return button({ label: on ? t('route.done') : t(moves ? 'route.addPoints' : 'route.draw'), icon: on ? undefined : 'plus', pressed: on,
    name: 'route.add',
    onClick: () => {
      app.session.tool.set('choose', { addPoints: !on });
      setMode('edit');
      if (!on) app.show('map');
    } });
}

/** What the roads do not say by themselves: no way between two points, points that are far from their road, or a long way round. */
function roadNotes(legs, terrain) {
  const lost = legs.find(({ kind }) => kind === 'unknown');
  if (lost) return [note(`⚠ ${t(hasGround(terrain) ? 'route.noRoad' : 'route.noTerrain', { from: lost.from, to: lost.to })}`)];
  const apart = legs.find(({ isElsewhere }) => isElsewhere);
  if (apart) return [note(`⚠ ${t('check.NO_ROAD_PATH.notLinked', { from: apart.from, to: apart.to })}`)];
  const straight = ({ points }) => Math.hypot(points.at(-1).x - points[0].x, points.at(-1).y - points[0].y);
  const round = legs.find(leg => leg.kind === 'road' && leg.points.length > 1 && leg.lengthM > DETOUR * Math.max(500, straight(leg)));
  const far = legs.filter(({ kind, offRoadM }) => kind === 'road' && offRoadM[1] >= NEAR_ROAD_M);
  const across = far.length > 0 && t('route.acrossCountry', { n: far.length, points: far.map(({ to }) => to).join(', '),
    distance: distanceText(Math.max(...far.map(({ offRoadM }) => offRoadM[1]))) });
  const detour = round && t('route.detour', { from: round.from, to: round.to, distance: distanceText(round.lengthM) });
  return [across, detour].filter(Boolean).map(text => note(`⚠ ${text}`));
}

// ---- the points

function pointsTable(app, group, legs) {
  const flies = group.category === 'plane' || group.category === 'helicopter', ground = group.category === 'vehicle';
  const middle = flies ? t('route.altitude', { unit: heightField().unit }) : ground ? t('route.pace') : '';
  const head = el('div', { class: 'mg-leg mg-leg-head' }, el('span', {}), el('span', {}), el('span', {}, middle),
    el('span', {}, speedField().unit),
    el('span', {}));
  return el('div', { class: 'mg-legs' }, head, ...group.route.map((point, index) =>
    pointRow(app, group, { point, index, leg: legs[index - 1], flies, ground })));
}

function pointRow(app, group, { point, index, leg, flies, ground }) {
  const chosen = app.session.selection.get().point === index;
  const set = (changes, label) => tryTo(app, 'set_waypoint', { groupId: group.id, index, ...changes }, label);
  const name = point.name || (index ? t('route.point', { index }) : t('route.start'));
  const ref = { kind: 'group', id: group.id, point: index };
  const tied = point.airbaseId !== null || point.padUnitId !== null;
  const fast = speedField(), high = heightField();
  const speed = numberCell({ label: t('route.speed', { name, unit: fast.unit }), name: `point.${index}.speed`,
    value: fast.shown(point.speedKmh), min: 1, max: fast.shown(USUAL[group.category].maxKmh), disabled: tied && !index,
    onChange: typed => set({ speedKmh: fast.kept(typed) }, 'op.speed') });
  const altitude = flies && numberCell({ label: t('route.altitudeOf', { name, unit: high.unit }), name: `point.${index}.alt`,
    value: high.shown(point.altM), min: 0, max: high.shown(MOST_ALTITUDE_M), disabled: tied,
    onChange: typed => set({ altM: high.kept(typed) }, 'op.altitude') });
  const pace = ground && paceList(point, index, set);
  return el('div', { class: 'mg-leg', 'aria-current': chosen ? 'true' : null },
    el('button', { type: 'button', class: 'mg-leg-number', name: `point.${index}`, 'aria-label': t('route.show', { name }), onclick: () => {
      app.session.selection.set(ref);
      app.session.show(ref);
    } }, String(index)),
    el('span', { class: 'mg-leg-name' }, el('span', {}, name), el('small', {}, toMgrs(point), leg && `, ${distanceText(leg.lengthM)}`)),
    altitude ? altitude.control : pace ? pace.element : el('span', {}),
    speed.control,
    index > 0 ? button({ label: t('route.remove', { name }), icon: 'close', iconOnly: true, quiet: true,
      onClick: () => act(app, 'delete_waypoint', { groupId: group.id, index }, 'op.deletePoint') }) : el('span', {}),
    flies && index > 0 && landingTick(app, group, point, index),
    altitude && altitude.reason, pace && pace.reason, speed.reason);
}

/** On a pad of its side, a helicopter may come down and take what it needs; it leaves again when other points follow. */
function landingTick(app, group, point, index) {
  const pad = padUnder(app.store.state, group, point);
  return pad && tick({ label: t('route.landOnPad', { pad: pad.name }), name: `point.${index}.land`, value: point.padUnitId !== null,
    onChange: on => (on ? landOn(app.session, group.id, index, pad.id)
      : act(app, 'set_waypoint', { groupId: group.id, index, type: 'turningPoint' }, 'op.landing')) || app.show(app.panel) });
}

/** A cell of the table: its label is its column, and the reason of a refusal takes a line under the row. */
function numberCell({ label, name, value, min, max, disabled, onChange }) {
  const control = el('input', { type: 'text', inputmode: 'numeric', name, 'aria-label': label, title: label, disabled,
    autocomplete: 'off' });
  control.value = value;
  const reason = refusable(control);
  control.addEventListener('change', () => {
    const typed = Number(control.value.trim().replace(',', '.'));
    const good = control.value.trim() && typed >= min && typed <= max;
    control.refuse(good ? onChange(typed) : t('kit.between', { min, max }));
  });
  return { control, reason };
}

function paceList(point, index, set) {
  const known = MARCH_FORMATIONS.includes(point.formation);
  const options = [...(known ? [] : [point.formation]), ...MARCH_FORMATIONS]
    .map(pace => el('option', { value: pace, selected: pace === point.formation },
    known || pace !== point.formation ? t(`pace.${pace.replace(' ', '')}`) : pace));
  const control = el('select', { name: `point.${index}.pace`, 'aria-label': t('route.paceOf', { index }),
    onchange: () => {
      const why = control.value === point.formation ? '' : set({ formation: control.value }, 'op.pace');
      if (why) control.value = point.formation;                // a choice goes back: only what is typed waits to be corrected
      control.refuse(why);
    } }, ...options), reason = refusable(control);
  return { element: el('span', { class: 'mg-field mg-leg-pace' }, control), reason };
}
