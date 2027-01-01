/** Copying things. */
import { assign, get, isTable, list, relist, removeIn, setIn } from '../lua.js';
import { findGroup, findZone, freeName, insertGroup, mapUnits, nextIds, putZone, usedNames } from '../edit.js';
import { callsignsOfFlight } from '../callsigns.js';
import { withCarriers } from '../citations.js';
import { boardCopies, padOf } from '../decks.js';
import { withNamesInFull } from '../dictionary.js';
import { deedOf, entriesOf, withEntries, withParams } from '../entries.js';
import { BEACON_IDS, freeBeacons, tacanMhz } from '../ships.js';
import { channelsTaken } from './add.js';
import { isParked, pointsOf, putRoute, shiftGroup } from '../route.js';
import { citationsOfGroup } from '../references.js';
import { hasDeck } from '../hulls.js';
import { rescueOf } from '../rescue.js';
import { setRescue } from './ships.js';
import { groupById, groups } from '../views.js';
import { withoutLandingStands } from '../landing-stands.js';
import { chooseStands, onStand } from '../stands.js';
import { withGroupMeta, withRoot } from '../state.js';
import { isAircraft, placeOf } from '../kinds.js';
import { waitsForSentence } from '../triggers/ours.js';
import { withoutRoom } from '../jobs.js';
import { Refusal } from '../refusal.js';
import { METRES, POINT, REFUSALS, defineOp, fields, refs } from './define.js';
import { ALL_OR_NOTHING, ROOM, anchorOf, eachOf, requireStands, withRoom } from './place.js';
import { resolveRefs } from './refs.js';

const USUAL_GAP_M = 100;

/** The table with new callsigns for all its units, in the form of a country. */
export function recalled(ctx, state, table, { country, category }) {
  const all = list(get(table, 'units'));
  const called = callsignsOfFlight(ctx.tables, state, { country, type: get(all[0], 'type'), category, count: all.length });
  return mapUnits(table, (unit, i) => ({ callsign: called[i] }));
}

/** The table with another stand for each unit, on the same airfield. A pad has no second stand, and neither has a carrier. */
function onOtherStands(ctx, state, table, category) {
  const airbaseId = get(pointsOf(table)[0], 'airdromeId'),
    all = list(get(table, 'units'));
  if (airbaseId === undefined || !ctx.terrain) throw new Refusal('NO_FREE_STAND', { airbaseId: airbaseId ?? null });
  const stands = chooseStands({ ...ctx, state }, airbaseId, category, get(all[0], 'type'), all.length, {
    from: { x: get(all[0], 'x'), y: get(all[0], 'y') },
  });
  const [start, ...rest] = pointsOf(table),
    placed = mapUnits(table, (unit, i) => onStand(stands[i]));
  // another start is another first leg: its hour and the headings follow
  return putRoute(ctx, { table: placed, category }, [assign(start, placeOf(get(placed, 'units', 1))), ...rest]).table;
}

/**
 * The table of a copy that starts from the same base: on other stands, or on the same runway, where flights wait for one another. When its
 * ship or its pad was copied too, `copied`, it has the same places there, which nobody else has: `boardCopies` puts it on it.
 */
function besideParked(ctx, state, { table, category }, copied) {
  const [start] = pointsOf(table);
  return get(start, 'action') === 'From Runway' || copied.has(padOf(start)) ? table : onOtherStands(ctx, state, table, category);
}

/** One copy of a group. `unitIds`: the ids of its units, the old and the new, so that the copies cite each other and not the originals. */
function copyGroup(ctx, state, id, by, nearbyM, copied) {
  const original = findGroup(state, id),
    { side, country, category } = original,
    view = groupById(state, id);
  if (view.units.some((unit) => unit.linkedTo !== null) && category === 'static')
    throw new Refusal('KEPT_AS_IS', { kind: 'group', id, why: 'linked' });
  const [cramped] = withoutRoom(ctx.tables, original);
  if (cramped) throw new Refusal('NO_CABIN', { type: cramped.type, task: cramped.task });
  const placement = { ...original, table: withoutLandingStands(original.table) }, // two do not park on one stand
    parked = isParked(placement.table),
    next = nextIds(state, view.units.length),
    used = usedNames(state),
    name = category === 'ship' ? numbered(view.name, used.group) : freeName(view.name, used.group);
  const { put: moved, asideM } = parked
    ? { put: besideParked(ctx, state, placement, copied), asideM: 0 }
    : withRoom(by, nearbyM, (shift) => {
        const { table } = shiftGroup(ctx, placement, shift);
        requireStands(ctx, table, category);
        return table;
      });
  const unitIds = view.units.map((unit, i) => [unit.id, next.unit + i]);
  const renamed = mapUnits(moved, (unit, i) => {
    // a ship that has a name of its own, as a carrier has, keeps it, with its number
    const own = category === 'ship' && !view.units[i].name.startsWith(`${view.name}-`) && view.units[i].name !== view.name;
    const made = view.units[i].name === view.name ? name : `${name}-${i + 1}`;
    const unitName = own ? numbered(view.units[i].name, used.unit) : freeName(made, used.unit);
    used.unit.add(unitName);
    return { unitId: next.unit + i, name: unitName };
  });
  const named = withNamesInFull(state, assign(renamed, { groupId: next.group, name }));
  let table = removeIn(named, ['dynSpawnTemplate']);
  if (waitsForSentence(ctx, state, id)) table = assign(table, { lateActivation: false });
  if (isAircraft(category)) table = recalled(ctx, state, table, { country, category });
  const { formation, spacingM } = view.meta ?? {},
    notes = { source: 'placed', role: 'placed', ...(formation && { formation, spacingM }) };
  if (category === 'ship') table = retuned(ctx, state, ownRadios(ctx, state, table), unitIds);
  const added = insertGroup(ctx, state, { side, country, category }, table, notes);
  return { state: copyStocks(added, view.units, next.unit), id: next.group, unitIds, asideM };
}

