/** The units of a group: how many, how they stand, and each of them alone. */
import { AI_SKILLS } from '../../core/ops/define.js';
import { deckOrder } from '../../core/deck-order.js';
import { LAYOUT_NAMES, MIN_SPACING_M, USUAL_SPACING_M, placesOf } from '../../core/layout.js';
import { USUAL_SHIP_SPACING_M } from '../../core/ships.js';
import { countryHas, loadTables, vehicleTypes } from '../../core/tables.js';
import { groupOfUnit, groups } from '../../core/views.js';
import { remove } from '../actions.js';
import { copyAllButton, inSight } from './equipment/scope.js';
import { act, sayWarnings, tryTo } from './run.js';
import { el } from '../dom.js';
import { stepBack } from '../held.js';
import { t } from '../i18n.js';
import { canTurn, turnInput } from '../map/handles.js';
import { button, dial, note, numberField, section, select } from '../kit.js';
import { offerBase } from './equipment/start.js';
import { isSiteLocked, refsTogether } from '../sets.js';
import { groupOfRef } from '../titles.js';
import { typeName } from '../names.js';
import { heightField } from '../units.js';
import { buildingCategories, unitCategories } from '../sorts.js';

const SHOWN = 24;
const MOST_SPACING_M = { vehicle: 500, ship: 10000 };
const SVG = 'http://www.w3.org/2000/svg';
const FAMILIES = ['tank', 'carrier', 'infantry', 'artillery', 'aaa', 'sam', 'radar', 'command', 'truck', 'civilian', 'building',
  'train', 'other'];
const SHIPS = ['aircraftCarrier', 'amphibious', 'cruiser', 'destroyer', 'frigate', 'corvette', 'patrol', 'submarine',
  'auxiliary', 'merchant'];
const canGrow = category => category === 'vehicle' || category === 'ship';

// ---- how they stand

/** @param {import('../app.js').App} app @param {import('../../core/views.js').GroupView} group */
export function formationSection(app, group) {
  const { formation = null, spacingM = group.category === 'ship' ? USUAL_SHIP_SPACING_M : USUAL_SPACING_M } = group.meta ?? {},
    length = heightField();
  const arrange = changes => tryTo(app, 'arrange_units', { groupId: group.id, layout: formation ?? 'column', spacingM, ...changes },
    'op.arrange');
  const names = el('div', { class: 'mg-layouts', role: 'group', 'aria-label': t('formation.title') }, ...LAYOUT_NAMES.map(layout =>
    el('button', { type: 'button', name: `layout.${layout}`, 'aria-pressed': String(layout === formation),
      onclick: () => act(app, 'arrange_units', { groupId: group.id, layout, spacingM }, 'op.arrange') }, picture(layout),
    el('small', {}, t(`layout.${layout}`)))));
  return section({ id: 'group.formation', title: t('formation.title'), open: false,
    summary: formation ? t(`layout.${formation}`) : t('formation.free'), body: [names,
      el('div', { class: 'mg-two' },
        numberField({ label: t('formation.spacing', { unit: length.unit }), name: 'group.spacing', bare: true,
          value: length.shown(spacingM), min: Math.ceil(length.shown(MIN_SPACING_M)), max: length.shown(MOST_SPACING_M[group.category]),
          onChange: typed => arrange({ spacingM: Math.max(MIN_SPACING_M, length.kept(typed)) }) }),
        canTurn(group) && headingField(app, group, { kind: 'group', id: group.id }, t('formation.heading'))),
      note(t(helpOf(group)))] });
}

/** On a route, DCS turns the group along the road; a group of ships takes its route along when it is turned. */
function helpOf(group) {
  if (!canTurn(group)) return 'formation.onRoute';
  return group.category === 'ship' && group.route.length > 1 ? 'formation.onRoute.ship' : 'formation.help';
}

/** Four units laid out, seen from above, the front at the top. */
function picture(layout) {
  const places = placesOf(layout, 4, { x: 0, y: 0 }, 0, 11),
    middle = axis => (Math.max(...places.map(p => p[axis])) + Math.min(...places.map(p => p[axis]))) / 2;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-24 -24 48 48');
  svg.setAttribute('aria-hidden', 'true');
  for (const { x, y } of places) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', `M${y - middle('y')} ${middle('x') - x - 5}l4 9h-8z`);
    svg.append(path);
  }
  return svg;
}

