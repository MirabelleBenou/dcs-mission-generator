/** The settings of a task, one brick for each of its params. The core refuses what does not go together, under the field that asked. */
import { TARGET_KINDS } from '../../../core/contacts.js';
import { taskParams } from '../../../core/ops/jobs.js';
import { groupById, groupOfUnit, groups, tasksAt } from '../../../core/views.js';
import { weaponKindsFor } from '../../../core/weapons.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, field, segmented, select, textField, tick } from '../../kit.js';
import { toMgrs } from '../../rp.js';
import { groupTitle } from '../../titles.js';
import { heightField, speedField, wayField } from '../../units.js';
import { pickTarget } from './target.js';
import { airbaseName, pointName, unitName } from './words.js';

/**
 * A number that may be left out: an empty field says that DCS decides.
 * @param {{ label: string, name: string, value?: number, unit?: string, min?: number, max?: number, placeholder?: string,
 *   onChange: (value: number | undefined) => string|void }} options
 */
export function optionalNumber({ label, name, value, unit, min = 0, max = Infinity, placeholder = t('task.auto.short'), onChange }) {
  const control = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', name, class: 'mg-number',
    placeholder });
  control.value = value === undefined || value === null ? '' : String(value);
  const element = field({ label, control, around: el('div', { class: 'mg-stepper' }, control,
    unit && el('span', { class: 'mg-unit' }, unit)) });
  control.addEventListener('change', () => {
    const typed = control.value.trim().replace(',', '.'), next = typed === '' ? undefined : Number(typed);
    if (next === undefined || (next >= min && next <= max)) element.refuse(onChange(next) || '');
    else element.refuse(max === Infinity ? t('kit.atLeast', { min }) : t('kit.between', { min, max }));
  });
  return element;
}

/** A measure in the units of the user, left out when the field is empty. */
const measure = ({ unit, shown, kept }, { value, min = 0, max, ...options }) => optionalNumber({ ...options, unit,
  value: value === undefined ? undefined : shown(value), min: Math.ceil(shown(min)), max: max && Math.floor(shown(max)),
  onChange: typed => options.onChange(typed === undefined ? undefined : kept(typed)) });

/**
 * @param {import('../../app.js').App} app
 * @param {import('../../../core/views.js').GroupView} group
 * @param {{ entry: Object, index: number, change: (params: Object) => string }} parts  `change` writes the task again with these params
 * @returns {HTMLElement[]}
 */
export function paramFields(app, group, { entry, index, change }) {
  const { task, params } = entry, { properties } = taskParams()[task], names = Object.keys(properties).filter(name => FIELDS[name]);
  const fields = names.map(name => FIELDS[name]({ app, group, task, index, params, value: params[name], limits: properties[name],
    label: t(`task.${name}`), name: `task.${name}`,
    // the end that was chosen is a point of the route of the one that was followed
    set: value => change({ [name]: value, ...(name === 'targetId' && { untilIndex: undefined }) }) })).filter(Boolean);
  const [wide, narrow] = [true, false].map(wanted => fields.filter(element => element.matches('.mg-wide') === wanted));
  return [...wide, narrow.length > 0 && el('div', { class: 'mg-two' }, ...narrow)].filter(Boolean);
}

const wide = element => {
  element.classList.add('mg-wide');
  return element;
};

/** « Prendre sur la carte », beside what is taken now. */
const onMap = ({ app, task, set }, param) => button({ label: t('task.onMap'), icon: 'target', name: 'task.onMap',
  onClick: () => pickTarget(app, task, param, set) });

/** A target that is said by a sentence, and shown on the map. */
const shownOnMap = (parts, param, words) =>
  wide(el('div', { class: 'mg-target' }, el('p', {}, el('span', { class: 'mg-label' }, parts.label),
  words), onMap(parts, param)));

