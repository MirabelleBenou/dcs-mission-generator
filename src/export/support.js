/** The radar aircraft and the tankers of a side, for its briefing, its files and its map alone: who they are, where, on what frequency. */
import { calledAs, circuitOf, indicatedKt, postOf, supportKind, supportOf } from '../core/support.js';
import { KMH } from '../core/kinds.js';
import { groupById } from '../core/views.js';
import { headingFrom } from './projection.js';
import { modelOf } from './things.js';

const M_PER_NM = 1852;
const G = 9.81,
  EASY_TURN = Math.tan((30 * Math.PI) / 180);
const BLUE = '#1f5fbf',
  RED = '#c8102e';
/** Later than this after the start of the mission, the hour at which it is in its place is told. */
const LATE_S = 300;

/** Is it told here, in its own words, and not among the flights of the AI? One that goes round nowhere is told with them. */
const isTold = (state, side) => (group) => group.side === side && supportKind(state, group) !== null && circuitOf(state, group) !== null;
export const withoutSupport = (state, all) => all.filter((group) => !isTold(state, group.side)(group));

/**
 * @param {{ state: object, tables: object }} context
 * @param {import('../core/views.js').GroupView[]} all
 * @param {(point: { x: number, y: number }) => object} placeOf  where it is, in the words of the briefing
 * @returns {{ id: number, name: string, called: string, aircraft: string, kind: 'awacs' | 'tanker', gives: string[], mhz: number | null,
 *   modulation: 'AM' | 'FM', tacan: object | null, altM: number, knots: number, atS: number | null, escorts: string[],
 *   circuit: { from: object, to: object | null, headingDeg: number | null, lengthM: number | null, wideM: number } }[]}
 */
export function supportsToldOf(context, all, side, placeOf) {
  const { state, tables } = context;
  return all.filter(isTold(state, side)).map((group) => {
    const { kind, type, circuit, mhz, modulation, tacan, escortIds } = supportOf(context, group),
      { index, from, to, headingDeg, lengthM, altM, speedKmh } = circuit,
      { etaS } = group.route[index];
    return {
      ...{ id: group.id, name: group.name, called: calledAs(group) || group.name, aircraft: modelOf(tables, type), kind },
      gives: postOf(tables, type)?.gives ?? [],
      ...{ mhz, modulation, tacan: kind === 'tanker' ? tacan : null, altM, knots: Math.round(indicatedKt(speedKmh, altM)) },
      atS: etaS > LATE_S ? etaS : null,
      escorts: escortIds.map((id) => groupById(state, id).name),
      circuit: { from: placeOf(from), to: to && placeOf(to), headingDeg, lengthM, wideM: (2 * (speedKmh / KMH) ** 2) / (G * EASY_TURN) },
    };
  });
}

// ---------------------------------------------------------------- the briefing

/** What each one does, and where: one line for each, after those that work together. */
export const supportLines = ({ support = [], startS }, words) =>
  support.map((one) => [`team.support.${one.id}`, textOf(one, words, startS)]);

function textOf({ called, aircraft, kind, gives, altM, knots, atS, escorts, circuit }, words, startS) {
  const { from, to, headingDeg, lengthM } = circuit,
    how = gives.length ? words.say(`support.gives.${gives.length > 1 ? 'both' : gives[0]}`) : '';
  const level = { altitude: words.metres(Math.round(altM / 10) * 10), knots };
  const where = to
    ? words.say('support.oval', { length: words.distance(lengthM), to: words.heading(headingDeg), back: words.heading(headingDeg + 180),
      from: from.mgrs ?? '', end: to.mgrs ?? '', ...level })
    : words.say('support.circle', { from: from.mgrs ?? '', ...level });
  return [
    words.say(`support.${kind}`, { flight: called, aircraft, how }),
    where,
    atS !== null && words.say('support.from', { time: words.time(startS + atS) }),
    escorts.length > 0 && words.say('support.escort', { flights: words.list(escorts) }),
  ].filter(Boolean).join(' ');
}

const tacanText = ({ channel, band, callsign }) => `TACAN ${[`${channel}${band}`, callsign].filter(Boolean).join(' ')}`;

/** Its frequency and its beacon, in one line. */
export const supportFrequencies = ({ support = [] }, words) => support.flatMap(({ id, called, kind, mhz, modulation, tacan }) => {
  const parts = [mhz !== null && `${words.number(mhz, 3)} MHz ${modulation}`, tacan && tacanText(tacan)].filter(Boolean);
  return parts.length ? [[`frequencies.support.${id}`, words.say(`frequencies.${kind}`, { flight: called, list: parts.join(', ') })]] : [];
});

/** Its name in a table of frequencies: « Texaco 1, ravitailleur, TACAN 51Y TEX ». */
export const supportLabel = ({ called, kind, tacan }, words) =>
  [words.say(`support.label.${kind}`, { flight: called }), tacan && tacanText(tacan)].filter(Boolean).join(', ');

// ---------------------------------------------------------------- the files

/** For the package of the flights. The readers of today pass over it. @param {(place: object) => object} latLonOf */
export const packedSupport = ({ support = [], startS }, words, latLonOf) => support.map((one) => ({
  groupName: one.name,
  callsign: one.called,
  aircraft: one.aircraft,
  role: one.kind,
  ...(one.gives.length && { gives: one.gives }),
  frequency: one.mhz,
  modulation: one.modulation,
  tacan: one.tacan,
  altitudeM: Math.round(one.altM),
  indicatedKnots: one.knots,
  circuit: { from: latLonOf(one.circuit.from), to: one.circuit.to && latLonOf(one.circuit.to) },
  text: words.typeset(textOf(one, words, startS)),
}));

/**
 * Its circuit as an item of a layer of Mission Plan: an orbit, whose first leg comes to its place, or a ring.
 * @param {(place: object) => { lat: number, lon: number }} latLonOf
 */
export function supportItem(one, side, latLonOf) {
  const { from, to, wideM } = one.circuit,
    ink = { color: side === 'red' ? RED : BLUE, lineWidth: 2, dash: 'dash', filled: false },
    tacan = one.tacan ? ` ${one.tacan.channel}${one.tacan.band}` : '',
    name = `${one.called}${one.mhz === null ? '' : ` ${one.mhz.toFixed(3)}`}${tacan}`;
  if (!to) return { type: 'circle', name, ...latLonOf(from), radiusNm: wideM / 2 / M_PER_NM, showName: true, ...ink };
  const [start, end] = [from, to].map(latLonOf);
  return { type: 'orbit', name, ...end, lat2: start.lat, lon2: start.lon, brg: headingFrom(start, end), widthNm: wideM / M_PER_NM,
    clockwise: false, ...ink };
}
