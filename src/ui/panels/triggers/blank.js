/** The choice that opens under a sentence when one of its blanks is touched, and the fields of its settings. */
import { distance } from '../../../core/geo.js';
import { isLife } from '../../../core/life.js';
import { groupById, groups, zones } from '../../../core/views.js';
import { el } from '../../dom.js';
import { language, t } from '../../i18n.js';
import { button, numberField, segmented, select, slider, textField } from '../../kit.js';
import { sideLabel } from '../../side.js';
import { objectiveOf, targetTitle } from '../../titles.js';
import { distanceText, heightField, wayField } from '../../units.js';
import { sideName } from '../../words.js';
import { toMgrs } from '../../rp.js';
import { groupTicks } from './settings.js';
import { pickBlank } from './spot.js';
import { choicesIn, fullName, recipeOf } from './words.js';
import { changeAll, listed } from './write.js';

const SIDES = ['red', 'blue', 'neutrals'], SIDES_THAT_FIGHT = ['red', 'blue'];
const MINUTE_S = 60;
const NOBODY = '';

/**
 * @param {import('../../app.js').App} app
 * @param {{ sentence: Object, field: string, blank: Object, set: (value: *) => string, done: () => void }} options  `blank`: its row of
 *   the table; `set` returns the reason of a refusal, or ''; `done`: one choice was all there was to do
 * @returns {HTMLElement}
 */
export function blankField(app, options) {
  return el('div', { class: 'mg-filling' }, ...fieldsOf(app, options));
}

/** The field of a setting, which has no blank. @returns {HTMLElement} */
export const settingField = (app, options) => fieldsOf(app, options)[0];

function fieldsOf(app, options) {
  const { field, blank, sentence } = options, label = t(`triggers.blank.${field}`), name = `trigger.${field}`;
  return FIELDS[blank.type](app, { ...options, label, name, value: sentence.values[field] });
}

/** For a choice that is made in one touch: it closes. */
const once = ({ set, done }) => value => {
  const why = set(value);
  if (!why) done();
  return why;
};

const inUnits = ({ unit, kept }, { label, name, value, blank: { min, max }, set }, step) => {
  const size = kept(1), shown = metres => Math.round(metres / size * 10) / 10;
  return numberField({ label, name, unit, value: shown(value), min: Math.max(.1, shown(min)), max: shown(max), step,
    onChange: typed => set(Math.round(kept(typed))) });
};

const FIELDS = {
  group: (app, options) => [groupList(app, options), onTheMap(app, options)],
  groups: (app, options) => [groupTicks(app, options)],
  point: (app, options) => [el('div', { class: 'mg-field' }, el('span', { class: 'mg-label' }, options.label),
    el('span', { class: 'mg-data' }, toMgrs(options.value))), onTheMap(app, options)],
  place: (app, options) => [thingList(app, options, placeOptions(app, options)), onTheMap(app, options)],
  target: (app, options) => [thingList(app, options, placeOptions(app, options)), onTheMap(app, options)],
  metres: (app, options) => [options.blank.shownIn === 'm' ? inUnits(heightField(), options, 50) : inUnits(wayField(), options, 1)],
  seconds(app, { label, name, value = null, set, blank: { shownIn, min, max, optional } }) {
    const size = shownIn === 's' ? 1 : MINUTE_S, shown = value === null ? null : Math.round(value / size * 10) / 10;
    return [numberField({ label, name, unit: shownIn, value: shown, step: shown >= 10 ? 5 : 1, min: Math.max(shownIn === 's' ? min : .1, 0),
      max: Math.floor(max / size), optional, onChange: typed => set(typed === null ? null : Math.max(min, Math.round(typed * size))) })];
  },
  percent: (app, { label, name, value, set, blank: { min, max } }) =>
    [slider({ label, name, value, min, max, says: percent => `${percent} %`, onChange: set })],
  number(app, { label, name, sentence, value = sentence.values.troops?.length, set, blank: { min, max, unit, counts } }) {
    const { troops, groups: all } = sentence.values;
    const bounds = counts ? { min, max: troops?.length ?? all, step: 1 } : { min, max, step: 10 };
    return [numberField({ label, name, value, unit, ...bounds, onChange: set })];
  },
  text(app, { label, name, value = '', set, blank: { optional } }) {
    const check = typed => (typed.trim() ? set(typed.trim()) : optional ? set(null) : t('triggers.needsText'));
    return [textField({ label, name, value, lines: 2, check, onChange: () => {} })];
  },
  choice: (app, { label, name, value, blank: { choices }, ...how }) => [el('span', { class: 'mg-label' }, label),
    el('div', { class: 'mg-chips', role: 'group', 'aria-label': label }, ...Object.entries(choices).map(([choice, names]) =>
      button({ label: names[language()], name: `${name}=${choice}`, pressed: choice === value, onClick: () => once(how)(choice) })))],
};

const thingList = (app, options, lines) => select({ label: options.label, name: options.name, search: true, options: lines,
  value: valueOf(options.value), onChange: picked => once(options)(refOf(picked, options.blank)) });