/** The groups that a task can be about: those of the other side to attack, those of ours to go with. */
function groupList(parts) {
  const { app, group, task, value, set, label, name } = parts, friends = ['escort', 'follow'].includes(task);
  const goes = group.category === 'helicopter' ? ['helicopter', 'vehicle', 'ship'] : ['plane'];
  const fits = one => (friends ? one.side === group.side && one.id !== group.id && goes.includes(one.category)
    : one.side !== group.side && one.category !== 'static');
  const all = groups(app.store.state).filter(one => fits(one) || one.id === value);
  const options = all.map(one => ({ value: String(one.id), label: groupTitle(one) === one.name ? one.name
    : `${groupTitle(one)}, ${one.name}` }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const gone = all.some(({ id }) => id === value) ? [] : [{ value: String(value), label: t('task.gone') }];
  return wide(el('div', { class: 'mg-target' }, select({ label, name, search: true, value: String(value), options: [...gone, ...options],
    onChange: id => set(Number(id)) }), onMap(parts, 'targetId')));
}

/** What a task aims at decides the weapons that it can use. */
function againstWhat({ app: { store: { state } }, task, params }) {
  if (task === 'bombRunway') return 'runway';
  const group = params.targetId !== undefined ? groupById(state, params.targetId) : params.unitId !== undefined
    ? groupOfUnit(state, params.unitId) : null;
  return group?.category ?? 'point';
}

const chips = ({ label, value = [], set }) => wide(el('div', { class: 'mg-field', role: 'group', 'aria-label': label },
  el('span', { class: 'mg-label' }, label), el('div', { class: 'mg-chips' }, ...TARGET_KINDS.map(kind => {
    const on = value.includes(kind);
    return button({ label: t(`contact.${kind}`), name: `task.targets.${kind}`, pressed: on, onClick: () => {
      const next = on ? value.filter(one => one !== kind) : [...value, kind];
      if (next.length) set(next);
    } });
  }))));

/** The point of the route of the others where an escort leaves them; most go to the end. */
function asFarAs({ app, params, value, set, label, name }) {
  const others = groupById(app.store.state, params.targetId), last = (others?.route.length ?? 0) - 1;
  if (last < 2) return null;
  const end = value === undefined || value >= last;
  return wide(select({ label, name, value: end ? '' : String(value), onChange: next => set(next ? Number(next) : undefined),
    options: [{ value: '', label: t('task.untilIndex.end') },
      ...others.route.slice(1, -1).map((_, i) => ({ value: String(i + 1), label: pointName(others, i + 1) }))] }));
}

/** Behind, above and to the right of the one that is followed. */
function beside({ label, value = [-500, 0, 200], set }) {
  const [behind, above, right] = value, unit = heightField(), put = place => changed =>
    set(value.with(place, place ? changed ?? 0 : -(changed ?? 0)));
  const one = (name, metres, place) => measure(unit, { label: t(`task.offset.${name}`), name: `task.offset.${name}`,
    value: metres, min: -40000,
    max: 40000, onChange: put(place) });
  return wide(el('div', { class: 'mg-beside', role: 'group', 'aria-label': label }, el('span', { class: 'mg-label' }, label),
    el('div', { class: 'mg-three' }, one('behind', -behind, 0), one('right', right, 2), one('above', above, 1))));
}

const minutes = ({ label, name, value, set }) => optionalNumber({ label, name, unit: 'min', min: .1,
  value: value === undefined ? undefined : Math.round(value / 6) / 10,
  onChange: typed => set(typed === undefined ? undefined : Math.max(1, Math.round(typed * 60))) });

const plain = ({ label, name, value, set, limits }, unit) =>
  optionalNumber({ label, name, unit, value, min: limits.minimum, max: limits.maximum,
  onChange: set });

/** By the name of the param. One that has none here keeps its value: it is written again as it was. */
const FIELDS = {
  targetId: groupList,
  unitId: parts => shownOnMap(parts, 'unitId', unitName(parts.app.store.state, parts.value)),
  pos: parts => shownOnMap(parts, 'pos', parts.value ? toMgrs(parts.value) : t('task.here')),
  airbaseId: parts => shownOnMap(parts, 'airbaseId', airbaseName(parts.app.store.state, parts.value)),
  groupIds({ app: { store: { state } }, group, value, set, label }) {
    const waits = one => one.route.some((_, i) => tasksAt(state, one.id, i).some(({ task }) => task === 'waitForTransport'));
    const troops = groups(state).filter(one => value.includes(one.id)
      || (one.side === group.side && one.category === 'vehicle' && waits(one)));
    return wide(el('div', { class: 'mg-field', role: 'group', 'aria-label': label }, el('span', { class: 'mg-label' }, label),
      ...troops.map(one => tick({ label: groupTitle(one), name: `task.troops.${one.id}`, value: value.includes(one.id),
        onChange: on => { set(on ? [...value, one.id] : value.filter(id => id !== one.id)); } }))));
  },
  weapon({ group, value, set, label, name, ...parts }) {
    const kinds = weaponKindsFor(againstWhat(parts), group.task), strange = kinds.includes(value) || value === undefined ? []
      : [String(value)];
    return select({ label, name, value: String(value ?? 'auto'), onChange: set,
      options: [...strange, ...kinds].map(kind =>
        ({ value: kind, label: strange.includes(kind) ? t('task.weapon.kept') : t(`task.weapon.${kind}`) })) });
  },
  fromDeg: parts => optionalNumber({ ...parts, unit: '°', max: 359, onChange: parts.set,
    value: parts.value === undefined ? undefined : Math.round(parts.value) % 360 }),
  altM: parts => (parts.task !== 'orbit' && parts.group.category !== 'plane' ? null
    : measure(heightField(), { ...parts, max: 30000, onChange: parts.set })),
  speedKmh: parts => measure(speedField(), { ...parts, min: 1, max: 3000, onChange: parts.set }),
  groupAttack: ({ label, name, value, set }) => wide(tick({ label, name, value: value === true, onChange: on => { set(on); } })),
  pattern: ({ label, name, value, set }) => wide(segmented({ label, name, value, onChange: set, options: ['circle', 'raceTrack']
    .map(one => ({ value: one, label: t(`task.pattern.${one}`) })) })),
  engageWithinKm: parts => kilometres(parts),
  maxDistanceKm: parts => kilometres(parts),
  targets: chips,
  untilIndex: asFarAs,
  offsetM: beside,
  durationS: minutes,
  radiusM: parts => (parts.task === 'engageInZone'
    ? measure(wayField(), { ...parts, min: 1000, max: parts.limits.maximum, onChange: parts.set })
    : measure(heightField(), { ...parts, min: parts.limits.minimum, max: parts.limits.maximum, onChange: parts.set })),
  rounds: parts => plain(parts),
  laserCode: parts => plain(parts),
  mhz: parts => plain(parts, 'MHz'),
  modulation: ({ label, name, value, set }) => segmented({ label, name, value: value ?? 'AM', onChange: set,
    options: ['AM', 'FM'].map(one => ({ value: one, label: one })) }),
  channel: parts => plain(parts),
  band: ({ label, name, value, set }) => segmented({ label, name, value, onChange: set,
    options: ['X', 'Y'].map(one => ({ value: one, label: one })) }),
  callsign: ({ label, name, value, set }) => textField({ label, name, value: value ?? '', check: typed => set(typed.trim() || undefined),
    onChange: () => {} }),
  toIndex: ({ group, index, label, name, value, set }) =>
    wide(select({ label, name, value: String(value), onChange: next => set(Number(next)),
    options: group.route.map((_, i) => ({ value: String(i), label: pointName(group, i) })).filter((_, i) => i !== index) })),
  lua: ({ label, name, value, set }) => wide(textField({ label, name, value, lines: 5, check: typed => (typed.trim() ? set(typed)
    : t('task.lua.empty')), onChange: () => {} })),
};

const kilometres = ({ value, set, limits, ...parts }) => measure(wayField(), { ...parts, value: value && value * 1000,
  min: limits.minimum * 1000, max: limits.maximum * 1000, onChange: metres => set(metres === undefined ? undefined : metres / 1000) });
