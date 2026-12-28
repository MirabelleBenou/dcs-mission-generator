/** The settings of a group given to others, section by section: the group that they come from does not change. */
import { assign, get, list } from '../lua.js';
import { findGroup, mapUnits, saveGroup } from '../edit.js';
import { requireHeld } from '../locks.js';
import { MARCH_FORMATIONS } from '../route.js';
import { groupById } from '../views.js';
import { isAircraft } from '../kinds.js';
import { Refusal } from '../refusal.js';
import { ID, REFUSALS, defineOp, fields, runChecked } from './define.js';
import { arrangeUnits } from './turn.js';
import { setGroup } from './groups.js';
import { setUnit } from './units.js';
import { setRoute } from './waypoints.js';

const USUAL_ORDERS = { roe: 2, alarm: 0, dispersalS: 0, immortal: false, invisible: false };
/** Who can be told what: a flight has other rules of engagement, and what one cannot be told it cannot give either. */
const TOLD = { roe: ['vehicle', 'ship'], alarm: ['vehicle', 'ship'], dispersalS: ['vehicle'] };

/** What a group is told, the usual where it is told nothing; without what means nothing for one of the two, or changes nothing. */
function ordersFor(from, to) {
  const wanted = Object.keys(USUAL_ORDERS)
    .filter((name) => !TOLD[name] || [from, to].every(({ category }) => TOLD[name].includes(category)))
    .map((name) => [name, from.orders[name] ?? USUAL_ORDERS[name]])
    .filter(([name, value]) => value !== (to.orders[name] ?? USUAL_ORDERS[name]));
  return Object.fromEntries(wanted);
}

/**
 * The points of a route after its start. An aircraft goes where the other goes; what drives or sails takes the same way from its own place.
 */
function pointsFor(from, to) {
  const flies = isAircraft(from.category),
    by = flies ? { x: 0, y: 0 } : { x: to.x - from.x, y: to.y - from.y };
  return from.route.slice(1).map(({ x, y, name, type, altM, altRef, speedKmh, etaS, timeLocked, formation, airbaseId, padUnitId }) => ({
    pos: { x: x + by.x, y: y + by.y },
    ...(name && { name }),
    ...(flies && { type, altM, altRef, ...(airbaseId !== null && { airbaseId }), ...(padUnitId !== null && { padId: padUnitId }) }),
    ...(MARCH_FORMATIONS.includes(formation) && { formation }),
    ...(timeLocked ? { etaS } : speedKmh >= 1 && { speedKmh }),
  }));
}

const entriesOf = (table, keys) => Object.fromEntries(keys.map((key) => [key, get(table, key)]));

/**
 * Some entries of the aircraft of a flight, given to those of another: the first to the first, and the last to those that are left.
 * `among`: only from those aircraft and to those, as `UnitView`.
 */
function giveEntries(ctx, from, to, names, { among = () => true, ofGroup = [] } = {}) {
  const { table } = findGroup(ctx.state, from.id),
    placement = findGroup(ctx.state, to.id);
  const given = list(get(table, 'units')).filter((_, i) => among(from.units[i])),
    takers = to.units.filter(among).map(({ id }) => id);
  const next = mapUnits(placement.table, (unit) => {
    const rank = takers.indexOf(get(unit, 'unitId'));
    return rank < 0 || !given.length ? null : entriesOf(given[rank] ?? given.at(-1), names);
  });
  return { state: saveGroup(ctx.state, placement, assign(next, entriesOf(table, ofGroup))) };
}

const kindOf = ({ category }) => (isAircraft(category) ? 'aircraft' : category);
const sameKind = (from, to) => kindOf(from) === kindOf(to);
const typesOf = ({ units }) => [...new Set(units.map(({ type }) => type))];
const sameAircraft = (from, to) => isAircraft(from.category) && String(typesOf(from)) === String(typesOf(to)) && typesOf(from).length === 1;
const isPlayer = ({ player }) => player;
/** The level of a crew that DCS flies or drives; undefined where the file says none. */
const skillOf = ({ units }) => units.find(({ player, skill }) => !player && skill)?.skill;

/**
 * What can be copied, by its name in the API: `has(from)`, is there something to give; `fits(from, to)`, can the other take it; `give`, the
 * operation that does it. A group does not give that it appears later: what makes it appear calls nobody else.
 */
