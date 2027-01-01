/** What is in the mission before the draw, as the generator needs it: what stands where, what threatens, whose airfield is whose. */

import { distance } from '../core/geo.js';
import { airbaseSides, countriesOfSides, groups } from '../core/views.js';
import { siteOf } from './clean.js';
import { decksIn } from './decks.js';
import { isPad } from './pads.js';
import { DEFAULT_COUNTRY } from './templates.js';
import { CONCERNS_WITHIN_M } from '../core/limits.js';
import { circleOf, covers, radiusOf, threatOf } from '../core/threats.js';

const SAME_PLACE_M = 100;
const HELICOPTER_BASE = /FARP|HELIPAD|PAD_|GG_TOP/i;

/**
 * @param {ReturnType<typeof import('./clean.js').clearLastDraw>} cleared the mission without the last draw
 * @param {object} terrain
 * @param {object} tables
 * @param {string} enemy the side that the players fight
 */
export function readMission({ state, kept, last, fromSunk = [], heldSides, signals, fights = [], lifts = [] }, terrain, tables, enemy) {
  const all = groups(state);
  const owners = airbaseSides(state);
  const airfields = terrain.airfields.map((a) => ({ ...a, side: sideOf(owners[a.id]), isKnown: a.id in owners }));
  const changedSites = new Set(all.filter((g) => g.meta && g.meta.touched).map(siteOf));
  const threats = all.filter((g) => g.side === enemy && !g.dead && g.category !== 'static')
    .map((g) => threatOf(g, Boolean(g.meta) && !changedSites.has(siteOf(g)), tables)).filter((t) => t.points > 0 || t.rangeM > 0);
  // ships that the author put at sea take nothing from what is left to place on the ground: the check of the budget counts them apart
  const atSea = new Set(all.filter((g) => g.category === 'ship').map((g) => g.id));
  const near = threats.filter((t) => !atSea.has(t.id)).map((t) => ({ ...circleOf(t), points: t.points }));
  return {
    groups: all,
    /** Every name that starts a site of ours, or could be taken for one. */
    names: [...all.map((g) => g.name), ...kept.map((g) => g.meta.site || g.name)],
    airfields,
    decks: decksIn(all, tables),
    threats,
    standing: all.flatMap((g) => g.units.map((u) => ({ x: u.x, y: u.y, category: g.category }))),
    keptSites: circlesOfSites(kept),
    /** The men of the last draw who wait to be taken, and that somebody holds where they are. */
    keptMen: kept.filter((g) => g.meta.slot === 'pickup' && g.category === 'vehicle' && !g.dead),
    keptUnits: kept.filter((g) => ['vehicle', 'static'].includes(g.category)).reduce((sum, g) => sum + g.units.length, 0),
    pads: all.filter(isPad).map((g) => (
      { id: g.units.find(({ kind }) => kind === 'Heliports').id, x: g.x, y: g.y, side: g.side, name: g.name })),
    helicopterBases: all.filter(isHelicopterBase).map((g) => ({ x: g.x, y: g.y, side: g.side })),
    group: (id) => all.find((g) => g.id === id),
    /** The same as it was before the draw took its ship away. */
    groupBefore: (id) => fromSunk.find((g) => g.id === id) ?? all.find((g) => g.id === id),
    countryOf: (side) => countryOf(side, countriesOfSides(state), tables),
    last, heldSides, signals, fights,
    /** Whom a flight that keeps its way takes, and where: `{ troops, from, to }`, or null. */
    liftOf: ({ group }) => {
      const lift = group && lifts.find(({ flightId }) => flightId === group.id);
      const troops = lift?.troops.filter((id) => all.some((g) => g.id === id)) ?? [];
      return troops.length ? { ...lift, troops } : null;
    },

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
export function countryOf(side, members, { countries }) {
  const joint = DEFAULT_COUNTRY[side];
  const other = side === 'blue' ? 'red' : 'blue';
  if (!members[other].includes(countries.countries[joint].id)) return joint;
  const own = Object.entries(countries.countries).filter(([, c]) => members[side].includes(c.id));
  return own.length ? own.reduce((a, b) => (b[1].vehicles.length > a[1].vehicles.length ? b : a))[0] : joint;
}

const isHelicopterBase = (g) => g.category === 'static' && g.units.some((u) => HELICOPTER_BASE.test(u.type));

const sideOf = (owner) => (owner === 'blue' || owner === 'red' ? owner : null);

/** One circle around each group of ours that stays: no other site is drawn inside. */
const circlesOfSites = (kept) => kept.filter((g) => ['vehicle', 'static'].includes(g.category) && !g.followsRoads)
  .map((g) => ({ x: g.x, y: g.y, radiusM: radiusOf(g) }));
