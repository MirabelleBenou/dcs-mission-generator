/** What a flight carries, on its sheet: the aircraft with its weapons, which opens the window of its loadout, then what is ready. */
import { defaultLoadout, fuelFor, loadoutsFor, loadoutsOf } from '../../../core/loadouts.js';
import { loadTables, typeInfo } from '../../../core/tables.js';
import { roleOf } from '../../../core/tasks.js';
import { clock } from '../../../core/views.js';
import { el } from '../../dom.js';
import { language, t } from '../../i18n.js';
import { note, section } from '../../kit.js';
import { act } from '../run.js';
import { kilos, loadsOf, massOf, notAboardText, readyMade, weaponsText } from './carried.js';
import { frontView } from './craft.js';
import { countFields, fuelField, giver, isTooHeavy, massScale, percent } from './load_fields.js';
import { openLoad } from './load_window.js';
import { aircraftOf, alike, scopeRow } from './scope.js';
import { viewOf } from './views.js';

const typeOf = ({ units }, { unitId }) => units.find(({ id }) => id === unitId).type;

/**
 * « Emport… »: the aircraft in small, with what it carries, and the words for it. Null for a type that no table knows, or for several.
 * @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group
 */
export function loadCard(app, group) {
  const units = aircraftOf(app, group), [{ type }] = units, ids = units.map(({ id }) => id);
  if (!typeInfo(loadTables(), group.category, type) || units.some(unit => unit.type !== type)) return null;
  const loads = loadsOf(app, group).filter(({ unitId }) => ids.includes(unitId)),
    texts = [...new Set(loads.map(load => weaponsText(type, load)))];
  const [heaviest] = loads.map(load => massOf(type, load)).toSorted((a, b) => (b?.massKg ?? 0) - (a?.massKg ?? 0)), view = viewOf(type);
  return el('button', { type: 'button', class: 'mg-load-card', name: 'load.open', onclick: () => openLoad(app, group) },
    view && frontView(view, loads[0].pylons).element,
    el('span', {}, el('b', {}, t('load.open')), el('span', {}, texts.length === 1 ? texts[0] : t('load.different', { n: texts.length })),
      heaviest && el('small', {}, `${isTooHeavy(heaviest) ? '⚠ ' : ''}${t('load.mass', { mass: kilos(heaviest.massKg) })}`)));
}

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function loadSection(app, group) {
  return section({ id: 'group.load', title: t('load.quick'), open: false, summary: summaryOf(app, group),
    body: () => loadBody(app, group) });
}

function summaryOf(app, group) {
  const loads = loadsOf(app, group), heavy = loads.some(load => isTooHeavy(massOf(typeOf(group, load), load)));
  const { fuelKg } = typeInfo(loadTables(), group.category, group.units[0].type) ?? {}, sameFuel = alike(loads.map(load => load.fuelKg));
  return [fuelKg && sameFuel && t('load.fuel.short', { share: percent(loads[0].fuelKg / fuelKg) }),
    heavy && `⚠ ${t('load.heavy.short')}`].filter(Boolean).join(', ');
}

function loadBody(app, group) {
  const units = aircraftOf(app, group), [{ type }] = units, info = typeInfo(loadTables(), group.category, type);
  const ids = units.map(({ id }) => id), loads = loadsOf(app, group).filter(({ unitId }) => ids.includes(unitId));
  if (!info || units.some(unit => unit.type !== type)) return [scopeRow(app, group, 'load'), note(t(info ? 'load.mixed' : 'load.unknown'))];
  const [load] = loads.toSorted((a, b) => (massOf(type, b)?.massKg ?? 0) - (massOf(type, a)?.massKg ?? 0));
  const give = giver(app, ids), scale = massScale(type, load), same = alike(loads.map(({ pylons }) => pylons));
  return [scopeRow(app, group, 'load'), scale.element,
    ...readyFields(app, group, { type, info, load, same, give }),
    fuelField({ info, load, give, scale }), ...countFields({ type, info, load, give })];
}

// ---- a loadout that is ready

/** Those for the role of the flight and for the year come first; the others are one touch away. */
function readyFields(app, group, { type, info, load, same, give }) {
  const all = loadoutsOf(loadTables(), type), now = same ? readyMade(type, load) : null;
  const year = Number(clock(app.store.state).date.slice(0, 4)), suited = loadoutsFor(loadTables(), type, roleOf(group.task));
  const reason = el('p', { class: 'mg-refusal', role: 'alert', hidden: true });
  const take = input => {
    const why = give(input, () => reason);
    reason.textContent = why;
    reason.hidden = !why;
  };
  const line = (name, small, input, pressed, key) => el('button', { type: 'button', class: 'mg-choice', name: `load.${key}`,
    'aria-pressed': String(pressed), onclick: () => take(input) }, el('span', {}, name), el('small', {}, small));
  const ready = one => {
    const mass = massOf(type, { ...load, pylons: one.pylons, fuelKg: fuelFor(info, one.fuelShare) });
    return line(one.name[language()], [one.roles.map(name => t(`load.role.${name}`)).join(', '),
      one.from > year ? t('load.from', { year: String(one.from) }) : null,
      mass && `${isTooHeavy(mass) ? '⚠ ' : ''}${kilos(mass.massKg)}`, notAboardText(one)].filter(Boolean).join(' · '), { loadout: one.id },
        one === now, one.id);
  };
  const fits = one => one === now || (one.from <= year && suited.includes(one)), first = all.filter(fits).toReversed();
  const others = all.filter(one => !fits(one)), shown = first.length ? first : others;
  const empty = line(t('flight.unarmed'), t('load.unarmed.text'), { pylons: {} }, same && !Object.keys(load.pylons).length, 'none');
  return [el('div', { class: 'mg-choices', role: 'group', 'aria-label': t('load.ready') }, ...shown.map(ready), !others.length && empty),
    reason,
    !all.length && note(t('load.none')),
    first.length > 0 && others.length > 0 && section({ id: 'group.load.others', title: t('load.others'), open: false,
      summary: String(others.length + 1), body: () => [el('div', { class: 'mg-choices' }, ...others.map(ready), empty)] })];
}

/**
 * A button that gives the loadout of the role to a flight that still has that of another one, or no weapon; null when it has what it needs.
 * What somebody chose station by station is left alone.
 */
export function loadForRole(app, group) {
  const tables = loadTables(), [{ type }] = group.units, role = roleOf(group.task), suited = loadoutsFor(tables, type, role);
  const left = load => !Object.keys(load.pylons).length || (readyMade(type, load) && !suited.includes(readyMade(type, load)));
  if (!suited.length || group.units.some(unit => unit.type !== type) || !loadsOf(app, group).every(left)) return null;
  const one = defaultLoadout(tables, type, role, Number(clock(app.store.state).date.slice(0, 4)));
  return el('div', { class: 'mg-choices' }, el('button', { type: 'button', class: 'mg-choice', name: 'flight.loadForRole',
    onclick: () => act(app, 'set_payload', { groupId: group.id, loadout: one.id }, 'op.load') },
  el('span', {}, t('flight.loadForRole')), el('small', {}, one.name[language()])));
}
