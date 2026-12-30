/** What the sheet of a flight and the window of its loadout both have: how something is given, the mass, the fuel, the counts. */
import { fuelFor } from '../../../core/loadouts.js';
import { loadTables } from '../../../core/tables.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, numberField, slider } from '../../kit.js';
import { refusalText } from '../../refusals.js';
import { sayWarnings } from '../run.js';
import { kilos, massOf } from './carried.js';
import { LEAST_FUEL } from './copy.js';

export const percent = share => `${Math.round(share * 100)} %`;
export const isTooHeavy = mass => Boolean(mass && mass.massKg > mass.maxKg);

// ---- giving, and what is too heavy

/**
 * Gives something to the aircraft. What would be too heavy is refused with its two ways out, under the control that asked for it: the fuel
 * that would do, and taking off so all the same, as DCS lets it.
 * @returns {(input: Object, place: () => HTMLElement) => string} the reason of a refusal, or ''
 */
export function giver({ store }, unitIds) {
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
export function massScale(type, load) {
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

// ---- the fuel, and what is counted

export function fuelField({ info, load, give, scale }) {
  const kg = share => fuelFor(info, share / 100);
  const element = slider({ label: t('load.fuel'), name: 'load.fuel', min: LEAST_FUEL * 100, max: 100, step: 1,
    value: Math.max(LEAST_FUEL * 100, Math.min(100, Math.round(load.fuelKg / info.fuelKg * 100))),
    says: share => `${share} %, ${kilos(kg(share))}`, onSlide: share => scale.show({ fuelKg: kg(share) }),
    onChange: share => give({ fuelShare: share / 100 }, () => element) });
  return element;
}

export function countFields({ type, info, load, give }) {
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
