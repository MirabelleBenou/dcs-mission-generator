/** Giving groups to another country, and what that takes away: nobody attacks his own, nor escorts an enemy. */
import { get, isTable, list, relist, setIn } from '../lua.js';
import { findGroup, insertGroup, locate, mapUnits, originOf, saveGroup, sideOfCountry, takeOutGroup, touch } from '../edit.js';
import { callsignNames } from '../callsigns.js';
import { deedOf, entriesOf, withEntries, withParams } from '../entries.js';
import { jobOf } from '../jobs.js';
import { pointsOf } from '../route.js';
import { airbaseSides, clock, groupById, groupOfUnit, groups } from '../views.js';
import { countryHas, countryInfo } from '../tables.js';
import { defaultLivery } from '../liveries.js';
import { withRoot } from '../state.js';
import { indexOf } from '../walk.js';
import { isAircraft } from '../kinds.js';
import { sentencesOf } from '../triggers/ours.js';
import { Refusal } from '../refusal.js';
import { rescueOf, rescueTypes } from '../rescue.js';
import { deleteObjects } from './remove.js';
import { setRescue } from './ships.js';
import { ID, NAME, REFUSALS, defineOp, fields } from './define.js';
import { recalled } from './copy.js';
import { ALL_OR_NOTHING, LEFT, eachOf } from './place.js';
import { setTrigger } from './triggers.js';
import { setWaypoint } from './waypoints.js';

const OTHER = { blue: 'red', red: 'blue' };
const groupRef = (id) => ({ kind: 'group', id });

// ---------------------------------------------------------------- one group

/** The state with a group given to a country, and what to say of the group itself. */
function giveTo(ctx, state, groupId, country) {
  const { tables } = ctx,
    placement = findGroup(state, groupId),
    { table, category } = placement,
    info = countryInfo(tables, country);
  if (!info) throw new Refusal('UNKNOWN_COUNTRY', { country });
  const side = sideOfCountry(state, info.id);
  if (side !== 'blue' && side !== 'red') throw new Refusal('COUNTRY_WITHOUT_SIDE', { country });
  if (placement.countryId === info.id && placement.side === side) return { state, warnings: [] };
  const strange = list(get(table, 'units'))
    .map((unit) => get(unit, 'type'))
    .find((type) => !countryHas(tables, country, category, type));
  if (strange) throw new Refusal('TYPE_NOT_IN_COUNTRY', { country, type: strange });
  const notes = state.meta.groups[groupId],
    without = takeOutGroup(state, placement),
    warnings = [];
  let moved = repainted(tables, table, placement, { country, side });
  if (isAircraft(category) && !fitsForm(tables, table, country, category)) {
    moved = recalled(ctx, without, moved, { country, category });
    warnings.push({ code: 'CALLSIGNS_CHANGED', params: { country }, refs: [groupRef(groupId)] });
  }
  const next = touch(insertGroup(ctx, without, { side, country, category }, moved, notes), originOf(state, placement));
  return { state: withStockSide(next, table, side), warnings };
}

/**
 * The helicopters that guard the ships of a group go to their country with them. A country that has none of their type gets its own
 * in their place, or none: it is said.
 */
function withGuards(ctx, before, given, groupId, country) {
  const done = { state: given, moved: [], changed: [], warnings: [] };
  const { category, table } = findGroup(before, groupId);
  if (category !== 'ship' || given === before) return done;
  for (const unit of list(get(table, 'units'))) {
    const unitId = get(unit, 'unitId'),
      guard = rescueOf(before, unitId);
    if (guard === null) continue;
    try {
      const { state, warnings } = giveTo(ctx, done.state, guard, country);
      done.state = state;
      done.moved.push(guard);
      done.changed.push(groupRef(guard));
      done.warnings.push(...warnings);
    } catch (error) {
      if (!(error instanceof Refusal) || error.code !== 'TYPE_NOT_IN_COUNTRY') throw error;
      const year = Number(clock(before).date.slice(0, 4)),
        [type] = rescueTypes(ctx.tables, country, year),
        { name } = groupById(before, guard);
      done.state = deleteObjects.run({ ...ctx, state: done.state }, { refs: [groupRef(guard)], evenIfReferenced: true }).state;
      if (type) {
        const made = setRescue.run({ ...ctx, state: done.state }, { unitId, on: true, type, name });
        done.state = made.state;
        done.changed.push(groupRef(made.groupId));
      }
      done.changed.push(groupRef(guard));
      done.warnings.push({ code: type ? 'RESCUE_REPLACED' : 'RESCUE_GONE', params: { country }, refs: [] });
    }
  }
  return done;
}

