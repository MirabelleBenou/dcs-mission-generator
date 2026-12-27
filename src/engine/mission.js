/** What is already in the mission, as the generator needs it: what stays, what threatens, whose airfield is whose. */

import { distance } from '../core/geo.js';
import { airbaseSides, countriesOfSides, groups } from '../core/views.js';
import { rangeOf, threatPoints } from './budget.js';
import { DEFAULT_COUNTRY, LEVELS } from './templates.js';

const CONCERNS_WITHIN_M = 10000;
const HELICOPTER_BASE = /FARP|HELIPAD|PAD_|GG_TOP/i;

/** A group of an earlier draw that nobody touched is drawn again; every other one stays where it is. */
const isRedrawn = (group) => Boolean(group.meta) && group.meta.source === 'generated' && !group.meta.touched && !group.meta.locked;

/**
 * @param {object} state
 * @param {object} terrain
 * @param {object} tables
 * @param {{ enemy: string, keep: number|undefined }} who keep: a group that stays although it was drawn, because the user chose it
 */
export function readMission(state, terrain, tables, { enemy, keep }) {
  const all = groups(state);
  const removed = all.filter((g) => isRedrawn(g) && g.id !== keep);
  const gone = new Set(removed.map((g) => g.id));
  const staying = all.filter((g) => !gone.has(g.id));
  const owners = airbaseSides(state);
  const lent = basesOf(removed, staying);
  const airfields = terrain.airfields.map((a) => ({ ...a, side: lent.has(a.id) ? null : sideOf(owners[a.id]), lent: lent.has(a.id) }));
  const threats = staying.filter((g) => g.side === enemy && !g.dead && g.category !== 'static').map((g) => threatOf(g, tables))
    .filter((t) => t.points > 0 || t.rangeM > 0);
  return {
    staying,
    removedIds: removed.map((g) => g.id),
    names: new Set(staying.map((g) => g.name)),
    airfields,
    threats,
    standing: staying.flatMap((g) => g.units.map((u) => ({ x: u.x, y: u.y, category: g.category }))),
    helicopterBases: staying.filter(isHelicopterBase).map((g) => ({ x: g.x, y: g.y, side: g.side })),
    group: (id) => staying.find((g) => g.id === id),
    countryOf: (side) => countryOf(side, countriesOfSides(state), tables),
    hasSide: (side) => airfields.some((a) => a.side === side),
    /** The airfields a side may fly from: its own, or the neutral ones while it has none. */
    basesFor: (side) => {
      const own = airfields.filter((a) => a.side === side);
      return own.length ? [...own, ...airfields.filter((a) => a.lent)] : airfields.filter((a) => a.side === null);
    },
    nearestAirfieldM: (point, side) => Math.min(...airfields.filter((a) => a.side === side).map((a) => distance(a, point))),

    /** The enemy groups already there whose weapons reach this place. */
    threatsOver: (point) => threats.filter((t) => distance(t, point) <= t.rangeM),

    /** Points of the enemy groups already there that the players would meet at this place. */
    threatPointsAround: (point) => threats
      .filter((t) => distance(t, point) <= t.rangeM + CONCERNS_WITHIN_M)
      .reduce((sum, t) => sum + t.points, 0),
  };
}

/** The joint task force of a side owns every type. If the mission put it on the other side, the country with the most vehicles serves. */
function countryOf(side, members, { countries }) {
  const joint = DEFAULT_COUNTRY[side];
  const other = side === 'blue' ? 'red' : 'blue';
  if (!members[other].includes(countries.countries[joint].id)) return joint;
  const own = Object.entries(countries.countries).filter(([, c]) => members[side].includes(c.id));
  return own.length ? own.reduce((a, b) => (b[1].vehicles.length > a[1].vehicles.length ? b : a))[0] : joint;
}

const isHelicopterBase = (g) => g.category === 'static' && g.units.some((u) => HELICOPTER_BASE.test(u.type));

/** The airfields that only took a side for a flight that is drawn again: the next draw must find the map as the first one did. */
function basesOf(removed, staying) {
  const idsOf = (list) => new Set(list.map((g) => g.route.length && g.route[0].airbaseId).filter(Boolean));
  const kept = idsOf(staying);
  return new Set([...idsOf(removed)].filter((id) => !kept.has(id)));
}

const sideOf = (owner) => (owner === 'blue' || owner === 'red' ? owner : null);

function threatOf(group, tables) {
  const known = group.meta && typeof group.meta.threatPoints === 'number' && !group.meta.touched;
  const points = known ? group.meta.threatPoints : threatPoints(group.units, levelOf(group, tables), tables);
  return { id: group.id, x: group.x, y: group.y, rangeM: rangeOf(group.units, tables), points };
}

/** The level its crews stand for, from their skill. */
function levelOf(group, tables) {
  const skill = group.units[0] && group.units[0].skill;
  return LEVELS.find((level) => tables.templates.skills[level] === skill) || 'normal';
}