const isStuck = (state, ref) => isSiteLocked(state, groupOfRef(state, ref).id);

/** A heading, as a number and as an arrow to turn. The map follows the arrow; letting go is one step of undo. A set turns as one. */
export function headingField(app, { headingDeg }, ref, label) {
  const refs = refsTogether(app.session, ref), input = deg => turnInput(app.store.state, refs, deg);
  if (isStuck(app.store.state, ref)) return note(t('lock.stays'));
  let gesture = null, last = null;
  const number = numberField({ label, name: `${ref.kind}.heading`, bare: true, value: Math.round(headingDeg) % 360, min: 0,
    max: 359, unit: '°',
    onChange: deg => tryTo(app, 'rotate_objects', input(deg), 'op.turn') });
  const arrow = dial({ label: t('heading.turn'), name: `${ref.kind}.dial`, value: headingDeg,
    onTurn: deg => {
      gesture ??= app.session.gesture('op.turn');
      const result = gesture.update('rotate_objects', input(deg));
      if (result.ok) last = result;
      number.querySelector('input').value = deg;
    },
    onChange: deg => {
      if (gesture) {
        gesture.commit();
        sayWarnings([], last?.unusual);
      } else act(app, 'rotate_objects', input(deg), 'op.turn');
      gesture = last = null;
    } });
  return el('div', { class: 'mg-heading-field' }, number, arrow);
}

// ---- the units

/** The units, in a list; the one that is in hand is open in its place, with its settings. */
export function unitsSection(app, group) {
  const { units, category } = group, chosen = app.session.selection.get(), unit = chosen.kind === 'unit' ? chosen.id : null;
  const shown = units.filter(({ id }, index) => index < SHOWN || id === unit), more = units.length - shown.length;
  const grows = canGrow(category);
  const line = one => el('button', { type: 'button', name: `unit.${one.id}`, 'aria-expanded': String(one.id === unit),
    onclick: () => (one.id === unit ? app.session.selection.set(stepBack(app.session)) : chooseUnit(app, one)) },
  el('b', {}, String(units.indexOf(one) + 1)), el('span', {}, typeName(loadTables(), category, one.type)),
  el('small', {}, `${Math.round(one.headingDeg) % 360}°`));
  const list = el('div', { class: 'mg-units' }, ...shown.flatMap(one => [line(one),
    one.id === unit && el('div', { class: 'mg-unit-open' }, ...unitSettings(app, group, one))].filter(Boolean)));
  bringIntoSight(list, unit);
  // a unit that is in hand is in sight even when the user keeps this section folded
  return section({ id: unit ? 'group.unit' : 'group.units', title: t('units.title'), summary: String(units.length), body: [
    grows && counter(app, group), list, more > 0 && note(t('units.more', { n: more })), grows && adder(app, group),
    note(t('units.help'))].filter(Boolean) });
}


/** The unit that has just been chosen, on the map perhaps, comes into sight with its settings; later the panel stays where it is. */
function bringIntoSight(list, unit) {
  if (unit !== null && unit !== inSight.unit) {
    requestAnimationFrame(() => ['.mg-unit-open', '[aria-expanded=true]'].forEach(part =>
      list.querySelector(part)?.scrollIntoView({ block: 'nearest' })));
  }
  inSight.unit = unit;
}

function chooseUnit({ session }, { id }) {
  session.selection.set({ kind: 'unit', id });
  session.show({ kind: 'unit', id });
}

/** One more, of the last type, in its place in the formation; one less, the last. */
function counter(app, group) {
  const { units } = group;
  return numberField({ label: t('units.count'), name: 'group.count', value: units.length, min: 1, max: 99, onChange: wanted => {
    if (wanted < units.length) {
      const refs = units.slice(wanted).map(({ id }) => ({ kind: 'unit', id }));
      return tryTo(app, 'delete_objects', { refs }, 'op.removeUnit');
    }
    const operations = Array.from({ length: wanted - units.length }, () => ({ op: 'add_unit', input: { groupId: group.id } }));
    return tryTo(app, 'apply_batch', { label: 'op.addUnit', operations }, 'op.addUnit');
  } });
}