/** An aircraft that wore the usual colours of its country takes those of the other; a livery that was chosen stays. */
function repainted(tables, table, from, to) {
  const isUsual = (unit) => get(unit, 'livery_id') && get(unit, 'livery_id') === defaultLivery(tables, get(unit, 'type'), from);
  if (!list(get(table, 'units')).some(isUsual)) return table;
  return mapUnits(table, (unit) => (isUsual(unit) ? { livery_id: defaultLivery(tables, get(unit, 'type'), to) } : null));
}

/** Are the callsigns already in the form of this country: numbers, or names it uses? */
function fitsForm(tables, table, country, category) {
  const names = callsignNames(tables, country, category, get(table, 'units', 1, 'type'));
  return list(get(table, 'units')).every((unit) =>
    names ? names.some((n) => String(get(unit, 'callsign', 'name')).startsWith(n)) : typeof get(unit, 'callsign') === 'number',
  );
}

/** The stock of a depot or a pad changes hands with it. */
function withStockSide(state, table, side) {
  const root = state.docs.warehouses?.root;
  if (!root) return state;
  const ids = list(get(table, 'units'))
    .map((unit) => get(unit, 'unitId'))
    .filter((id) => isTable(get(root, 'warehouses', id)));
  return withRoot(
    state,
    'warehouses',
    ids.reduce((t, id) => setIn(t, ['warehouses', id, 'coalition'], side), root),
  );
}

// ---------------------------------------------------------------- what no longer makes sense, once all have changed

/** What a task is about, by its name: a group, a unit, an airfield, troops; and whether that is an enemy or a friend. */
const ABOUT = {
  attackGroup: { enemy: 'groupId' },
  engageGroup: { enemy: 'groupId' },
  designate: { enemy: 'groupId' },
  attackUnit: { enemy: 'unitId' },
  bombRunway: { enemy: 'runwayId' },
  escort: { friend: 'groupId' },
  follow: { friend: 'groupId' },
};
const TROOPS = ['pickUp', 'dropOff'];

const sideOfGroup = (state, id) => indexOf(state.docs.mission.root).groups.get(id)?.side;
const SIDE_OF = {
  groupId: sideOfGroup,
  unitId: (state, id) => groupOfUnit(state, id)?.side,
  runwayId: (state, id) => airbaseSides(state)[id],
};

/**
 * Was this right before, and is it wrong now? What the file already had wrong is not ours to take away.
 * @param {(state: object) => string | undefined} sideOfOther  the side of what the group is bound to, as an enemy or as a friend
 */
function isBroken({ before, after }, groupId, isEnemy, sideOfOther) {
  const isRight = (state) => (sideOfOther(state) === sideOfGroup(state, groupId)) !== isEnemy;
  return isRight(before) && !isRight(after);
}

/** The entry without what broke in it, or null when nothing is left to do. */
function mended(scene, groupId, entry, category) {
  const job = jobOf(entry, category),
    { params } = deedOf(entry);
  if (TROOPS.includes(job)) {
    const isLost = (id) => isBroken(scene, groupId, false, (state) => sideOfGroup(state, id)),
      all = get(params, 'groupsForEmbarking'),
      stay = list(all).filter((id) => !isLost(id));
    if (stay.length === list(all).length) return entry;
    return stay.length ? withParams(entry, { groupsForEmbarking: relist(all, stay), ...sharedOut(params, isLost) }) : null;
  }
  const { enemy, friend } = ABOUT[job] ?? {},
    field = enemy ?? friend;
  return field && isBroken(scene, groupId, Boolean(enemy), (state) => SIDE_OF[field](state, get(params, field))) ? null : entry;
}

