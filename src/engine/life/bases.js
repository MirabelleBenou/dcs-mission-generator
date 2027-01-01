/** The bases that are given life: whose they are, in what country, and where the players stand there. */
import { lifeDeckOf } from '../../core/deck-room.js';
import { distance } from '../../core/geo.js';
import { countryHas, countryInfo } from '../../core/tables.js';
import { airbaseSides, clock, countriesOfSides, groups } from '../../core/views.js';
import { isPad } from '../pads.js';

/** This close to a pad, a flight that starts on the grass is of that base. */
const BESIDE_PAD_M = 1000;
/** Pads that are closer than that to one another are one base. */
const SAME_BASE_M = 600;

/**
 * @typedef {object} LifeBase
 * @property {'airfield'|'pad'|'ship'} kind
 * @property {number} id of the airfield in DCS, of the unit of a pad or of a ship
 * @property {string} name @property {number} x @property {number} y
 * @property {'blue'|'red'} side @property {string} country that of the things that are put there
 * @property {object[]} flights views of the flights of its side that start there
 * @property {number} players how many seats are taken there
 * @property {object} [field] the airfield of the terrain @property {object} [group] the pad or the ship, as a view
 * @property {object[]} [pads] the units of all the pads of that base @property {string} [type] that of a ship
 */

const isFlight = ({ category }) => category === 'plane' || category === 'helicopter';
const keyOf = (kind, id) => `${kind} ${id}`;

/**
 * @returns {{ bases: LifeBase[], told: { code: string, params: object }[] }} those of the players first, the busiest first
 */
export function basesFor(asked, { state, terrain, tables, level }) {
  const all = groups(state), sides = airbaseSides(state), members = countriesOfSides(state), known = new Map();
  const year = Number(clock(state).date.slice(0, 4));
  const add = (kind, id, one) => known.get(keyOf(kind, id))
    ?? known.set(keyOf(kind, id), { kind, id, flights: [], players: 0, side: null, ...one }).get(keyOf(kind, id));
  for (const field of terrain?.airfields ?? []) {
    const owner = sides[field.id];
    add('airfield', field.id, { name: field.name, x: field.x, y: field.y, field, side: owner === 'neutrals' ? null : owner ?? null });
  }
  for (const group of all.filter((one) => isPad(one) || one.category === 'ship')) {
    const kind = group.category === 'ship' ? 'ship' : 'pad';
    for (const unit of group.units.filter(({ kind: of }) => kind === 'ship' || of === 'Heliports')) {
      const isSame = (one) => one.pads && one.side === group.side && distance(one, unit) < SAME_BASE_M;
      const same = kind === 'pad' && [...known.values()].find(isSame);
      if (same) known.set(keyOf(kind, unit.id), same).get(keyOf(kind, unit.id)).pads.push(unit);
      else add(kind, unit.id, { name: kind === 'ship' ? unit.name : group.name, x: unit.x, y: unit.y, side: group.side, group,
        ...(kind === 'pad' ? { pads: [unit] } : { type: unit.type }) });
    }
  }
  const pads = [...new Set(known.values())].filter(({ kind }) => kind === 'pad');
  const baseOf = (group) => {
    const [start] = group.route;
    if (start?.airbaseId) return known.get(keyOf('airfield', start.airbaseId));
    if (start?.padUnitId) return known.get(keyOf('pad', start.padUnitId)) ?? known.get(keyOf('ship', start.padUnitId));
    if (!start || start.type === 'turningPoint') return undefined;
    return pads.filter((pad) => pad.side === group.side && distance(pad, group) < BESIDE_PAD_M)
      .sort((a, b) => distance(a, group) - distance(b, group))[0];
  };
  for (const group of all.filter(isFlight)) {
    const base = baseOf(group);
    if (!base || (base.side && base.side !== group.side)) continue;
    base.flights.push(group);
    base.players += group.players;
    base.side ??= group.side;
  }
  const taken = chosenOf(asked, [...new Set(known.values())], known, level, tables);
  const context = { members, tables, theatre: state.theatre, year };
  const bases = taken.map((base) => ({ ...base, side: base.side ?? asked.side ?? null }))
    .filter(({ side }) => side === 'blue' || side === 'red').map((base) => ({ ...base, country: countryOf(base, context) }));
  if (bases.length) return { bases, told: [] };
  const code = taken.length ? 'NO_SIDE' : asked.where === 'chosen' ? 'NO_BASE_CHOSEN' : 'NO_BASE_OF_PLAYERS';
  return { bases, told: [{ code, params: {} }] };
}

/**
 * Those that were shown, all of them; else as many as the level takes, and as many ships besides: those that flights use, then those whose
 * deck we know.
 */
function chosenOf({ where, chosen = [], side, kinds }, all, known, level, tables) {
  if (where === 'chosen') {
    return [...new Set(chosen.map(({ airbaseId, padId, shipId }) => known.get(airbaseId ? keyOf('airfield', airbaseId)
      : padId ? keyOf('pad', padId) : keyOf('ship', shipId))))].filter(Boolean);
  }
  const seated = all.filter(({ players }) => players > 0).sort((a, b) => b.players - a.players);
  // without any player yet, those that somebody prepared for them: the bases of the flights, and the pads
  const ours = seated.length ? seated : all.filter(({ kind, flights }) => flights.length > 0 || kind === 'pad');
  const [first] = ours, own = side ?? first?.side;
  const others = where === 'side' && own ? all.filter((base) => base.side === own && !base.players && base.kind !== 'ship')
    .sort((a, b) => b.flights.length - a.flights.length || (first ? distance(a, first) - distance(b, first) : a.id - b.id)) : [];
  const ashore = [...new Set([...ours, ...others])].filter(({ kind }) => kind !== 'ship').slice(0, level.bases);
  if (!kinds.includes('decks')) return ashore;
  const ships = all.filter((base) => base.kind === 'ship' && (!own || base.side === own) && (base.flights.length > 0
    || lifeDeckOf(tables, base.type))).sort((a, b) => b.players - a.players || b.flights.length - a.flights.length || a.id - b.id);
  return [...ashore, ...ships.slice(0, level.bases)];
}

/**
 * The country of a base: that of those who fly from it, as long as it is a real one; else the first of those that the table gives the side
 * on this map that the mission has on that side. A joint task force flies everything: nobody would recognise whose base it is.
 */
function countryOf({ flights, side, group, type }, { members, tables, theatre, year }) {
  const isReal = (name) => !tables.life.joint.includes(name);
  const own = [...flights].sort((a, b) => b.players - a.players).map(({ country }) => country).concat(group ? [group.country] : []);
  const real = own.find(isReal);
  if (real) return real;
  const isMember = (name) => members[side].includes(countryInfo(tables, name)?.id);
  const hosts = [...(tables.life.hosts[theatre]?.[side] ?? []), ...tables.life.hosts.any[side]];
  const host = hosts.find(({ country, from = 0, until = Infinity }) => year >= from && year <= until && isMember(country));
  // a ship says itself whose it is: a country that never had one does not take it over
  if (type && !(host && countryHas(tables, host.country, 'ship', type))) return group.country;
  return host?.country ?? own[0] ?? tables.life.joint.find(isMember) ?? tables.life.hosts.any[side][0].country;
}
