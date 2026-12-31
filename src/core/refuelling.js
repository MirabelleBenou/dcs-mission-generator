/**
 * Who can take fuel in flight from which tanker: with a boom or a basket, and at what speed and height. The DCS editor does not look at it:
 * it lets every aircraft that can refuel be told to, and the flight then goes without. What the table does not know is said as such.
 *
 * @typedef {'boom' | 'basket'} Fuelling
 * @typedef {{ can: boolean | null, why: 'other' | 'never' | 'type' | 'tanker' | null }} Fit  `can`: null when nobody knows, `why` then says
 *   what is not known: how the `type` takes fuel, or whether the `tanker` gives it that way; when it cannot, the tanker gives it the
 *   `other` way, or the type `never` takes any
 */
import { isAircraft } from './kinds.js';
import { circuitOf, indicatedKt, postOf, supportKind, supports, trueKmh } from './support.js';
import { groups, tasksAt } from './views.js';

/** How a type takes fuel in flight: `boom`, `basket`, `none`, or null when we do not know. @param {string} type */
export function takesWith({ airSupport: { takes }, aircraft }, type) {
  if (Object.hasOwn(takes, type)) return takes[type];
  return aircraft.types[type]?.helicopter ? 'none' : null; // no helicopter of DCS takes any in flight
}

/** @param {string} tankerType @param {string} type @returns {Fit} */
export function fitOf(tables, tankerType, type) {
  const takes = takesWith(tables, type),
    { gives = [], unsure = [] } = postOf(tables, tankerType) ?? {};
  if (takes === 'none') return { can: false, why: 'never' };
  if (takes === null) return { can: null, why: 'type' };
  if (gives.includes(takes)) return { can: true, why: null };
  return !gives.length || unsure.includes(takes) ? { can: null, why: 'tanker' } : { can: false, why: 'other' };
}

/**
 * What keeps a type from staying behind a tanker that flies like this, or null: nothing does, or nobody knows what the type holds.
 * @param {{ altM: number, speedKmh: number }} circuit
 * @returns {{ why: 'fast' | 'slow' | 'high', knots: number, limits: { low: number, high: number, topM: number } } | null}
 */
export function outOfReach({ airSupport: { holds } }, type, { altM, speedKmh }) {
  if (!Object.hasOwn(holds, type)) return null;
  const [low, high, topM] = holds[type],
    knots = Math.round(indicatedKt(speedKmh, altM)),
    why = altM > topM ? 'high' : knots > high ? 'fast' : knots < low ? 'slow' : null;
  return why && { why, knots, limits: { low, high, topM } };
}

/**
 * The flights of its side, by what a tanker is to them. Tankers and radar aircraft are left out: they are there to serve.
 * @returns {{ group: import('./views.js').GroupView, fit: Fit, takes: Fuelling | 'none' | null, reach: ReturnType<typeof outOfReach> }[]}
 */
export function clientsOf({ state, tables }, tanker) {
  const circuit = circuitOf(state, tanker),
    [{ type: tankerType }] = tanker.units;
  const isFlight = (group) => isAircraft(group.category) && group.side === tanker.side && !group.dead && group.units.length > 0;
  return groups(state)
    .filter((group) => isFlight(group) && !supportKind(state, group))
    .map((group) => {
      const [{ type }] = group.units,
        fit = fitOf(tables, tankerType, type),
        reach = fit.can === false || !circuit ? null : outOfReach(tables, type, circuit);
      return { group, fit, takes: takesWith(tables, type), reach };
    });
}

// ---------------------------------------------------------------- the tankers that some aircraft need

/** Does this type take fuel in flight, as far as we know? */
export const isRefuelled = (tables, type) => ['boom', 'basket'].includes(takesWith(tables, type));

/**
 * The tankers for these aircraft, among those that a side has: one when it gives fuel to all of them, else one for each way of taking it.
 * With nobody to serve, the first one will do.
 * @template {{ type: string }} T
 * @param {T[]} tankers  as `supportTypes` gives them @param {string[]} types  of the aircraft
 * @returns {{ casts: (T & { clients: string[] })[], without: string[] }}  `without`: those that none of these tankers serves
 */
