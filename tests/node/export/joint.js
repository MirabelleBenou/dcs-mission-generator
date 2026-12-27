/** A mission of several flights, with what the generator will note of it: written by hand from the contract, hours and all. */
import { withMeta } from '../../../src/core/state.js';
import { groups } from '../../../src/core/views.js';
import { GOAL, ROUTE, defended } from './missions.js';

const [TAFTANAZ, PALMYRA] = [38, 28];
const PALMYRA_AT = { x: -56000, y: 185000 };
const near = (north, east) => ({ x: GOAL.x + north, y: GOAL.y + east });

/** H, in seconds from the start of the mission: the helicopters are over the objective. */
export const H_S = 3000;
const OVER_S = ROUTE.find(({ name }) => name === 'OBJ').etaS;

/** `hours`: engines, take-off, over its place, away from it, in minutes around H; `at`: its place. */
const PLANES = [
  { name: 'FALCON 1', type: 'F-16C_50', role: 'sead', task: 'SEAD', at: near(9000, 16000), hours: [-44, -34, -12, 10] },
  { name: 'MIRAGE 1', type: 'Mirage-F1CE', role: 'cap', task: 'CAP', at: near(26000, 9000), hours: [-47, -37, -15, 20] },
  { name: 'PHANTOM 1', type: 'F-4E-45MC', role: 'strike', task: 'Ground Attack', at: near(300, 200), hours: [-37, -27, -5, -4] },
];
const HINDS = { name: 'HIND 1', type: 'Mi-24P', role: 'strike', hours: [-43, -33, 0, 2] };
const isStrike = ({ role }) => role === 'strike';

/**
 * Phantoms, Mirages and Falcons around four Hinds. In the package, the flights come in the order of the cards, not in that of the hours.
 * @param {{ ai?: string[], noted?: (flight: object) => object }} [options]  `ai`: the names of the flights that nobody flies; `noted`
 *   changes what is noted of each flight
 * @returns {{ m: import('./missions.js').Mission, ids: Record<string, number> }}
 */
export function joint({ ai = [], noted = (flight) => flight, ...options } = {}) {
  const m = defended({ startS: 7.5 * 3600, title: 'QUATRE VENTS', ...options }),
    minutes = (n) => H_S + n * 60,
    sites = new Map(groups(m.state).map(({ name, id }) => [name, id]));
  const fly = (flight, count, route, rest) => m.flight('blue', flight.name, flight.type, count, route, { task: flight.task, ...rest });
  const ids = { [HINDS.name]: fly(HINDS, 4, ROUTE.map((p) => ({ ...p, etaS: p.etaS + H_S - OVER_S })), { base: TAFTANAZ, task: 'CAS' }) };
  for (const flight of PLANES) {
    const [, off, on, away] = flight.hours,
      high = { altM: 4000, speedKmh: 780 };
    const route = [
      { ...PALMYRA_AT, etaS: minutes(off) },
      { ...flight.at, name: isStrike(flight) ? 'OBJ' : 'WP1', etaS: minutes(on), ...high },
      { ...near(14000, 30000), name: 'WP2', etaS: minutes(away), ...high },
      { ...PALMYRA_AT, etaS: minutes(away + 15), ...high },
    ];
    ids[flight.name] = fly(flight, 2, route, { base: PALMYRA, player: !ai.includes(flight.name) });
  }
  const flights = [HINDS, ...PLANES].map((flight, i) => {
    const { name, type, role } = flight,
      [startS, takeOffS, onStationS, untilS] = flight.hours.map(minutes);
    const who = { slot: `flight${i + 1}`, name, type, count: i ? 2 : 4, role, crew: ai.includes(name) ? 'ai' : 'players' };
    return noted({
      ...{ ...who, base: '', why: [], startS, takeOffS, onStationS, untilS },
      ...(isStrike(flight) && { atS: onStationS }),
      ...(role === 'sead' && { targetId: sites.get('Falcon nest') }),
    });
  });
  const slots = Object.fromEntries(flights.map(({ slot, name }) => [slot, [ids[name]]]));
  m.state = withMeta(m.state, {
    generator: { order: { side: 'blue' }, tries: {}, slots, refused: [], summary: { package: { atS: H_S, flights } } },
  });
  return { m, ids };
}
