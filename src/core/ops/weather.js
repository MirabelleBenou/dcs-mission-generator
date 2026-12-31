/** The weather. */
import { assign, fromJS, get, isTable, keys, list, relist, setIn } from '../lua.js';
import { mission } from '../edit.js';
import { distance, normalDeg, radians } from '../geo.js';
import { hasGround } from '../ground.js';
import { KMH } from '../kinds.js';
import { withRoot } from '../state.js';
import { weather } from '../views.js';
import { FOG_MODES, HPA_PER_MMHG, PA_PER_HPA, WIND_LEVELS, centreOf } from '../weather.js';
import { groundOf } from '../weather-base.js';
import { settingFor, settingsOver } from '../wind.js';
import { Refusal } from '../refusal.js';
import { DEGREES, ID, METRES, NAME, POINT, REFUSALS, YES_NO, defineOp, fields } from './define.js';

const SPEED = { type: 'number', minimum: 0, maximum: 360 };
const WIND = fields({ altM: { enum: Object.keys(WIND_LEVELS).map(Number) }, fromDeg: DEGREES, speedKmh: SPEED });
const BASE_WIND = fields({
  fromDeg: DEGREES,
  speedKmh: SPEED,
  'airbaseId?': ID,
  'groundM?': { type: 'number', minimum: -500, maximum: 9000 },
});
const HIDES = { visibilityM: { type: 'number', minimum: 0, maximum: 100000 }, thicknessM: { type: 'number', minimum: 0, maximum: 5000 } };
const LATER = { type: 'array', maxItems: 9, items: fields({ atS: { type: 'integer', minimum: 60, maximum: 86400 }, ...HIDES }) };
const FOG = { ...fields({ ...HIDES, 'later?': LATER }), type: ['object', 'null'] };
const DUST = { ...fields({ visibilityM: { type: 'number', minimum: 300, maximum: 3000 } }), type: ['object', 'null'] };
const CENTRE = fields({
  kind: { enum: ['low', 'high'] },
  pos: POINT,
  'hpa?': { type: 'number', minimum: 0, maximum: 200 },
  'radiusM?': { type: 'number', minimum: 1000, maximum: 10000000 },
  'ellipticity?': { type: 'number', minimum: 0.01, maximum: 100 },
  'rotationDeg?': DEGREES,
});
const CENTRES = { type: 'array', minItems: 1, maxItems: 10, items: CENTRE };

/** Of the order of those that the DCS editor draws. */
const USUAL_CENTRE = { hpa: 13, radiusM: 900000, ellipticity: 1, rotationDeg: 0 };
const NO_WIND = { speed: 0, dir: 0 },
  CALM_KMH = 1;
/** What DCS keeps in the place of the clouds when it makes the weather by itself. */
const NO_CLOUDS = { preset: undefined, base: 300, thickness: 200, density: 0, iprecptns: 0 };
/** `type_weather`: what stands over the map. Further than this, a centre does not. */
const OVER_THE_MAP_M = 500000,
  OVER = { low: 0, high: 1, nothing: 2 };

/** The clouds of a simple weather or of a preset, with a base that the preset takes. */
function cloudsOf({ weather: { simple, presets } }, { mode, sky, preset, cloudBaseM }, now) {
  if (mode === 'preset' && !preset) throw new Refusal('MISSING_FIELD', { field: 'preset' });
  if (mode === 'simple' && !sky) throw new Refusal('MISSING_FIELD', { field: 'sky' });
  const name = mode === 'simple' ? (simple[sky]?.preset ?? null) : preset;
  if (name === null) return { preset: undefined, density: 0, iprecptns: 0, thickness: 200, base: cloudBaseM ?? now };
  if (!Object.hasOwn(presets, name)) throw new Refusal('BAD_VALUE', { field: 'preset', allowed: Object.keys(presets) });
  const [low, high] = presets[name].baseM;
  if (cloudBaseM !== undefined && (cloudBaseM < low || cloudBaseM > high))
    throw new Refusal('BASE_OUTSIDE_PRESET', { preset: name, minimum: low, maximum: high });
  const usual = mode === 'simple' ? simple[sky].baseM : now;
  // a preset hides the density and the rain of the old form: DCS wants them at 0
  return { preset: name, density: 0, iprecptns: 0, thickness: 200, base: cloudBaseM ?? Math.min(Math.max(usual, low), high) };
}

/** `weather` with some fields of one of its tables changed, or this table made. */
function withFields(table, path, changes) {
  const old = get(table, ...path);
  return setIn(table, path, isTable(old) ? assign(old, changes) : changes);
}

function withSky(ctx, table, wanted, before) {
  const cyclones = get(table, 'cyclones'),
    none = isTable(cyclones) && !keys(cyclones).length ? cyclones : {};
  const still = assign(table, { atmosphere_type: 0, type_weather: 0, cyclones: none });
  return withFields(still, ['clouds'], cloudsOf(ctx.tables, wanted, before.cloudBaseM));
}

// ---------------------------------------------------------------- a weather that DCS makes