export function castTankers(tables, tankers, types) {
  const takers = [...new Set(types)].filter((type) => isRefuelled(tables, type)),
    castFor = (clients) => {
      const tanker = tankers.find((one) => clients.every((type) => fitOf(tables, one.type, type).can));
      return tanker && { ...tanker, clients };
    };
  const one = castFor(takers);
  if (one || !takers.length) return { casts: one ? [one] : [], without: [] };
  const ways = [...new Set(takers.map((type) => takesWith(tables, type)))],
    clientsBy = ways.map((way) => takers.filter((type) => takesWith(tables, type) === way)),
    parts = clientsBy.map((clients) => ({ clients, cast: castFor(clients) }));
  return { casts: parts.flatMap(({ cast }) => cast ?? []), without: parts.flatMap(({ clients, cast }) => (cast ? [] : clients)) };
}

/**
 * The height and the speed at which a tanker is of use to these aircraft; nothing when its usual ones will do. When no speed suits them
 * all, the first ones count.
 * @returns {{ altM?: number, speedKmh?: number }}
 */
export function levelFor(tables, tankerType, types) {
  const { holds } = tables.airSupport,
    { altM: usualM, knots: usualKt, hold, topM } = postOf(tables, tankerType);
  const [low, high, mostM] = types.filter((type) => Object.hasOwn(holds, type)).map((type) => holds[type])
    .reduce((held, [least, most, top]) => {
      const both = [Math.max(held[0], least), Math.min(held[1], most), Math.min(held[2], top)];
      return both[0] > both[1] ? held : both;
    }, [...hold, topM]);
  const knots = Math.min(high, Math.max(low, usualKt)),
    altM = Math.min(usualM, mostM);
  return knots === usualKt && altM === usualM ? {} : { altM, speedKmh: Math.round(trueKmh(knots, altM)) };
}

// ---------------------------------------------------------------- the checks

const isToldToRefuel = (state, { id, category, route }) => category === 'plane'
  && route.some((point, index) => point.tasks && tasksAt(state, id, index).some(({ task, enabled }) => task === 'refuel' && enabled));
const refsOf = (...found) => found.map(({ id }) => ({ kind: 'group', id }));

/** The flights that are told to take fuel, with the tankers of their side. Those of a file count as soon as either was changed here. */
function askers({ state, ours }) {
  const tankers = supports(state).filter((group) => supportKind(state, group) === 'tanker'),
    mine = new Set(ours);
  return groups(state)
    .filter((group) => !group.dead && group.units.length > 0 && isToldToRefuel(state, group))
    .map((group) => ({ group, tankers: tankers.filter(({ id, side }) => side === group.side && id !== group.id) }))
    .filter(({ group, tankers: theirs }) => mine.has(group) || theirs.some((tanker) => mine.has(tanker)));
}

/** A flight that is told to take fuel, and that nobody of its side can give any. */
export function noTanker(ctx) {
  const { tables } = ctx;
  return askers(ctx).flatMap(({ group, tankers }) => {
    const [{ type }] = group.units,
      takes = takesWith(tables, type),
      fits = tankers.map((tanker) => fitOf(tables, tanker.units[0].type, type));
    if (fits.some(({ can }) => can)) return [];
    const why = takes === 'none' ? 'never' : !tankers.length ? 'none' : fits.every(({ can }) => can === false) ? 'other' : null;
    if (why) return [{ params: { name: group.name, type, why, takes }, refs: refsOf(group) }];
    return [{ unknown: [takes === null ? type : tankers[0].units[0].type], refs: refsOf(group) }];
  });
}

/** A tanker that suits it, and flies where the flight cannot stay behind: none of those that suit does better. */
export function tankerOutOfReach(ctx) {
  const { state, tables } = ctx;
  return askers(ctx).flatMap(({ group, tankers }) => {
    const [{ type }] = group.units,
      fit = tankers.filter((tanker) => fitOf(tables, tanker.units[0].type, type).can);
    const seen = fit.map((tanker) => ({ tanker, circuit: circuitOf(state, tanker) })).filter(({ circuit }) => circuit)
      .map(({ tanker, circuit }) => ({ tanker, circuit, reach: outOfReach(tables, type, circuit) }));
    if (!seen.length || seen.some(({ reach }) => !reach)) return [];
    const [{ tanker, circuit, reach: { why, knots, limits } }] = seen;
    return [{ params: { name: group.name, type, tanker: tanker.name, why, knots, altM: Math.round(circuit.altM), ...limits },
      refs: refsOf(group, tanker) }];
  });
}
