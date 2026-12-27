/** What is in the mission before the draw, as the generator needs it: what stands where, what threatens, whose airfield is whose. */

import { distance } from '../core/geo.js';
import { airbaseSides, countriesOfSides, groups } from '../core/views.js';
import { rangeOf, threatPoints } from './budget.js';
import { siteOf } from './clean.js';
import { DEFAULT_COUNTRY, LEVELS } from './templates.js';
import { circleOf, covers } from './threats.js';

const CONCERNS_WITHIN_M = 10000;
const SAME_PLACE_M = 100;
const HELICOPTER_BASE = /FARP|HELIPAD|PAD_|GG_TOP/i;

/**
 * @param {ReturnType<typeof import('./clean.js').clearLastDraw>} cleared the mission without the last draw
 * @param {object} terrain
 * @param {object} tables
 * @param {string} enemy the side that the players fight
 */
export function readMission({ state, kept, last, heldSides, signals }, terrain, tables, enemy) {
  const all = groups(state);
  const owners = airbaseSides(state);
  const airfields = terrain.airfields.map((a) => ({ ...a, side: sideOf(owners[a.id]), isKnown: a.id in owners }));
  const changedSites = new Set(all.filter((g) => g.meta && g.meta.touched).map(siteOf));
  const threats = all.filter((g) => g.side === enemy && !g.dead && g.category !== 'static')
    .map((g) => threatOf(g, Boolean(g.meta) && !changedSites.has(siteOf(g)), tables)).filter((t) => t.points > 0 || t.rangeM > 0);
  const near = threats.map((t) => ({ ...circleOf(t), points: t.points }));
  return {
    groups: all,
    /** Every name that starts a site of ours, or could be taken for one. */
    names: [...all.map((g) => g.name), ...kept.map((g) => g.meta.site || g.name)],
    airfields,
    threats,
    standing: all.flatMap((g) => g.units.map((u) => ({ x: u.x, y: u.y, category: g.category }))),
    keptSites: circlesOfSites(kept),
    keptUnits: kept.filter((g) => ['vehicle', 'static'].includes(g.category)).reduce((sum, g) => sum + g.units.length, 0),
    helicopterBases: all.filter(isHelicopterBase).map((g) => ({ x: g.x, y: g.y, side: g.side })),
    group: (id) => all.find((g) => g.id === id),
    countryOf: (side) => countryOf(side, countriesOfSides(state), tables),
    last, heldSides, signals,

    /** The slots that sites of the last draw still fill, when this draw strikes the same place. */
    filledAround: (objective) => new Set(last.objective && distance(last.objective, objective) < SAME_PLACE_M
      ? kept.map((g) => g.meta.slot).filter(Boolean) : []),

    /** The enemy groups already there whose weapons reach this place. */
    threatsOver: (point) => threats.filter((t) => covers(circleOf(t), point)),

    /** Points of the enemy groups already there that the players would meet at this place. */
    threatPointsAround: (point) => near.filter((t) => covers(t, point, CONCERNS_WITHIN_M)).reduce((sum, t) => sum + t.points, 0),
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

const sideOf = (owner) => (owner === 'blue' || owner === 'red' ? owner : null);

const radiusOf = (group) => Math.max(0, ...group.units.map((u) => distance(u, group)));

/** One circle around each group of ours that stays: no other site is drawn inside. */
const circlesOfSites = (kept) => kept.filter((g) => ['vehicle', 'static'].includes(g.category) && !g.followsRoads)
  .map((g) => ({ x: g.x, y: g.y, radiusM: radiusOf(g) }));

/** A template notes what it costs on its first group; once somebody changed one of its groups, each counts for its units. */
function threatOf(group, isAsPlaced, tables) {
  const isNoted = isAsPlaced && typeof group.meta.threatPoints === 'number';
  const points = isNoted ? group.meta.threatPoints : threatPoints(group.units, levelOf(group, tables), tables);
  return { id: group.id, x: group.x, y: group.y, radiusM: radiusOf(group), rangeM: rangeOf(group.units, tables), points };
}

/** The level its crews stand for, from their skill. */
export function levelOf(group, tables) {
  const skill = group.units[0] && group.units[0].skill;
  return LEVELS.find((level) => tables.templates.skills[level] === skill) || 'normal';
}
