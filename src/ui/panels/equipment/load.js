/** What a flight carries: a loadout that is ready first, then the fuel, the flares and the rounds, and the stations one by one. */
import { defaultLoadout, fuelFor, loadoutsFor, loadoutsOf, stationsOf } from '../../../core/loadouts.js';
import { loadTables, typeInfo } from '../../../core/tables.js';
import { roleOf } from '../../../core/tasks.js';
import { clock } from '../../../core/views.js';
import { el } from '../../dom.js';
import { language, t } from '../../i18n.js';
import { button, note, numberField, section, slider } from '../../kit.js';
import { refusalText } from '../../refusals.js';
import { act, sayWarnings } from '../run.js';
import { kilos, loadsOf, massOf, readyMade, weaponsText } from './carried.js';
import { pylonFields } from './pylons.js';
import { LEAST_FUEL } from './copy.js';
import { aircraftOf, alike, scopeRow } from './scope.js';

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function loadSection(app, group) {
  return section({ id: 'group.load', title: t('flight.load'), open: false, summary: summaryOf(app, group),
    body: () => loadBody(app, group) });
}

const typeOf = ({ units }, { unitId }) => units.find(({ id }) => id === unitId).type;
const percent = share => `${Math.round(share * 100)} %`;

function summaryOf(app, group) {
  const loads = loadsOf(app, group), texts = [...new Set(loads.map(load => weaponsText(typeOf(group, load), load)))];
  const heavy = loads.some(load => isTooHeavy(massOf(typeOf(group, load), load)));
  const { fuelKg } = typeInfo(loadTables(), group.category, group.units[0].type) ?? {}, sameFuel = alike(loads.map(load => load.fuelKg));
  return [texts.length === 1 ? texts[0] : t('load.different', { n: texts.length }),
    fuelKg && sameFuel && t('load.fuel.short', { share: percent(loads[0].fuelKg / fuelKg) }),
    heavy && `⚠ ${t('load.heavy.short')}`].filter(Boolean).join(', ');
}

const isTooHeavy = mass => Boolean(mass && mass.massKg > mass.maxKg);

function loadBody(app, group) {
  const units = aircraftOf(app, group), [{ type }] = units, info = typeInfo(loadTables(), group.category, type);
  const ids = units.map(({ id }) => id), loads = loadsOf(app, group).filter(({ unitId }) => ids.includes(unitId));
  if (!info || units.some(unit => unit.type !== type)) return [scopeRow(app, group, 'load'), note(t(info ? 'load.mixed' : 'load.unknown'))];
  const [load] = loads.toSorted((a, b) => (massOf(type, b)?.massKg ?? 0) - (massOf(type, a)?.massKg ?? 0));
  const give = giver(app, ids), scale = massScale(type, load), same = alike(loads.map(({ pylons }) => pylons));
  return [scopeRow(app, group, 'load'), scale.element,
    ...readyFields(app, group, { type, info, load, same, give }),
    fuelField({ info, load, give, scale }), ...countFields({ type, info, load, give }),
    stationsOf(loadTables(), type) && pylonSection({ type, load, same, give })];
}

// ---- giving, and what is too heavy

/**
 * Gives something to the aircraft. What would be too heavy is refused with its two ways out, under the control that asked for it: the fuel
 * that would do, and taking off so all the same, as DCS lets it.
 * @returns {(input: Object, place: () => HTMLElement) => string} the reason of a refusal, or ''
 */
function giver({ store }, unitIds) {
  return function give(input, place) {
    const result = store.run('set_payload', { unitIds, ...input }, 'op.load');
    if (result.ok) {
      sayWarnings(input.evenIfTooHeavy ? [] : result.warnings);
      return '';
    }
    const { code, params } = result.error, at = place(), again = more => () => give({ ...input, ...more }, place);
    at.parentElement.querySelectorAll('.mg-ways-out').forEach(old => old.remove());
    if (code === 'TOO_HEAVY') {
      at.after(el('div', { class: 'mg-row mg-ways-out' },
        params.fuelShare !== null && button({ label: t('load.lessFuel', { share: percent(params.fuelShare) }), name: 'load.lessFuel',
          onClick: again({ fuelShare: params.fuelShare }) }),
        button({ label: t('load.anyway'), name: 'load.anyway', onClick: again({ evenIfTooHeavy: true }) })));
    }
    return refusalText(result.error);
  };
}

/** The mass at take-off beside the highest that the type can have; it follows what is being chosen. */
function massScale(type, load) {
  const bar = el('i', {}), text = el('p', { 'aria-live': 'polite' }), element = el('div', { class: 'mg-mass' }, el('div', {}, bar), text);
  const show = change => {
    const mass = massOf(type, { ...load, ...change });
    element.hidden = !mass;
    if (!mass) return;
    const left = mass.maxKg - mass.massKg;
    bar.style.width = `${Math.min(100, mass.massKg / mass.maxKg * 100)}%`;
    element.classList.toggle('mg-too-heavy', left < 0);
    text.replaceChildren(el('b', {}, t('load.mass', { mass: kilos(mass.massKg) })),
      t(left < 0 ? 'load.over' : 'load.left', { mass: kilos(Math.abs(left)), most: kilos(mass.maxKg) }));
  };
  show({});
  return { element, show };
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
      mass && `${isTooHeavy(mass) ? '⚠ ' : ''}${kilos(mass.massKg)}`].filter(Boolean).join(' · '), { loadout: one.id },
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

// ---- the fuel, and what is counted

function fuelField({ info, load, give, scale }) {
  const kg = share => fuelFor(info, share / 100);
  const element = slider({ label: t('load.fuel'), name: 'load.fuel', min: LEAST_FUEL * 100, max: 100, step: 1,
    value: Math.max(LEAST_FUEL * 100, Math.min(100, Math.round(load.fuelKg / info.fuelKg * 100))),
    says: share => `${share} %, ${kilos(kg(share))}`, onSlide: share => scale.show({ fuelKg: kg(share) }),
    onChange: share => give({ fuelShare: share / 100 }, () => element) });
  return element;
}

function countFields({ type, info, load, give }) {
  const count = (name, max, unit) => {
    const element = numberField({ label: t(`load.${name}`), name: `load.${name}`, value: Math.round(load[name === 'gun' ? 'gunPct' : name]),
      min: 0, max, bare: true, unit, onChange: value => give({ [name]: value }, () => element) });
    return element;
  };
  const room = loadTables().pylons.types[type], [most = 0, perFlare, perChaff] = room?.decoys ?? [];
  const fields = [(info.flare > 0 || load.flare > 0) && count('flare', perFlare ? Math.floor(most / perFlare) : info.flare),
    (info.chaff > 0 || load.chaff > 0) && count('chaff', perChaff ? Math.floor(most / perChaff) : info.chaff),
    room?.roundsKg > 0 && count('gun', 100, '%')].filter(Boolean);
  return fields.length ? [el('div', { class: 'mg-three' }, ...fields)] : [];
}

function pylonSection({ type, load, same, give }) {
  const all = stationsOf(loadTables(), type).length;
  return section({ id: 'group.load.pylons', title: t('load.pylons'), open: false,
    summary: same ? t('load.pylons.used', { used: Object.keys(load.pylons).length, all }) : '',
    body: () => (same ? pylonFields({ type, load, give }) : [note(t('load.pylons.different'))]) });
}
