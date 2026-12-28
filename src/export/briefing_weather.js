/** The weather, in the words of the briefing and as a METAR. */
import { loadTables } from '../core/tables.js';

const KMH_PER_KT = 1.852,
  MMHG_PER_HPA = 760 / 1013.25,
  INHG_PER_HPA = 29.92126 / 1013.25,
  M_PER_100_FT = 30.48;
const COVERS = { few: 'FEW', scattered: 'SCT', broken: 'BKN', overcast: 'OVC' };
/** The density of the clouds without a preset, from 0 to 10, as HQ reads it. */
const DENSITIES = [['clear', 0], ['few', 3], ['scattered', 6], ['broken', 8]];
/** The rain of the old form of a mission; a preset has its own. */
const FALLS = { 1: 'rain', 2: 'storm', 3: 'snow', 4: 'snow' };
const PHENOMENA = { rain: 'RA', storm: 'TSRA', snow: 'SN' };

/** `{ cover, falls }`: `clear`, `few`… or `clouds` for a preset that we do not know. */
function skyOf({ preset, cloudDensity, precipitation }) {
  if (preset) {
    const known = loadTables().weather.presets[preset];
    return { cover: known?.cover ?? 'clouds', falls: known?.rain ? 'rain' : null };
  }
  const [cover] = DENSITIES.find(([, most]) => cloudDensity <= most) ?? ['overcast'];
  return { cover, falls: FALLS[precipitation] ?? null };
}

const knotsOf = ({ speedKmh }) => Math.round(speedKmh / KMH_PER_KT);

export function weatherLines({ weather, startS }, words) {
  const { dynamic, dust } = weather,
    hidden = fogLines(weather, startS, words);
  if (dust) hidden.push(['weather.dust', words.say('weather.dust', { visibility: words.distance(dust.visibilityM) })]);
  if (dynamic) return [['weather.sky', words.say('weather.dynamic')], ...hidden];
  return [
    ['weather.sky', skyText(words, weather)],
    ['weather.wind', windText(words, weather.winds)],
    ['weather.air', airText(words, weather)],
    ...hidden,
  ];
}

const NO_FOG = { visibilityM: Infinity, thicknessM: 0 };
/** Zero is how a mission says that the fog is over. */
const fogAt = (moment) => (moment?.visibilityM > 0 && moment.thicknessM > 0 ? moment : NO_FOG);

/** The fog at the start, then each change of it: a flight that leaves in clear air must know what it comes back to. */
function fogLines({ fog, autoFog }, startS, words) {
  if (autoFog) return [['weather.fog.auto', words.say('weather.fog.auto')]];
  const start = fogAt(fog),
    valuesOf = ({ visibilityM, thicknessM }) => ({ visibility: words.distance(visibilityM), thickness: words.metres(thicknessM) }),
    lines = start === NO_FOG ? [] : [['weather.fog', words.say('weather.fog', valuesOf(start))]];
  const later = fog?.later ?? [],
    moments = [start, ...later.map(fogAt)];
  later.forEach(({ atS }, i) => {
    const now = moments[i + 1],
      change = changeOf(moments[i], now),
      values = { time: words.time(startS + atS), ...(now !== NO_FOG && valuesOf(now)) };
    if (change) lines.push([`weather.fog.${i + 1}`, words.say(`weather.fog.${change}`, values)]);
  });
  return lines;
}

function changeOf(before, now) {
  if (before.visibilityM === now.visibilityM && before.thicknessM === now.thicknessM) return null;
  if (now === NO_FOG) return 'gone';
  if (before === NO_FOG) return 'comes';
  const clearer = now.visibilityM - before.visibilityM || before.thicknessM - now.thicknessM;
  return clearer > 0 ? 'lifts' : 'thickens';
}

function skyText(words, weather) {
  const { cover, falls } = skyOf(weather),
    sky = words.say(`weather.${cover}`, { base: words.metres(Math.round(weather.cloudBaseM / 10) * 10) });
  return falls ? words.say(`weather.${falls}`, { sky }) : sky;
}