/** « Groupe 2 », then « Groupe 3 »: the next number that nobody has. */
function numbered(name, used) {
  const [, stem, digits] = /^(.*?)(?: (\d{1,2}))?$/s.exec(name);
  let n = Math.max(Number(digits ?? 1), 1) + 1;
  while (used.has(`${stem} ${n}`)) n++;
  return `${stem} ${n}`;
}

/** A copy of a ship with a deck answers on a frequency of its own: the next one that no ship has. */
function ownRadios(ctx, state, table) {
  const taken = new Set(groups(state).filter(({ category }) => category === 'ship').flatMap(({ id }) =>
    list(get(findGroup(state, id).table, 'units')).map((unit) => get(unit, 'frequency'))));
  return mapUnits(table, (unit) => {
    let frequency = get(unit, 'frequency');
    if (!hasDeck(ctx.tables, get(unit, 'type')) || !taken.has(frequency)) return null;
    while (taken.has(frequency)) frequency += 1e6;
    taken.add(frequency);
    return { frequency };
  });
}

/** The beacons of copied ships: on their own units, and on channels that no other ship has, their data link on a frequency of its own. */
function retuned(ctx, state, table, unitIds) {
  const copies = new Map(unitIds),
    taken = channelsTaken(state);
  const [start] = pointsOf(table),
    entries = entriesOf(start).map((entry) => {
      const { id, params } = deedOf(entry),
        kind = Object.keys(BEACON_IDS).find((name) => BEACON_IDS[name] === id),
        unitId = copies.get(get(params, 'unitId'));
      if (!kind) return entry;
      let changes = unitId === undefined ? {} : { unitId };
      if (kind === 'link4') {
        const { link4 } = freeBeacons({ link4: { mhz: get(params, 'frequency') / 1e6 } }, taken);
        taken.link4.push(link4.mhz);
        changes = { ...changes, frequency: Math.round(link4.mhz * 1e6) };
      } else if (kind === 'tacan' || kind === 'icls') {
        const { [kind]: said } = freeBeacons({ [kind]: { channel: get(params, 'channel') } }, taken);
        taken[kind].push(said.channel);
        const frequency = kind === 'tacan' && { frequency: tacanMhz(said.channel, get(params, 'modeChannel')) * 1e6 };
        changes = { ...changes, channel: said.channel, ...frequency };
      }
      return withParams(entry, changes);
    });
  return entries.length ? setIn(table, ['route', 'points', 1], withEntries(start, entries, get(table, 'groupId'))) : table;
}

/** A depot and a pad come with their stock. */
function copyStocks(state, units, firstId) {
  const root = state.docs.warehouses?.root;
  const next = units.reduce((t, unit, i) => {
    const stock = get(t, 'warehouses', unit.id);
    return isTable(stock) ? setIn(t, ['warehouses', firstId + i], stock) : t;
  }, root);
  return root ? withRoot(state, 'warehouses', next) : state;
}

/** What the copies cite among the things that were copied too becomes the copy. */
function follow(state, ids) {
  let next = state;
  for (const id of ids.group.values()) {
    const { path, table } = findGroup(next, id);
    const own = citationsOfGroup(table)
      .filter((c) => ids[c.kind]?.has(c.id))
      .reduce((t, c) => setIn(t, c.path, ids[c.kind].get(c.id)), table);
    next = withRoot(next, 'mission', setIn(next.docs.mission.root, path, withCarriers(own, ids.unit)));
  }
  return withTemplates(next, ids.group);
}

