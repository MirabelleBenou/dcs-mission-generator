/** The settings of a group given to others, section by section: the group that they come from does not change. */
import { assign, get, list } from '../lua.js';
import { findGroup, mapUnits, saveGroup } from '../edit.js';
import { MARCH_FORMATIONS } from '../route.js';
import { groupById } from '../views.js';
import { isAircraft } from '../kinds.js';
import { Refusal } from '../refusal.js';
import { ID, REFUSALS, defineOp, fields } from './define.js';
import { arrangeUnits } from './turn.js';
import { setGroup } from './groups.js';
import { setUnit } from './units.js';
import { setRoute } from './waypoints.js';

const USUAL_ORDERS = { roe: 2, alarm: 0, dispersalS: 0, immortal: false, invisible: false };
const GROUND_ORDERS = ['roe', 'alarm', 'dispersalS'];

/** What a group is told, the usual where it is told nothing; without what changes nothing in the other. */
function ordersFor(from, to) {
  const names = Object.keys(USUAL_ORDERS).filter((name) => !isAircraft(to.category) || !GROUND_ORDERS.includes(name));
  const wanted = names
    .filter((name) => name !== 'dispersalS' || to.category === 'vehicle')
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
  return from.route.slice(1).map(({ x, y, name, type, altM, altRef, speedKmh, etaS, timeLocked, formation, airbaseId }) => ({
    pos: { x: x + by.x, y: y + by.y },
    ...(name && { name }),
    ...(flies && { type, altM, altRef, ...(airbaseId !== null && { airbaseId }) }),
    ...(MARCH_FORMATIONS.includes(formation) && { formation }),
    ...(timeLocked ? { etaS } : speedKmh >= 1 && { speedKmh }),
  }));
}

/** Some entries of the aircraft of a flight, given to those of another: the first to the first, and the last to those that are left. */
function giveEntries(ctx, from, to, names, ofGroup = []) {
  const { table } = findGroup(ctx.state, from.id),
    given = list(get(table, 'units')),
    placement = findGroup(ctx.state, to.id);
  const entriesOf = (t, keys) => Object.fromEntries(keys.map((key) => [key, get(t, key)]));
  const next = mapUnits(placement.table, (unit, i) => entriesOf(given[i] ?? given.at(-1), names));
  return { state: saveGroup(ctx.state, placement, assign(next, entriesOf(table, ofGroup))) };
}

const kindOf = ({ category }) => (isAircraft(category) ? 'aircraft' : category);
const sameKind = (from, to) => kindOf(from) === kindOf(to);
const typesOf = ({ units }) => [...new Set(units.map(({ type }) => type))];
const sameAircraft = (from, to) => isAircraft(from.category) && String(typesOf(from)) === String(typesOf(to)) && typesOf(from).length === 1;
const flown = ({ units }) => units.every(({ player }) => player);

/**
 * What can be copied, by its name in the API: `has(from)`, is there something to give; `fits(from, to)`, can the other take it; `give`, the
 * operation that does it.
 */
const SECTIONS = {
  orders: {
    has: ({ category }) => category !== 'static',
    fits: (_, to) => to.category !== 'static',
    give: (ctx, from, to) =>
      setGroup.run(ctx, {
        groupId: to.id,
        lateActivation: from.lateActivation,
        hiddenOnMap: from.hidden,
        orders: ordersFor(from, to),
      }),
  },
  formation: {
    has: ({ category, meta }) => category === 'vehicle' && Boolean(meta?.formation),
    fits: (_, to) => to.category === 'vehicle' && to.units.length > 1,
    give: (ctx, from, to) => {
      const { formation: layout, spacingM } = from.meta;
      return arrangeUnits.run(ctx, { groupId: to.id, layout, ...(spacingM && { spacingM }) });
    },
  },
  skill: {
    has: ({ category, units }) => category !== 'static' && !units[0].player,
    fits: (_, to) => to.category !== 'static' && to.units.some(({ player }) => !player),
    give: (ctx, from, to) =>
      to.units
        .filter(({ player }) => !player)
        .reduce(({ state }, { id }) => setUnit.run({ ...ctx, state }, { unitId: id, skill: from.units[0].skill }), { state: ctx.state }),
  },
  route: {
    has: ({ route }) => route.length > 1,
    fits: sameKind,
    give: (ctx, from, to) =>
      setRoute.run(ctx, {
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
    fits: (from, to) => sameAircraft(from, to) && flown(from) === flown(to),
    give: (ctx, from, to) => giveEntries(ctx, from, to, ['Radio'], ['frequency', 'modulation']),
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

export const copySettings = defineOp({
  name: 'copy_settings',
  touches: true,
  summary:
    'Gives the settings of a group to others, section by section. What a group cannot take is skipped, and said: a tank has no loadout, ' +
    'and a formation may not fit where the group stands.',
  input: fields({
    fromGroupId: ID,
    toGroupIds: { type: 'array', minItems: 1, items: ID },
    sections: { type: 'array', minItems: 1, items: { enum: Object.keys(SECTIONS) } },
  }),
  refuses: [REFUSALS.notFound, { code: 'NOTHING_TO_COPY', when: 'none of these groups can take any of these sections' }],
  returns: {
    copied: 'by section, the ids of the groups that have it now',
    skipped: '`[{ groupId, section, code }]`; `code` is that of the refusal, or `OTHER_KIND`',
  },
  run(ctx, { fromGroupId, toGroupIds, sections }) {
    const from = groupById(ctx.state, findGroup(ctx.state, fromGroupId).id),
      ids = [...new Set(toGroupIds)].filter((id) => id !== fromGroupId),
      copied = Object.fromEntries(sections.map((section) => [section, []])),
      skipped = [];
    let { state } = ctx;
    for (const id of ids) {
      findGroup(ctx.state, id);
      for (const section of sections) {
        const to = groupById(state, id);
        if (!canTake(section, from, to)) {
          skipped.push({ groupId: id, section, code: 'OTHER_KIND' });
          continue;
        }
        try {
          ({ state } = SECTIONS[section].give({ ...ctx, state }, from, to));
          copied[section].push(id);
        } catch (error) {
          if (!(error instanceof Refusal)) throw error;
          skipped.push({ groupId: id, section, code: error.code });
        }
      }
    }
    if (Object.values(copied).every((done) => !done.length)) throw new Refusal('NOTHING_TO_COPY', { groupId: fromGroupId });
    const changed = [...new Set(Object.values(copied).flat())].map((id) => ({ kind: 'group', id }));
    return { state, changed, copied, skipped };
  },
});
