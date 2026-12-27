/** What is around the groups: the mission itself, its day, its weather, its briefing. */
import { append, assign, fromJS, get, isTable, keys, list, relist, setIn } from '../lua.js';
import { blankMission } from '../blank.js';
import { addEntry, setText } from '../dictionary.js';
import { followText } from '../languages.js';
import { mission, sideOfCountry } from '../edit.js';
import { normalDeg } from '../geo.js';
import { briefing, clock, groups, weather } from '../views.js';
import { countryInfo } from '../tables.js';
import { withMeta, withRoot } from '../state.js';
import { KMH } from '../kinds.js';
import { Refusal } from '../refusal.js';
import { DEGREES, LONG_TEXT, METRES, NAME, REFUSALS, SIDE, TEXT, TITLE, defineOp, fields } from './define.js';

const DATE = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const START = { type: 'integer', minimum: 0, maximum: 86399 };
const BAD_DATE = { code: 'BAD_VALUE', when: 'a day that is not in the calendar, or an hour that is not in the day' };
const MMHG_PER_HPA = 760 / 1013.25;

/** « 1985-06-01 » as DCS writes a date. */
function dateOf(text) {
  const [Year, Month, Day] = text.split('-').map(Number),
    day = new Date(Date.UTC(Year, Month - 1, Day));
  if (Year < 1900 || day.getUTCMonth() !== Month - 1 || day.getUTCDate() !== Day)
    throw new Refusal('BAD_VALUE', { field: 'date', value: text });
  return { Year, Month, Day };
}

export const newMission = defineOp({
  name: 'new_mission',
  kind: 'file',
  summary: 'Starts a mission with nothing on it.',
  input: fields({ theatre: NAME, 'date?': DATE, 'startS?': START, 'sides?': { enum: ['coldWar', 'modern'] } }),
  refuses: [{ code: 'UNKNOWN_THEATRE', when: 'a map that we do not know' }, BAD_DATE],
  run({ tables }, { date, ...wanted }) {
    return { state: blankMission(tables, { ...wanted, ...(date && { date: dateOf(date) }) }), changed: null };
  },
});

export const setDateTime = defineOp({
  name: 'set_date_time',
  summary: 'Sets the day and the hour at which the mission starts, in the time of the theatre.',
  input: fields({ 'date?': DATE, 'startS?': START }),
  refuses: [BAD_DATE],
  returns: { date: 'the day now', startS: 'the hour now, in seconds after midnight' },
  run({ state }, { date, startS }) {
    const { root } = state.docs.mission,
      old = get(root, 'date');
    const dated = date === undefined ? root : setIn(root, ['date'], isTable(old) ? assign(old, dateOf(date)) : dateOf(date));
    const next = withRoot(state, 'mission', startS === undefined ? dated : setIn(dated, ['start_time'], startS));
    return { state: next, changed: [{ kind: 'mission', id: 'clock' }], ...clock(next) };
  },
});

export const setCountrySide = defineOp({
  name: 'set_country_side',
  summary: 'Puts a country on a side, as long as it has nothing in the mission.',
  input: fields({ country: NAME, side: SIDE }),
  refuses: [REFUSALS.unknownCountry, { code: 'COUNTRY_IN_USE', when: 'the country has groups in the mission: `count` says how many' }],
  run({ state, tables }, { country, side }) {
    const info = countryInfo(tables, country);
    if (!info) throw new Refusal('UNKNOWN_COUNTRY', { country });
    const now = sideOfCountry(state, info.id);
    if (now === side) return {};
    const count = groups(state).filter((group) => group.countryId === info.id).length;
    if (count) throw new Refusal('COUNTRY_IN_USE', { country, count });
    const { root } = state.docs.mission,
      members = (name) => get(root, 'coalitions', name);
    const without = now
      ? setIn(
          root,
          ['coalitions', now],
          relist(
            members(now),
            list(members(now)).filter((id) => id !== info.id),
          ),
        )
      : root;
    const joined = append(isTable(members(side)) ? members(side) : fromJS({}), info.id)[0];
    return { state: withRoot(state, 'mission', setIn(without, ['coalitions', side], joined)), changed: [{ kind: 'mission', id: 'sides' }] };
  },
});