/** A template that was copied whole is one still: its groups say so, as those they come from. */
function withTemplates(state, copies) {
  let next = state;
  for (const [id, copy] of copies) {
    const { template, level, threatPoints, set } = state.meta.groups[id] ?? {};
    if (!template || (set && !copies.has(set))) continue;
    next = withGroupMeta(next, copy, { template, level, threatPoints, ...(set && { set: copies.get(set) }) });
  }
  return next;
}

function copyZone(state, id, by) {
  const zone = findZone(state, id),
    used = usedNames(state).zone,
    zoneId = nextIds(state).zone,
    corners = get(zone, 'verticies');
  const shift = (t) => assign(t, { x: get(t, 'x') + by.x, y: get(t, 'y') + by.y });
  const copy = assign(shift(zone), { zoneId, name: freeName(String(get(zone, 'name')), used) });
  return {
    state: putZone(state, null, corners ? setIn(copy, ['verticies'], relist(corners, list(corners).map(shift))) : copy),
    id: zoneId,
  };
}

/** The refs with the flights last: each asks whether the ship or the pad that it starts from was copied. */
const padsFirst = (state, found) => {
  const flies = ({ kind, id }) => kind === 'group' && isAircraft(findGroup(state, id).category);
  return [...found.filter((ref) => !flies(ref)), ...found.filter(flies)];
};

/** A ship that had a helicopter to pick up those who fall in the sea: its copy has one too, unless it was copied with it. */
function guarded(ctx, state, ids) {
  let next = state;
  for (const [old, now] of ids.unit) {
    const guard = rescueOf(next, old);
    if (guard === null || ids.group.has(guard) || rescueOf(next, now) !== null) continue;
    const { units: [{ type }], name } = groupById(next, guard);
    next = setRescue.run({ ...ctx, state: next }, { unitId: now, on: true, type, name: numbered(name, usedNames(next).group) }).state;
  }
  return next;
}

/** The units that were copied, by the id of the one that they come from. The id of a copy that was given up goes to the next one. */
function padsCopied() {
  const copies = new Map();
  return {
    has: (unitId) => copies.has(unitId),
    add(step) {
      const taken = new Set(step.unitIds.map(([, now]) => now));
      for (const [old, now] of copies) if (taken.has(now)) copies.delete(old);
      step.unitIds.forEach(([old, now]) => copies.set(old, now));
      return step;
    },
  };
}

export const duplicateObjects = defineOp({
  name: 'duplicate_objects',
  summary: 'Copies groups and zones somewhere else, with all their settings.',
  input: fields({
    refs: refs(['group', 'zone']),
    to: POINT,
    'count?': { type: 'integer', minimum: 1, maximum: 50 },
    'offsetM?': METRES,
    'nearbyM?': METRES,
    ...ALL_OR_NOTHING,
  }),
  refuses: [
    REFUSALS.notFound,
    REFUSALS.badGround,
    REFUSALS.outside,
    REFUSALS.noTime,
    { code: 'NO_STAND', when: 'no other stand is free for a flight that is on its own' },
    { code: 'NO_FREE_STAND', when: 'a flight on a pad or on a ship, or an airfield that we do not know' },
    { code: 'KEPT_AS_IS', when: 'a zone or a static that follows a unit' },
    { code: 'NO_CABIN', when: 'the file tells a flight to take men aboard, and DCS lets nobody climb aboard its aircraft' },
  ],
  returns: { created: 'the refs of the copies, in the order they were asked for', ...ROOM },
  run(ctx, { refs: wanted, to, count = 1, offsetM = USUAL_GAP_M, nearbyM = 0, allOrNothing }) {
    const found = resolveRefs(ctx.state, wanted),
      from = anchorOf(ctx.state, found[0]),
      created = [],
      aside = [],
      left = [];
    let { state } = ctx;
    for (let copy = 0; copy < count; copy++) {
      const by = { x: to.x - from.x, y: to.y - from.y + copy * offsetM },
        ids = { group: new Map(), unit: new Map(), zone: new Map() };
      const pads = padsCopied();
      const copied = eachOf(state, padsFirst(ctx.state, found), { allOrNothing }, (now, { kind, id }) =>
        kind === 'group' ? pads.add(copyGroup(ctx, now, id, by, nearbyM, pads)) : copyZone(now, id, by),
      );
      for (const { ref, step } of copied.done.toSorted((a, b) => found.indexOf(a.ref) - found.indexOf(b.ref))) {
        ids[ref.kind].set(ref.id, step.id);
        step.unitIds?.forEach(([old, now]) => ids.unit.set(old, now));
        created.push({ kind: ref.kind, id: step.id });
        if (step.asideM) aside.push({ groupId: step.id, byDistanceM: step.asideM });
      }
      left.push(...copied.left);
      state = boardCopies(ctx, follow(copied.state, ids), [...ids.group.values()], [...ids.unit.values()]);
      state = guarded(ctx, state, ids);
    }
    return { state, changed: created, created, aside, left };
  },
});