/** One entry of `cyclones`. What says the same stays as the file has it: degrees and hectopascals would change its last digit. */
function cycloneOf(old, { kind, pos, ...given }) {
  const { hpa, radiusM, ellipticity, rotationDeg } = { ...USUAL_CENTRE, ...given },
    now = isTable(old) ? centreOf(old) : {},
    excess = Math.round(hpa * PA_PER_HPA) * (kind === 'low' ? -1 : 1);
  const next = {
    centerX: pos.x,
    centerZ: pos.y,
    rotation: now.rotationDeg === normalDeg(rotationDeg) ? get(old, 'rotation') : radians(rotationDeg),
    ellipticity,
    pressure_excess: now.hpa === hpa && now.kind === kind ? get(old, 'pressure_excess') : excess,
    pressure_spread: radiusM,
  };
  return isTable(old) ? assign(old, next) : next;
}

/** The weather that DCS works out from its centres. It then looks neither at the clouds nor at the winds of the mission. */
function withCentres({ state, tables }, table, centres, before) {
  const { x, y } = tables.theatres.theatres[state.theatre]?.view ?? { x: 0, y: 0 },
    away = ({ pos }) => distance(pos, { x, y }),
    nearest = centres.reduce((a, b) => (away(b) < away(a) ? b : a));
  const old = get(table, 'cyclones'),
    olds = list(old),
    over = away(nearest) <= OVER_THE_MAP_M ? nearest.kind : 'nothing';
  const cyclones = relist(
    isTable(old) ? old : fromJS({}),
    centres.map((centre, i) => cycloneOf(olds[i], centre)),
  );
  const moving = assign(table, { atmosphere_type: 1, type_weather: OVER[over], cyclones });
  if (before.dynamic) return moving;
  const bare = withFields(moving, ['clouds'], NO_CLOUDS);
  return Object.values(WIND_LEVELS).reduce((t, level) => withFields(t, ['wind', level], NO_WIND), bare);
}

// ---------------------------------------------------------------- winds, fog

/** How high the base is for which the wind is said: as given, as the terrain has it, or the level of the sea. */
function altitudeOf({ state, terrain }, { airbaseId, groundM = null }) {
  if (!airbaseId) return groundM ?? 0;
  if (!terrain) throw new Refusal('NO_TERRAIN_DATA', { theatre: state.theatre });
  const field = terrain.airfields.find(({ id }) => id === airbaseId);
  if (!field) throw new Refusal('NOT_FOUND', { kind: 'airbase', id: airbaseId });
  const metres = groundOf(terrain, field) ?? groundM;
  if (metres === null && !hasGround(terrain)) throw new Refusal('NO_TERRAIN_DATA', { theatre: state.theatre });
  return metres ?? 0;
}

/** The settings that make the wanted wind on the base: that of the ground, and on a high base that of 2000 m too. */
function settingsOfBase(ctx, { fromDeg, speedKmh, ...base }, given) {
  const altM = altitudeOf(ctx, base),
    wanted = { fromDeg, speedKmh },
    at2000 = given.get(2000) ?? weather(ctx.state).winds.find((wind) => wind.altM === 2000);
  const alone = settingFor(wanted, at2000, altM),
    both = settingsOver(wanted, altM);
  if (!alone && given.has(2000)) {
    const [, { speedKmh: needed }] = both;
    throw new Refusal('WIND_OUT_OF_REACH', {
      groundM: Math.round(altM),
      fromDeg,
      speedKmh: Math.round(needed),
      knots: Math.round(needed / 1.852),
    });
  }
  // finer than what a pilot can tell; what is left of a calm wind has no direction of its own
  const tidy = (altitude, wind) => {
    const speed = Math.round(wind.speedKmh * 100) / 100;
    return { altM: altitude, fromDeg: speed < CALM_KMH ? fromDeg : Math.round(wind.fromDeg * 10) / 10, speedKmh: speed };
  };
  return alone ? [tidy(0, alone)] : [tidy(0, both[0]), tidy(2000, both[1])];
}

function withWinds(ctx, table, winds, baseWind) {
  const given = new Map(winds.map((wind) => [wind.altM, wind]));
  if (baseWind) for (const wind of settingsOfBase(ctx, baseWind, given)) given.set(wind.altM, wind);
  const metresASecond = (kmh) => Math.round((kmh / KMH) * 1e6) / 1e6; // 6.6, not 6.6000000000000005
  return [...given.values()].reduce(
    (t, { altM, fromDeg, speedKmh }) =>
      withFields(t, ['wind', WIND_LEVELS[altM]], { speed: metresASecond(speedKmh), dir: normalDeg(fromDeg + 180) }),
    table,
  );
}