function windText(words, [low, high]) {
  const values = (wind) => ({ heading: words.heading(wind.fromDeg), knots: knotsOf(wind) });
  const ground = knotsOf(low) ? words.say('weather.wind', values(low)) : words.say('weather.calm');
  if (!knotsOf(low) && !knotsOf(high)) return ground;
  const altitude = words.metres(high.altM);
  return knotsOf(high)
    ? words.say('weather.aloft', { ground, altitude, ...values(high) })
    : words.say('weather.aloftCalm', { ground, altitude });
}

/** The wind of the bases that the flights leave, for their side alone: a base says who is there. */
export function baseWindLines({ winds }, words) {
  return winds.map(({ base, flights, fromDeg, speedKmh }) => {
    const knots = knotsOf({ speedKmh }),
      where = base ? words.at(base.name) : words.say('flights.windFrom', { flights: words.list(flights.map(({ name }) => name)) });
    return [
      `flights.wind.${base?.id ?? flights[0].id}`,
      knots ? words.say('flights.wind', { where, heading: words.heading(fromDeg), knots }) : words.say('flights.calm', { where }),
    ];
  });
}

function airText(words, { temperatureC, qnhHpa }) {
  const other = words.lang === 'fr' ? words.number(qnhHpa * MMHG_PER_HPA) : words.number(qnhHpa * INHG_PER_HPA, 2);
  return words.say('weather.air', { celsius: words.number(temperatureC), hpa: String(Math.round(qnhHpa)), other });
}

/**
 * A METAR as Mission Plan reads it. No station: the mission names none. The dew point is unknown to DCS, hence « XX ». The hour is that of
 * the mission, as HQ writes it. Nothing for a dynamic weather, which nobody can foretell. A fog that comes or changes goes at the end,
 * where the readers of Mission Plan stop: what they take is the weather of the start.
 */
export function metarOf({ weather, date, startS }) {
  if (weather.dynamic) return '';
  const two = (n) => String(n).padStart(2, '0'),
    { dust, temperatureC, qnhHpa, cloudBaseM } = weather,
    fog = fogAt(weather.fog),
    [low] = weather.winds,
    { cover, falls } = skyOf(weather);
  const minutes = Math.floor(startS / 60),
    knots = knotsOf(low),
    ten = (Math.round(low.fromDeg / 10) * 10) % 360 || 360,
    seen = Math.min(fog.visibilityM, dust?.visibilityM ?? 9999, 9999),
    celsius = Math.round(temperatureC);
  const parts = [
    `${date.slice(8)}${two(Math.floor(minutes / 60) % 24)}${two(minutes % 60)}Z`,
    knots ? `${String(ten).padStart(3, '0')}${two(knots)}KT` : '00000KT',
    seenText(seen),
    falls && PHENOMENA[falls],
    mistOf(fog),
    dust && 'DU',
    cover === 'clear' && 'NSC',
    COVERS[cover] && COVERS[cover] + String(Math.round(cloudBaseM / M_PER_100_FT)).padStart(3, '0'),
    `${celsius < 0 ? 'M' : ''}${two(Math.abs(celsius))}/XX`,
    `Q${String(Math.round(qnhHpa)).padStart(4, '0')}`,
    ...trendsOf(weather, startS),
  ];
  return parts.filter(Boolean).join(' ');
}

const seenText = (metres) => (metres >= 9999 ? '9999' : String(Math.round(metres / 100) * 100).padStart(4, '0'));
const mistOf = ({ visibilityM }) => (visibilityM < 5000 ? (visibilityM < 1000 ? 'FG' : 'BR') : null);

/** « BECMG AT0600 0100 FG »: at that hour. What DCS decides by itself has no hour: a remark. */
function trendsOf({ fog, autoFog }, startS) {
  if (autoFog) return ['RMK FG POSSIBLE'];
  const moments = [fog, ...(fog?.later ?? [])].map(fogAt);
  return (fog?.later ?? []).flatMap(({ atS }, i) => {
    const now = moments[i + 1],
      minutes = Math.round((startS + atS) / 60),
      hour = [Math.floor(minutes / 60) % 24, minutes % 60].map((n) => String(n).padStart(2, '0')).join('');
    return changeOf(moments[i], now) ? [`BECMG AT${hour} ${seenText(now.visibilityM)} ${mistOf(now) ?? 'NSW'}`] : [];
  });
}