export const setGenerator = defineOp({
  name: 'set_generator',
  summary: 'Notes the order that the generator was given and what it said, to draw again later: nothing for DCS.',
  input: fields({
    order: { type: 'object' },
    'tries?': { type: 'object' },
    'slots?': { type: 'object' },
    'refused?': { type: 'array', items: { type: 'object' } },
    'summary?': { type: ['object', 'null'] },
  }),
  run({ state }, { order, tries = {}, slots = {}, refused = [], summary = null }) {
    return {
      state: withMeta(state, { generator: { order, tries, slots, refused, summary } }),
      changed: [{ kind: 'mission', id: 'generator' }],
    };
  },
});

// ---------------------------------------------------------------- weather

const LEVELS = { 0: 'atGround', 2000: 'at2000', 8000: 'at8000' };
const WIND = fields({ altM: { enum: [0, 2000, 8000] }, fromDeg: DEGREES, speedKmh: { type: 'number', minimum: 0, maximum: 360 } });
const FOG = {
  ...fields({ visibilityM: { type: 'number', minimum: 0, maximum: 100000 }, thicknessM: { type: 'number', minimum: 0, maximum: 5000 } }),
  type: ['object', 'null'],
};
const DUST = { ...fields({ visibilityM: { type: 'number', minimum: 300, maximum: 3000 } }), type: ['object', 'null'] };

/** The clouds of a simple weather or of a preset, with a base that the preset takes. */
function cloudsOf({ weather: { simple, presets } }, { mode, sky, preset, cloudBaseM }, now) {
  if (mode === 'preset' && !preset) throw new Refusal('MISSING_FIELD', { field: 'preset' });
  if (mode === 'simple' && !sky) throw new Refusal('MISSING_FIELD', { field: 'sky' });
  const name = mode === 'simple' ? simple[sky] : preset;
  if (name === null) return { preset: undefined, density: 0, iprecptns: 0, thickness: 200, base: cloudBaseM ?? now };
  if (!Object.hasOwn(presets, name)) throw new Refusal('BAD_VALUE', { field: 'preset', allowed: Object.keys(presets) });
  const [low, high] = presets[name].baseM;
  if (cloudBaseM !== undefined && (cloudBaseM < low || cloudBaseM > high))
    throw new Refusal('BASE_OUTSIDE_PRESET', { preset: name, minimum: low, maximum: high });
  // a preset hides the density and the rain of the old form: DCS wants them at 0
  return { preset: name, density: 0, iprecptns: 0, thickness: 200, base: cloudBaseM ?? Math.min(Math.max(now, low), high) };
}

/** The recent form of the fog, a list of moments. DCS forgets the old one (`enable_fog`) when it opens a mission, so that one stays off. */
function fogOf(fog) {
  const moment = fog && { time: 0, visibility: fog.visibilityM, thickness: fog.thicknessM };
  return { enable_fog: false, fog: { visibility: 0, thickness: 0 }, fog2: moment ? { mode: 4, manual: [moment] } : undefined };
}

function withWinds(table, winds) {
  return winds.reduce((t, { altM, fromDeg, speedKmh }) => {
    const path = ['wind', LEVELS[altM]],
      old = get(t, ...path),
      wind = { speed: speedKmh / KMH, dir: normalDeg(fromDeg + 180) };
    return setIn(t, path, isTable(old) ? assign(old, wind) : wind);
  }, table);
}