/** The recent form of the fog, a list of moments. DCS forgets the old one (`enable_fog`) when it opens a mission, so that one stays off. */
function fogOf(fog, auto) {
  const moment = (time, { visibilityM, thicknessM }) => ({ time, visibility: visibilityM, thickness: thicknessM });
  const manual = fog && [moment(0, fog), ...(fog.later ?? []).toSorted((a, b) => a.atS - b.atS).map((later) => moment(later.atS, later))],
    recent = auto ? { mode: FOG_MODES.auto } : manual ? { mode: FOG_MODES.manual, manual } : undefined;
  return { enable_fog: false, fog: { visibility: 0, thickness: 0 }, fog2: recent };
}

// ---------------------------------------------------------------- the operation

/** Refuses what cannot go together, in what is asked or with what is there. */
function requireCoherent({ mode, centres, winds, baseWind, fog, autoFog, dust, ...sky }, before) {
  const dynamic = mode ? mode === 'dynamic' : before.dynamic;
  if (mode === 'dynamic' && !centres) throw new Refusal('MISSING_FIELD', { field: 'centres' });
  if (!mode && (centres || sky.sky || sky.preset || sky.cloudBaseM !== undefined)) throw new Refusal('MISSING_FIELD', { field: 'mode' });
  if (dynamic && (winds || baseWind)) throw new Refusal('NO_WIND_IN_DYNAMIC');
  if (baseWind && winds?.some(({ altM }) => altM === 0)) throw new Refusal('TWO_GROUND_WINDS');
  const foggy = fog === undefined ? before.fog && !autoFog : fog,
    alone = autoFog ?? (before.autoFog && !fog),
    dusty = dust === undefined ? before.dust : dust;
  if ((foggy || alone) && dusty) throw new Refusal('FOG_AND_DUST');
  if (fog && autoFog) throw new Refusal('BAD_VALUE', { field: 'autoFog', allowed: [false] });
}

export const setWeather = defineOp({
  name: 'set_weather',
  summary: 'Sets the weather: a simple sky, a cloud preset, or centres from which DCS makes it; winds, air, fog or dust. The rest stays.',
  input: fields({
    'mode?': { enum: ['simple', 'preset', 'dynamic'] },
    'sky?': { enum: ['clear', 'scattered', 'overcast', 'rain'] },
    'preset?': NAME,
    'cloudBaseM?': METRES,
    'centres?': CENTRES,
    'temperatureC?': { type: 'number', minimum: -50, maximum: 60 },
    'qnhHpa?': { type: 'number', minimum: 900, maximum: 1080 },
    'turbulence?': { type: 'number', minimum: 0, maximum: 60 },
    'winds?': { type: 'array', items: WIND },
    'baseWind?': BASE_WIND,
    'fog?': FOG,
    'autoFog?': YES_NO,
    'dust?': DUST,
  }),
  refuses: [
    { code: 'BASE_OUTSIDE_PRESET', when: 'the base of the clouds is not one that the preset takes; `minimum` and `maximum` give those' },
    { code: 'FOG_AND_DUST', when: 'DCS does not have both' },
    { code: 'MISSING_FIELD', when: '`sky` for a simple weather, `preset` for a preset, `centres` for a dynamic one' },
    { code: 'NO_WIND_IN_DYNAMIC', when: 'a wind for a weather that DCS makes from its centres' },
    { code: 'TWO_GROUND_WINDS', when: '`baseWind` and a wind of 0 m at once: the first one works out the second' },
    {
      code: 'WIND_OUT_OF_REACH',
      when: 'the base is so high that the wind of 2000 m commands there, and another one is given; the params say which it must be',
    },
    { ...REFUSALS.notFound, when: 'the map has no airfield with the id of `baseWind`' },
    { code: 'NO_TERRAIN_DATA', when: 'without the ground, nobody knows how high the airfield of `baseWind` is: give its `groundM`' },
  ],
  returns: { weather: 'the weather now, as in `weather(state)`' },
  run(ctx, wanted) {
    const { state } = ctx,
      { mode, centres, temperatureC, qnhHpa, turbulence, winds = [], baseWind, fog, autoFog, dust, ...sky } = wanted,
      before = weather(state);
    requireCoherent(wanted, before);
    let table = get(mission(state), 'weather') ?? fromJS({});
    if (mode === 'dynamic') table = withCentres(ctx, table, centres, before);
    else if (mode) table = withSky(ctx, table, { mode, ...sky }, before);
    if (temperatureC !== undefined) table = setIn(table, ['season', 'temperature'], temperatureC);
    if (qnhHpa !== undefined) table = setIn(table, ['qnh'], Math.round((qnhHpa / HPA_PER_MMHG) * 100) / 100);
    if (turbulence !== undefined) table = setIn(table, ['groundTurbulence'], turbulence);
    if (winds.length || baseWind) table = withWinds(ctx, table, winds, baseWind);
    if (fog !== undefined || autoFog || (autoFog === false && before.autoFog)) table = assign(table, fogOf(fog, autoFog));
    if (dust !== undefined) table = assign(table, { enable_dust: Boolean(dust), dust_density: dust?.visibilityM ?? 0 });
    const next = withRoot(state, 'mission', setIn(mission(state), ['weather'], table));
    return { state: next, changed: [{ kind: 'mission', id: 'weather' }], weather: weather(next) };
  },
});
