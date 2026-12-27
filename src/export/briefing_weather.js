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

export function weatherLines({ weather }, words) {
  if (weather.dynamic) return [['weather.sky', words.say('weather.dynamic')]];
  const { fog, dust } = weather,
    lines = [
      ['weather.sky', skyText(words, weather)],
      ['weather.wind', windText(words, weather.winds)],
      ['weather.air', airText(words, weather)],
    ];
  if (fog) {
    const values = { visibility: words.distance(fog.visibilityM), thickness: words.metres(fog.thicknessM) };
    lines.push(['weather.fog', words.say('weather.fog', values)]);
  }
  if (dust) lines.push(['weather.dust', words.say('weather.dust', { visibility: words.distance(dust.visibilityM) })]);
  return lines;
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
 * the mission, as HQ writes it. Nothing for a dynamic weather, which nobody can foretell.
 */
export function metarOf({ weather, date, startS }) {
  if (weather.dynamic) return '';
  const two = (n) => String(n).padStart(2, '0'),
    { fog, dust, temperatureC, qnhHpa, cloudBaseM } = weather,
    [low] = weather.winds,
    { cover, falls } = skyOf(weather);
  const minutes = Math.floor(startS / 60),
    knots = knotsOf(low),
    ten = (Math.round(low.fromDeg / 10) * 10) % 360 || 360,
    seen = Math.min(fog?.visibilityM ?? 9999, dust?.visibilityM ?? 9999, 9999),
    celsius = Math.round(temperatureC);
  const parts = [
    `${date.slice(8)}${two(Math.floor(minutes / 60) % 24)}${two(minutes % 60)}Z`,
    knots ? `${String(ten).padStart(3, '0')}${two(knots)}KT` : '00000KT',
    seen >= 9999 ? '9999' : String(Math.round(seen / 100) * 100).padStart(4, '0'),
    falls && PHENOMENA[falls],
    fog && fog.visibilityM < 5000 && (fog.visibilityM < 1000 ? 'FG' : 'BR'),
    dust && 'DU',
    cover === 'clear' && 'NSC',
    COVERS[cover] && COVERS[cover] + String(Math.round(cloudBaseM / M_PER_100_FT)).padStart(3, '0'),
    `${celsius < 0 ? 'M' : ''}${two(Math.abs(celsius))}/XX`,
    `Q${String(Math.round(qnhHpa)).padStart(4, '0')}`,
  ];
  return parts.filter(Boolean).join(' ');
}
