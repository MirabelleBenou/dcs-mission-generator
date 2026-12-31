/** The air: its warmth, its pressure, its gusts, and what hides the ground. DCS has fog or dust, not both. */
import { temperatureBounds } from '../../../core/temperature.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, message, note, numberField, segmented, tick } from '../../kit.js';

const USUAL_FOG = { visibilityM: 1500, thicknessM: 150 };
const USUAL_DUST = { visibilityM: 1000 };
const MOST_MOMENTS = 9;
const LATER_S = 3600, DAY_S = 86400;

/** What DCS will do with this temperature: the bound to set where it is known and passed, a sentence where nobody knows it. */
function boundsFields({ theatre, date }, temperatureC, set) {
  const bounds = temperatureBounds(theatre, date);
  if (!bounds) return [note(t('weather.temperature.unread'))];
  const { minimum, maximum } = bounds, celsius = Math.min(Math.max(temperatureC, minimum), maximum);
  if (celsius === temperatureC) return [];
  return [note(t('weather.temperature.outside', { minimum, maximum, celsius })),
    button({ label: t('weather.temperature.set', { celsius }), name: 'weather.temperature.set',
      onClick: () => set({ temperatureC: celsius }) })];
}

/**
 * @param {import('../../../core/weather.js').Weather} now
 * @param {(input: Object) => string} set
 * @param {{ theatre: string, date: string }} where
 */
export function airFields(now, set, where) {
  const { temperatureC, qnhHpa, turbulence, fog, autoFog, dust } = now, foggy = Boolean(fog || autoFog);
  const instead = (input, other) => {
    const refused = set(input);
    if (!refused && other) message(t('weather.notBoth'));
    return refused;
  };
  return [
    el('div', { class: 'mg-three' },
      cell({ key: 'temperature', value: Math.round(temperatureC), min: -50, max: 60, unit: '°C',
        change: value => set({ temperatureC: value }) }),
      cell({ key: 'qnh', value: Math.round(qnhHpa), min: 900, max: 1080, unit: 'hPa', change: value => set({ qnhHpa: value }) }),
      cell({ key: 'turbulence', value: Math.round(turbulence), min: 0, max: 60, change: value => set({ turbulence: value }) })),
    ...boundsFields(where, temperatureC, set),
    tick({ label: t('weather.fog'), name: 'weather.fog', value: foggy,
      onChange: on => instead(on ? { fog: USUAL_FOG, dust: null } : { fog: null, autoFog: false }, on && dust) }),
    ...(foggy ? fogFields({ fog, autoFog }, set) : []),
    tick({ label: t('weather.dust'), name: 'weather.dust', value: Boolean(dust),
      onChange: on => instead(on ? { dust: USUAL_DUST, fog: null, autoFog: false } : { dust: null }, on && foggy) }),
    dust && cell({ key: 'dustVisibility', value: Math.round(dust.visibilityM), min: 300, max: 3000, unit: 'm',
      change: visibilityM => set({ dust: { visibilityM } }) }),
  ].filter(Boolean);
}

const cell = ({ key, name = `weather.${key}`, change, ...rest }) =>
  numberField({ label: t(`weather.${key}`), name, bare: true, onChange: change, ...rest });

/** What hides, and from how high: the two numbers of a fog, at its start or later. */
const hides = (moment, suffix, change) => [['visibility', 100000], ['thickness', 5000]].map(([key, max]) =>
  cell({ key, name: `weather.${key}${suffix}`, value: Math.round(moment[`${key}M`]), min: 0, max, unit: 'm',
    change: value => change({ [`${key}M`]: value }) }));

function fogFields({ fog, autoFog }, set) {
  const way = segmented({ label: t('weather.fog'), hideLabel: true, name: 'weather.fogWay', value: autoFog ? 'auto' : 'manual',
    options: ['manual', 'auto'].map(value => ({ value, label: t(`weather.fog.${value}`) })),
    onChange: value => set(value === 'auto' ? { autoFog: true } : { fog: USUAL_FOG }) });
  if (autoFog) return [way];
  const { later = [] } = fog, setLater = moments => set({ fog: { ...fog, later: moments } });
  const line = (moment, i) => {
    const change = changes => setLater(later.with(i, { ...moment, ...changes }));
    return el('div', { class: 'mg-moment' },
      cell({ key: 'after', name: `weather.after.${i}`, value: Math.round(moment.atS / 60), min: 1, max: 1440, unit: 'min',
        change: minutes => change({ atS: minutes * 60 }) }), ...hides(moment, `.${i}`, change),
      button({ label: t('weather.removeMoment'), icon: 'close', iconOnly: true, quiet: true, name: `weather.remove.${i}`,
        onClick: () => setLater(later.toSpliced(i, 1)) }));
  };
  const { atS, visibilityM, thicknessM } = later.at(-1) ?? { ...fog, atS: 0 };
  const next = { atS: Math.min(atS + LATER_S, DAY_S), visibilityM: Math.min(2 * visibilityM, 100000), thicknessM };   // it lifts
  return [way, el('div', { class: 'mg-two' }, ...hides(fog, '', changes => set({ fog: { ...fog, ...changes } }))), ...later.map(line),
    later.length < MOST_MOMENTS && button({ label: t('weather.addMoment'), icon: 'plus', name: 'weather.addMoment',
      onClick: () => setLater([...later, next]) })].filter(Boolean);
}