/** Who goes in which helicopter, without those who do not come. */
function sharedOut(params, isLost) {
  const shares = get(params, 'distribution');
  if (!isTable(shares)) return {};
  const without = shares.keys.map((unitId) => {
    const ids = get(shares, unitId);
    return [
      unitId,
      relist(
        ids,
        list(ids).filter((id) => !isLost(id)),
      ),
    ];
  });
  return { distribution: Object.fromEntries(without) };
}

/** The state without the tasks that broke, and which they were. */
function withoutBrokenTasks(scene) {
  let state = scene.after;
  const dropped = [];
  for (const { id, category, table } of indexOf(scene.after.docs.mission.root).all) {
    const points = pointsOf(table);
    const next = points.map((point, index) => {
      const entries = entriesOf(point),
        kept = entries.map((entry) => mended(scene, id, entry, category));
      if (entries.every((entry, i) => entry === kept[i])) return point;
      const { name } = groupById(state, id);
      entries.forEach((entry, i) => {
        if (entry !== kept[i]) dropped.push({ groupId: id, name, index, what: 'task', task: jobOf(entry, category) });
      });
      return withEntries(point, kept.filter(Boolean), id);
    });
    if (next.every((point, i) => point === points[i])) continue;
    state = saveGroup(state, locate(state, 'group', id), setIn(table, ['route', 'points'], relist(get(table, 'route', 'points'), next)));
  }
  return { state, dropped };
}

/** The pads that changed hands: a point that came down on one flies over it, and a flight that starts from one is said. */
function leavePads(ctx, scene, start) {
  let state = start;
  const dropped = [],
    warnings = [];
  for (const { id, name, side, category, route } of groups(scene.after)) {
    if (!isAircraft(category)) continue;
    route.forEach(({ padUnitId, type }, index) => {
      const sideOfPad = (from) => groupOfUnit(from, padUnitId)?.side;
      if (padUnitId === null || !sideOfPad(scene.after) || !isBroken(scene, id, false, sideOfPad)) return;
      if (!index) return void warnings.push({ code: 'PAD_NOT_FRIENDLY', params: { padId: padUnitId, side }, refs: [groupRef(id)] });
      ({ state } = setWaypoint.run({ ...ctx, state }, { groupId: id, index, type: 'turningPoint' }));
      dropped.push({ groupId: id, name, index, what: type, padId: padUnitId });
    });
  }
  return { state, dropped, warnings };
}

/** The flights that start from an airfield of the other side. */
function strangers({ before, after }, ids) {
  const sides = airbaseSides(after);
  return ids.flatMap((id) => {
    const { side, route } = groupById(after, id),
      airbaseId = route[0]?.airbaseId ?? null;
    if (airbaseId === null || side === sideOfGroup(before, id) || !sides[airbaseId] || sides[airbaseId] === side) return [];
    return [{ code: 'AIRBASE_NOT_FRIENDLY', params: { airbaseId, side: sides[airbaseId] }, refs: [groupRef(id)] }];
  });
}

/** Whom a sentence is about: the flight that it watches, or the group that wakes, leaves or is destroyed. */
const subjectOf = ({ flightId, groupId, target }) => flightId ?? groupId ?? (target?.kind === 'group' ? target.id : undefined);

/**
 * A sentence that speaks to the side of a group goes on doing so, and one that speaks to those who face it too: it changes sides with it.
 * One that cannot be written again stays as it is, and the list of the triggers says why.
 */
function turnSentences(ctx, { before, after }, start) {
  let state = start;
  const turned = [];
  for (const { id, name, values } of sentencesOf(after, ctx.tables)) {
    const [was, is] = [before, after].map((from) => sideOfGroup(from, subjectOf(values)));
    if (!values.side || !was || was === is || !OTHER[is]) continue;
    const side = values.side === was ? is : OTHER[is];
    try {
      ({ state } = setTrigger.run({ ...ctx, state }, { sentenceId: id, values: { side } }));
      turned.push({ sentenceId: id, name, side });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
    }
  }
  return { state, turned };
}