/** The groups, and before them what may be said instead of one: « un joueur », « un hélicoptère de notre camp ». */
function groupList(app, options) {
  const { sentence, field, done } = options, { fields } = recipeOf(sentence.recipe);
  const others = choicesIn(fields, field), chosen = others.find(([name]) => sentence.values[name])?.[0];
  if (!others.length) return thingList(app, options, groupOptions(app, options));
  const kinds = others.flatMap(([name, { choices }]) => Object.entries(choices).map(([choice, names]) => (
    { value: `${name}=${choice}`, label: names[language()] })));
  const none = Object.fromEntries(others.map(([name]) => [name, null]));
  const valuesOf = picked => (kinds.some(({ value }) => value === picked)
    ? { [field]: null, ...none, ...Object.fromEntries([picked.split('=')]) } : { [field]: refOf(picked, options.blank), ...none });
  const lines = groupOptions(app, options).flatMap(line => (line.value === NOBODY ? [line, ...kinds] : [line]));
  return select({ label: options.label, name: options.name, search: true, options: lines,
    value: chosen ? `${chosen}=${sentence.values[chosen]}` : valueOf(options.value),
    onChange: picked => once({ set: values => changeAll(app, sentence, values), done })(valuesOf(picked)) });
}

const onTheMap = (app, options) => button({ label: t('triggers.pick'), icon: 'map', name: `${options.name}.pick`,
  onClick: () => pickBlank(app, options) });

// ---- what a list offers: the closest to the objective first, side by side

const valueOf = value => (value === undefined ? NOBODY : typeof value === 'object' ? `${value.kind} ${value.id}` : `group ${value}`);

function refOf(picked, { type }) {
  const [kind, id] = picked.split(' ');
  if (picked === NOBODY) return null;
  return type === 'group' ? Number(id) : { kind, id: Number(id) };
}

/** « Section SA-8 (AD-02), 12 km ». */
function lineOf(group, middle) {
  const name = fullName(group);
  return { value: `group ${group.id}`, label: middle ? `${name}, ${distanceText(distance(group, middle))}` : name };
}

function bySide(state, wanted) {
  const middle = objectiveOf(state), away = group => (middle ? distance(group, middle) : 0);
  const all = groups(state).filter(wanted).sort((a, b) => away(a) - away(b));
  const linesOf = side => all.filter(group => group.side === side).map(group => lineOf(group, middle));
  return SIDES.map(side => ({ group: sideName(side), options: linesOf(side) })).filter(({ options }) => options.length);
}

/** A thing that is gone stands first, until another one is chosen. */
const withGone = (lines, value) => {
  const all = lines.flatMap(line => line.options ?? [line]);
  return all.some(line => line.value === valueOf(value)) ? lines : [{ value: valueOf(value), label: t('triggers.goneThing') }, ...lines];
};

/** Is a group on the side that faces that of the group of another blank? There is no fight between two forces of one side. */
function facesIt(state, { blank: { facing }, sentence }) {
  const side = facing && groupById(state, sentence.values[facing])?.side;
  return group => !side || (SIDES_THAT_FIGHT.includes(group.side) && group.side !== side);
}

function groupOptions({ store: { state } }, { blank, value, sentence }) {
  const { categories, none } = blank, isFoe = facesIt(state, { blank, sentence });
  const others = Object.entries(sentence.values).filter(([field, id]) => field.endsWith('Id') && id !== value).map(([, id]) => id);
  // what is there for the eye has nothing to do in a sentence, but where a file says it already
  const lines = bySide(state, group => categories.includes(group.category) && !others.includes(group.id)
    && (!isLife(group) || group.id === value) && (isFoe(group) || group.id === value));
  return withGone(none ? [{ value: NOBODY, label: none[language()] }, ...lines] : lines, value);
}

function placeOptions(app, { blank: { type }, value }) {
  const { state } = app.store, objective = objectiveOf(state), { targets } = state.meta, isPlace = type === 'place';
  // no condition of DCS sees a runway destroyed
  const marked = targets.filter(({ kind, zoneId }) => isPlace || (zoneId && kind !== 'runway'));
  const own = new Set([...listed(app).sentences.map(({ zoneId }) => zoneId), ...targets.map(({ zoneId }) => zoneId)]);
  const named = isPlace ? zones(state).filter(({ id, linkedTo }) => !own.has(id) && !linkedTo) : [];
  const objectiveValue = objective && valueOf(objective.ref);
  const lines = [
    ...(objective && (objective.ref.kind === 'group' || marked.some(({ id }) => id === objective.ref.id))
      ? [{ value: objectiveValue, label: t('triggers.objectiveNamed', { name: objective.title }) }] : []),
    ...bySide(state, group => !isLife(group) || value?.id === group.id)
      .map(({ group, options }) => ({ group, options: options.filter(line => line.value !== objectiveValue) })),
    { group: t('triggers.targets'), options: marked.map(target => ({ value: `target ${target.id}`, label: targetTitle(state, target) }))
      .filter(line => line.value !== objectiveValue) },
    { group: t('triggers.zones'), options: named.map(({ id, name }) => ({ value: `zone ${id}`, label: name })) },
  ].filter(({ options }) => !options || options.length);
  return withGone(lines, value);
}

/** Whose sentence it is: the messages, the menu and « a player » are those of that side. */
export const sideField = ({ sentence: { values }, set }) => segmented({ label: t('triggers.blank.side'), name: 'trigger.side',
  value: values.side, onChange: set, options: ['blue', 'red'].map(side => ({ value: side, label: sideLabel(side) })) });