/** Another type can be put after the others. */
function adder(app, group) {
  const last = group.units.at(-1).type;
  let type = last;
  const list = select({ label: t('units.type'), hideLabel: true, value: last, name: 'units.type', search: true,
    options: typesFor(group, last), categories: unitCategories(),
    onChange: value => { type = value; } });
  return el('div', { class: 'mg-adder' }, list, button({ label: t('units.add'), icon: 'plus', name: 'units.add', onClick: () =>
    list.refuse(tryTo(app, 'add_unit', { groupId: group.id, type }, 'op.addUnit')) }));
}

const typesFor = ({ category, country }, current) => (category === 'ship' ? shipOptions : vehicleOptions)(country, current);

/** The ships of a country, from the biggest to the smallest. */
function shipOptions(country, current) {
  const tables = loadTables(), { types } = tables.ships, line = type => ({ value: type, label: typeName(tables, 'ship', type) });
  const theirs = Object.keys(types).filter(type => type === current || countryHas(tables, country, 'ship', type));
  const options = SHIPS.map(family => ({ group: t(`family.${family}`),
    options: theirs.filter(type => types[type].family === family).map(line).sort((a, b) => a.label.localeCompare(b.label)) }));
  return [...(current in types ? [] : [line(current)]), ...options.filter(({ options: some }) => some.length)];
}

/** The vehicles of a country that every DCS has, by family, by the name that the user reads. */
export function vehicleOptions(country, current) {
  const tables = loadTables(), byFamily = new Map(FAMILIES.map(family => [family, []])), everyone = vehicleTypes(tables);
  const isHere = type => type in everyone && countryHas(tables, country, 'vehicle', type);
  for (const [type, { family }] of Object.entries(tables.vehicles.types)) {
    if (type === current || isHere(type)) (byFamily.get(family) ?? byFamily.get('other')).push(type);
  }
  const line = type => ({ value: type, label: typeName(tables, 'vehicle', type) });
  const options = [...byFamily].filter(([, types]) => types.length).map(([family, types]) =>
    ({ group: t(`family.${family}`), options: types.map(line).sort((a, b) => a.label.localeCompare(b.label)) }));
  return current in tables.vehicles.types ? options : [line(current), ...options];
}

function staticOptions(current) {
  const tables = loadTables(), { types } = tables.statics, line = type => ({ value: type, label: typeName(tables, 'static', type) });
  const all = Object.keys(types).map(line).sort((a, b) => a.label.localeCompare(b.label));
  return current in types ? all : [line(current), ...all];
}

/** The stand of an aircraft; on a ship, where it is expected. */
function standNote(app, group, unit) {
  const { padUnitId } = group.route[0] ?? {};
  const ship = padUnitId && groupOfUnit(app.store.state, padUnitId);
  if (ship?.category !== 'ship') return unit.stand && note(t('units.stand', { stand: unit.stand }));
  const order = deckOrder(groups(app.store.state), ship.units.find(({ id }) => id === padUnitId), loadTables());
  const { place, isUnverified } = order.find(one => one.unit.id === unit.id) ?? {};
  if (place) return note(t('units.deck', { stand: place.spot }));
  return isUnverified && note(t('units.deck.unverified'));
}

function unitSettings(app, group, unit) {
  const { category, units } = group, ref = { kind: 'unit', id: unit.id };
  const set = (changes, label) => tryTo(app, 'set_unit', { unitId: unit.id, ...changes }, label, error => offerBase(app, error));
  const options = canGrow(category) ? typesFor(group, unit.type) : category === 'static'
    ? staticOptions(unit.type) : null;
  const flies = category === 'plane' || category === 'helicopter';
  return [
    options && select({ label: t('units.type'), value: unit.type, name: 'unit.type', search: true, options,
      categories: category === 'static' ? buildingCategories() : unitCategories(), onChange: type => set({ type }, 'op.type') }),
    !flies && canTurn(group, true) && headingField(app, unit, ref, t('units.heading')),
    category === 'vehicle' && skillList(unit, skill => set({ skill }, 'op.skill')),
    flies && standNote(app, group, unit),
    flies && units.length > 1 && copyAllButton(app, group, unit),
    units.length > 1 && button({ label: t('units.remove'), icon: 'trash', onClick: () => remove(app.session, ref) }),
  ].filter(Boolean);
}

/** The levels of the crews of DCS. */
export function skillList({ skill }, onChange) {
  const options = [...new Set([...AI_SKILLS, skill].filter(Boolean))].map(value => ({ value, label: t(`skill.${value}`) }));
  return select({ label: t('units.skill'), value: skill ?? 'Average', name: 'unit.skill', options, onChange });
}