/** Everything that hangs on who is with whom, put right after some groups changed sides. */
function settle(ctx, before, after, ids) {
  const scene = { before, after };
  if (ids.every((id) => sideOfGroup(before, id) === sideOfGroup(after, id)))
    return { state: after, dropped: [], turned: [], warnings: [], changed: [] };
  const tasks = withoutBrokenTasks(scene),
    pads = leavePads(ctx, scene, tasks.state),
    { state, turned } = turnSentences(ctx, scene, pads.state),
    dropped = [...tasks.dropped, ...pads.dropped];
  const others = [...new Set(dropped.map(({ groupId }) => groupId))].filter((id) => !ids.includes(id));
  const warnings = [
    ...(dropped.length
      ? [{ code: 'NO_SENSE_LEFT', params: { n: dropped.length }, refs: dropped.map(({ groupId }) => groupRef(groupId)) }]
      : []),
    ...(turned.length ? [{ code: 'SENTENCES_TURNED', params: { n: turned.length }, refs: [] }] : []),
    ...strangers(scene, ids),
    ...pads.warnings,
  ];
  const changed = [...others.map(groupRef), ...turned.map(({ sentenceId }) => ({ kind: 'sentence', id: sentenceId }))];
  return { state, dropped, turned, warnings, changed };
}

// ---------------------------------------------------------------- the operations

const WHY_NOT = [
  REFUSALS.notFound,
  REFUSALS.unknownCountry,
  REFUSALS.notInCountry,
  { code: 'COUNTRY_WITHOUT_SIDE', when: 'the country is neutral, or on no side' },
];
const SETTLED = {
  dropped:
    'what no longer made sense, and went away: `[{ groupId, name, index, what, task?, padId? }]`; `what`: `task`, for one that attacked ' +
    'a friend or went with an enemy, `land` or `landRefuelRearm`, for a point on a pad of the other side, which flies over it now',
  turned: 'the sentences that changed sides with the group that they are about: `[{ sentenceId, name, side }]`',
};

export const changeSide = defineOp({
  name: 'change_side',
  touches: true,
  summary: 'Gives a group to another country, and to the side of that country. What bound it to its former side goes away, and is said.',
  input: fields({ groupId: ID, country: NAME }),
  refuses: WHY_NOT,
  returns: { side: 'the side of the group now', ...SETTLED },
  run(ctx, { groupId, country }) {
    const { state: given, warnings: own } = giveTo(ctx, ctx.state, groupId, country),
      crews = withGuards(ctx, ctx.state, given, groupId, country),
      { state, changed, warnings, ...settled } = settle(ctx, ctx.state, crews.state, [groupId, ...crews.moved]);
    const said = { side: sideOfGroup(state, groupId), ...settled };
    if (state === ctx.state) return said;
    const all = [groupRef(groupId), ...crews.changed, ...changed];
    return { ...said, state, changed: all, warnings: [...warnings, ...own, ...crews.warnings] };
  },
});

export const changeSides = defineOp({
  name: 'change_sides',
  touches: true,
  summary:
    'Gives several groups to other countries, all at once: an escort that changes sides with the flight that it escorts goes on ' +
    'escorting it. Of several, one that cannot stays, and is said.',
  input: fields({ changes: { type: 'array', minItems: 1, items: fields({ groupId: ID, country: NAME }) }, ...ALL_OR_NOTHING }),
  refuses: WHY_NOT,
  returns: { moved: 'the ids of the groups that have their country now', ...LEFT, ...SETTLED },
  run(ctx, { changes, allOrNothing }) {
    const countryOf = new Map(changes.map(({ groupId, country }) => [groupId, country])),
      found = [...countryOf.keys()].map(groupRef);
    const {
      state: given,
      done,
      left,
    } = eachOf(ctx.state, found, { allOrNothing, alone: true }, (now, { id }) => giveTo(ctx, now, id, countryOf.get(id)));
    const moved = done.map(({ ref }) => ref.id),
      { state, changed, warnings, ...settled } = settle(ctx, ctx.state, given, moved),
      said = { moved, left, ...settled };
    if (state === ctx.state) return said;
    return {
      ...said,
      state,
      changed: [...moved.map(groupRef), ...changed],
      warnings: [...warnings, ...done.flatMap(({ step }) => step.warnings)],
    };
  },
});
