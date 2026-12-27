/**
 * The weather of a mission, read from its table. Winds say where they come from; the file says where they go. For the wind that DCS makes
 * of these settings, see wind.js.
 *
 * @typedef {{ kind: 'low' | 'high', x: number, y: number, hpa: number, radiusM: number, ellipticity: number, rotationDeg: number }} Centre
 *   a centre of a dynamic weather: how far its pressure is from the usual one, and how far it reaches
 * @typedef {{ visibilityM: number, thicknessM: number }} Fog
 * @typedef {{ dynamic: boolean, preset: string | null, cloudBaseM: number, cloudDensity: number, precipitation: number, temperatureC:
 *   number, qnhHpa: number, turbulence: number, winds: import('./wind.js').Setting[], fog: (Fog & { later?: (Fog & { atS: number })[] }) |
 *   null, autoFog: boolean, dust: { visibilityM: number } | null, centres: Centre[] }} Weather  `fog`: at the start, and what it becomes;
 *   `autoFog`: DCS makes it by itself; `turbulence`: in tenths of a metre a second, as DCS counts it; `centres`: of a dynamic weather
 */
import { get, isTable, list } from './lua.js';
import { degrees, normalDeg } from './geo.js';
import { KMH } from './kinds.js';

export const HPA_PER_MMHG = 1013.25 / 760;
/** The settings of the wind, by their altitude. */
export const WIND_LEVELS = { 0: 'atGround', 2000: 'at2000', 8000: 'at8000' };
/** What `fog2.mode` says: no fog, a fog that DCS makes by itself, or a list of moments. */
export const FOG_MODES = { auto: 2, manual: 4 };
export const PA_PER_HPA = 100;

const number = (value, otherwise = 0) => (typeof value === 'number' ? value : otherwise);

/** @param {object | undefined} table  `weather` of the mission @returns {Weather} */
export function weatherOf(table) {
  const wind = ([altM, key]) => ({
    altM: Number(altM),
    fromDeg: normalDeg(number(get(table, 'wind', key, 'dir')) + 180),
    speedKmh: number(get(table, 'wind', key, 'speed')) * KMH,
  });
  const preset = get(table, 'clouds', 'preset'),
    dynamic = number(get(table, 'atmosphere_type')) !== 0;
  return {
    dynamic,
    preset: typeof preset === 'string' ? preset : null,
    cloudBaseM: number(get(table, 'clouds', 'base')),
    cloudDensity: number(get(table, 'clouds', 'density')),
    precipitation: number(get(table, 'clouds', 'iprecptns')),
    temperatureC: number(get(table, 'season', 'temperature')),
    qnhHpa: Math.round(number(get(table, 'qnh'), 760) * HPA_PER_MMHG * 10) / 10,
    turbulence: number(get(table, 'groundTurbulence')),
    winds: Object.entries(WIND_LEVELS).map(wind),
    fog: fogOf(table),
    autoFog: get(table, 'fog2', 'mode') === FOG_MODES.auto,
    dust: get(table, 'enable_dust') === true ? { visibilityM: number(get(table, 'dust_density')) } : null,
    centres: dynamic ? list(get(table, 'cyclones')).filter(isTable).map(centreOf) : [],
  };
}

/** The fog in the recent form if the mission has it, else in the old one, which only knows a start. */
function fogOf(table) {
  const mode = get(table, 'fog2', 'mode');
  if (mode !== undefined && mode !== FOG_MODES.manual) return null;
  const [start, ...later] = list(get(table, 'fog2', 'manual')).filter(isTable),
    first = start ?? (get(table, 'enable_fog') === true ? get(table, 'fog') : undefined);
  if (!isTable(first)) return null;
  const moments = later.map((moment) => ({ atS: number(get(moment, 'time')), ...hides(moment) }));
  return { ...hides(first), ...(moments.length && { later: moments }) };
}

const hides = (table) => ({ visibilityM: number(get(table, 'visibility')), thicknessM: number(get(table, 'thickness')) });

/** One centre, from an entry of `cyclones`. @returns {Centre} */
export function centreOf(table) {
  const excess = number(get(table, 'pressure_excess'));
  return {
    kind: excess < 0 ? 'low' : 'high',
    x: number(get(table, 'centerX')),
    y: number(get(table, 'centerZ')),
    hpa: Math.abs(excess) / PA_PER_HPA,
    radiusM: number(get(table, 'pressure_spread')),
    ellipticity: number(get(table, 'ellipticity'), 1),
    rotationDeg: degrees(number(get(table, 'rotation'))),
  };
}

/**
 * The simple sky that a weather is, or null: `clear`, `scattered`, `overcast`, `rain`.
 * @param {object} tables
 * @param {Weather} weather
 */
export function simpleSkyOf({ weather: { simple } }, { dynamic, preset, cloudDensity }) {
  if (dynamic || (!preset && cloudDensity)) return null;
  return Object.keys(simple).find((sky) => (simple[sky]?.preset ?? null) === preset) ?? null;
}