export const setWeather = defineOp({
  name: 'set_weather',
  summary: 'Sets the weather: a simple sky or a cloud preset, winds, temperature, pressure, fog or dust; what is not given stays.',
  input: fields({
    'mode?': { enum: ['simple', 'preset'] },
    'sky?': { enum: ['clear', 'scattered', 'overcast', 'rain'] },
    'preset?': NAME,
    'cloudBaseM?': METRES,
    'temperatureC?': { type: 'number', minimum: -50, maximum: 60 },
    'qnhHpa?': { type: 'number', minimum: 900, maximum: 1080 },
    'winds?': { type: 'array', items: WIND },
    'fog?': FOG,
    'dust?': DUST,
  }),
  refuses: [
    { code: 'BASE_OUTSIDE_PRESET', when: 'the base of the clouds is not one that the preset takes; `minimum` and `maximum` give those' },
    { code: 'FOG_AND_DUST', when: 'DCS does not have both' },
    { code: 'MISSING_FIELD', when: '`sky` for a simple weather, `preset` for a preset' },
  ],
  returns: { weather: 'the weather now, as in `weather(state)`' },
  run({ state, tables }, { mode, temperatureC, qnhHpa, winds, fog, dust, ...sky }) {
    const old = get(mission(state), 'weather'),
      before = weather(state),
      foggy = fog === undefined ? before.fog : fog,
      dusty = dust === undefined ? before.dust : dust;
    if (foggy && dusty) throw new Refusal('FOG_AND_DUST');
    let table = old;
    if (mode) {
      const clouds = cloudsOf(tables, { mode, ...sky }, before.cloudBaseM),
        now = get(old, 'clouds');
      table = assign(table, {
        atmosphere_type: 0,
        type_weather: 0,
        cyclones: noCyclones(old),
        clouds: isTable(now) ? assign(now, clouds) : clouds,
      });
    } else if (sky.sky || sky.preset || sky.cloudBaseM !== undefined) throw new Refusal('MISSING_FIELD', { field: 'mode' });
    if (temperatureC !== undefined) table = setIn(table, ['season', 'temperature'], temperatureC);
    if (qnhHpa !== undefined) table = setIn(table, ['qnh'], Math.round(qnhHpa * MMHG_PER_HPA * 100) / 100);
    if (winds) table = withWinds(table, winds);
    if (fog !== undefined) table = assign(table, fogOf(fog));
    if (dust !== undefined) table = assign(table, { enable_dust: Boolean(dust), dust_density: dust?.visibilityM ?? 0 });
    const next = withRoot(state, 'mission', setIn(mission(state), ['weather'], table));
    return { state: next, changed: [{ kind: 'mission', id: 'weather' }], weather: weather(next) };
  },
});

function noCyclones(table) {
  const cyclones = get(table, 'cyclones');
  return isTable(cyclones) && !keys(cyclones).length ? cyclones : {};
}

// ---------------------------------------------------------------- briefing

const TEXTS = {
  title: 'sortie',
  situation: 'descriptionText',
  blueTask: 'descriptionBlueTask',
  redTask: 'descriptionRedTask',
  neutralTask: 'descriptionNeutralsTask',
};

export const setBriefing = defineOp({
  name: 'set_briefing',
  summary:
    'Writes the briefing: the title, on one line, the situation and the task of each side, as long as they have to be; the rest stays.',
  input: fields(Object.fromEntries(Object.keys(TEXTS).map((name) => [`${name}?`, name === 'title' ? TITLE : LONG_TEXT]))),
  returns: { briefing: 'the briefing now, as in `briefing(state)`' },
  run({ state }, wanted) {
    const warnings = [];
    let next = state;
    for (const [name, text] of Object.entries(wanted)) {
      const { state: said, others } = writeText(next, TEXTS[name], text.replace(/\r\n?/g, '\n'));
      warnings.push(...others.map((language) => ({ code: 'OTHER_LANGUAGE', params: { language, field: name }, refs: [] })));
      next = said;
    }
    return { state: next, changed: [{ kind: 'mission', id: 'briefing' }], warnings, briefing: briefing(next) };
  },
});

export const setBriefingLine = defineOp({
  name: 'set_briefing_line',
  summary: 'Corrects a line of the briefing that is written from the mission, or gives back ours: `text` null.',
  input: fields({ key: NAME, text: { ...LONG_TEXT, type: ['string', 'null'] }, 'from?': TEXT }),
  returns: { corrections: 'every correction, by the key of its line' },
  run({ state }, { key, text, from = '' }) {
    const { [key]: old, ...others } = state.meta.briefing;
    const corrections = text === null ? others : { ...others, [key]: { text, from } };
    const same = text === null ? !old : old?.text === text && old.from === from;
    const changed = [{ kind: 'mission', id: 'briefing' }];
    return same ? { corrections: state.meta.briefing } : { state: withMeta(state, { briefing: corrections }), changed, corrections };
  },
});

/** The state with a text of the briefing written, in `DEFAULT` and in the languages where nobody had translated it. */
function writeText(state, field, text) {
  const ready = withKey(state, field),
    key = get(mission(ready), field),
    before = get(ready.docs.dictionary?.root, key);
  if (before === text) return { state, others: [] };
  const written = setText(ready, [field], text);
  return before === undefined ? { state: written, others: [] } : followText(written, key, before, text);
}

/** A mission without a key of the dictionary for a text gets one. */
function withKey(state, field) {
  const { dictionary } = state.docs;
  if (!dictionary || get(dictionary.root, get(mission(state), field)) !== undefined) return state;
  const [added, key] = addEntry(state, 'dictionary', `DictKey_${field}`, '');
  return withRoot(added, 'mission', setIn(mission(added), [field], key));
}