const SECTIONS = {
  orders: {
    has: ({ category }) => category !== 'static',
    fits: (_, to) => to.category !== 'static',
    give: (ctx, from, to) =>
      runChecked(setGroup, ctx, {
        groupId: to.id,
        hiddenOnMap: from.hidden,
        orders: ordersFor(from, to),
      }),
  },
  formation: {
    has: ({ category, meta }) => category === 'vehicle' && Boolean(meta?.formation),
    fits: (_, to) => to.category === 'vehicle' && to.units.length > 1,
    give: (ctx, from, to) => {
      const { formation: layout, spacingM } = from.meta;
      return runChecked(arrangeUnits, ctx, { groupId: to.id, layout, ...(spacingM && { spacingM }) });
    },
  },
  skill: {
    has: (from) => from.category !== 'static' && skillOf(from) !== undefined,
    fits: (_, to) => to.category !== 'static' && to.units.some(({ player }) => !player),
    give: (ctx, from, to) =>
      to.units
        .filter(({ player }) => !player)
        .reduce(({ state }, { id }) => runChecked(setUnit, { ...ctx, state }, { unitId: id, skill: skillOf(from) }), { state: ctx.state }),
  },
  route: {
    has: ({ route }) => route.length > 1,
    fits: sameKind,
    give: (ctx, from, to) =>
      runChecked(setRoute, ctx, {
        groupId: to.id,
        points: pointsFor(from, to),
        ...(from.category === 'vehicle' && from.followsRoads && { followRoads: true }),
      }),
  },
  load: {
    has: ({ category }) => isAircraft(category),
    fits: sameAircraft,
    give: (ctx, from, to) => giveEntries(ctx, from, to, ['payload']),
  },
  livery: {
    has: ({ category, units }) => isAircraft(category) && Boolean(units[0].livery),
    fits: sameAircraft,
    give: (ctx, from, to) => giveEntries(ctx, from, to, ['livery_id']),
  },
  radio: {
    has: ({ category }) => isAircraft(category),
    // the channels are those of a player: DCS writes none for the others
    fits: (from, to) => sameAircraft(from, to) && (from.units.some(isPlayer) || !to.units.some(isPlayer)),
    give: (ctx, from, to) => giveEntries(ctx, from, to, ['Radio'], { among: isPlayer, ofGroup: ['frequency', 'modulation'] }),
  },
  aircraftOptions: {
    has: ({ category }) => isAircraft(category),
    fits: sameAircraft,
    give: (ctx, from, to) => giveEntries(ctx, from, to, ['AddPropAircraft']),
  },
};

/** The sections that a group can give to others. @param {import('../views.js').GroupView} group @returns {string[]} */
export const sectionsOf = (group) => Object.keys(SECTIONS).filter((name) => SECTIONS[name].has(group));

/** Can this group take this section from that one? */
export const canTake = (section, from, to) => from.id !== to.id && SECTIONS[section].has(from) && SECTIONS[section].fits(from, to);

/** Why a group of the file is kept as it is, or null. Refused: NOT_FOUND, for one that is not there. */
function whyKept(state, id) {
  try {
    return findGroup(state, id) && null;
  } catch (error) {
    if (!(error instanceof Refusal) || error.code === 'NOT_FOUND') throw error;
    return error.code;
  }
}

export const copySettings = defineOp({
  name: 'copy_settings',
  touches: true,
  summary:
    'Gives the settings of a group to others, section by section. What a group cannot take is skipped, and said: a tank has no loadout, ' +
    'and a formation may not fit where the group stands. A route takes the place of the other, whose tasks go away and are said.',
  input: fields({
    fromGroupId: ID,
    toGroupIds: { type: 'array', minItems: 1, items: ID },
    sections: { type: 'array', minItems: 1, items: { enum: Object.keys(SECTIONS) } },
  }),
  refuses: [REFUSALS.notFound, { code: 'NOTHING_TO_COPY', when: 'none of these groups can take any of these sections' }],
  returns: {
    copied: 'by section, the ids of the groups that have it now',
    skipped: '`[{ groupId, section, code }]`; `code` is that of the refusal, or `OTHER_KIND`',
    removedTasks: 'the tasks that went away with the former routes: `[{ groupId, tasks }]`',
  },
  run(ctx, { fromGroupId, toGroupIds, sections }) {
    const from = groupById(ctx.state, findGroup(ctx.state, fromGroupId).id),
      ids = [...new Set(toGroupIds)].filter((id) => id !== fromGroupId),
      copied = Object.fromEntries(sections.map((section) => [section, []])),
      skipped = [],
      removedTasks = [];
    let { state } = ctx;
    for (const id of ids) {
      const why = whyKept(state, id);
      for (const section of sections) {
        if (why) {
          skipped.push({ groupId: id, section, code: why });
          continue;
        }
        const to = groupById(state, id);
        if (!canTake(section, from, to)) {
          skipped.push({ groupId: id, section, code: 'OTHER_KIND' });
          continue;
        }
        try {
          const given = SECTIONS[section].give({ ...ctx, state }, from, to);
          requireHeld(state, given.state);
          ({ state } = given);
          copied[section].push(id);
          if (given.removedTasks?.length) removedTasks.push({ groupId: id, tasks: given.removedTasks });
        } catch (error) {
          if (!(error instanceof Refusal)) throw error;
          skipped.push({ groupId: id, section, code: error.code });
        }
      }
    }
    if (Object.values(copied).every((done) => !done.length)) throw new Refusal('NOTHING_TO_COPY', { groupId: fromGroupId });
    const changed = [...new Set(Object.values(copied).flat())].map((id) => ({ kind: 'group', id }));
    const lost = removedTasks.map(({ groupId }) => ({ kind: 'group', id: groupId })),
      n = removedTasks.reduce((sum, { tasks }) => sum + tasks.length, 0);
    const warnings = n ? [{ code: 'TASKS_WENT_WITH_ROUTE', params: { n }, refs: lost }] : [];
    return { state, changed, warnings, copied, skipped, removedTasks };
  },
});
