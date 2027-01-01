/**
 * Our troops in a drawn close support, taken out of the fight or put back into it once the mission is there. Without them, the enemy that
 * they faced is the objective of a strike; what named them goes with them, and is noted for the day when they come back.
 */
import { stillWaitedFor } from './clean.js';
import { sees } from './heights.js';
import { distance, headingTo, offset } from '../core/geo.js';
import { runOperation } from '../core/ops/registry.js';
import { Refusal } from '../core/refusal.js';
import { sentencesOf } from '../core/triggers/ours.js';
import { refsOfValues } from '../core/triggers/recipes.js';
import { groupById, groups } from '../core/views.js';

/** What stands for the number of our force in what is noted of it: it has another one when it comes back. */
const OURS = 'ours';
/** What the draw had to say of them alone. */
const SAID_OF_THEM = ['MAY_NOT_SEE', 'OVER_FRIENDS', 'FRIENDS_GONE', 'FRIENDS_ACROSS_THE_LINE'];
/** Where they come back when the enemy has moved: as far from him as before, then a little more to one side or to the other. */
const TURNS_DEG = [0, 15, -15, 30, -30, 45, -45, 60, -60, 90, -90];
const SAME_PLACE_M = 1;
const CLEAR_M = 100;

const lastOf = (group) => group.route.at(-1) ?? group;
const placeOf = ({ x, y }) => ({ x, y });

/**
 * Are our troops in the fight of the last draw?
 * @returns {{ isThere: boolean, foeId: number, friendsId?: number } | null} null when it has none, or none that is ours to take away
 */
export function troopsInFight(state) {
  const { success, apart } = state.meta.generator?.summary ?? {}, objective = state.meta.objective?.group;
  const [foe, friends] = [apart ? apart.foeId : success?.groupId, success?.friendsId].map((id) => id !== undefined && groupById(state, id));
  if (!foe || foe.dead || foe.id !== objective) return null;
  if (apart) return { isThere: false, foeId: foe.id };
  return friends && friends.meta?.slot === 'friends' ? { isThere: true, foeId: foe.id, friendsId: friends.id } : null;
}

/** An order that wants our troops in the fight, or not. */
const asking = ({ forces, form, ...order }, friends) => {
  const wanted = (own) => {
    const { friends: _, ...rest } = own ?? {}, next = { ...rest, ...(friends && { friends }) };
    return Object.keys(next).length ? { forces: next } : {};
  };
  return { ...order, ...wanted(forces), ...(form && { form: { ...without(form, 'forces'), ...wanted(form.forces) } }) };
};
const without = (object, ...names) => Object.fromEntries(Object.entries(object).filter(([name]) => !names.includes(name)));

/** The values of a sentence with one group in the place of another. */
const withGroup = (values, from, to) => Object.fromEntries(Object.entries(values).map(([field, value]) => {
  if (value === from && field.endsWith('Id')) return [field, to];
  if (Array.isArray(value)) return [field, value.map((one) => (one === from ? to : one))];
  return [field, value?.kind === 'group' && value.id === from ? { ...value, id: to } : value];
}));

/**
 * The operations that take our troops out of the fight, with the sentences that name them and the smoke on either force.
 * @param {object} state where `troopsInFight` says that they are
 * @returns {{ op: string, input: object }[]}
 */
export function troopsOut(state, tables) {
  const { foeId, friendsId } = troopsInFight(state), friends = groupById(state, friendsId), foe = groupById(state, foeId);
  const { generator } = state.meta, { summary, order, refused = [] } = generator, { signals = [] } = summary;
  const isOfFight = ({ id, values }) => refsOfValues(values).some((ref) => ref.kind === 'group' && ref.id === friendsId)
    || signals.some((one) => one.sentenceId === id && one.site === friends.meta.site);
  const named = sentencesOf(state, tables).filter(isOfFight), ids = named.map(({ id }) => id);
  const apart = {
    foeId, foe: placeOf(lastOf(foe)), group: asNoted(friends), wanted: order.forces?.friends ?? null,
    sentences: named.map(({ recipe, name, values }) => ({ recipe, name, values: withGroup(values, friendsId, OURS) })),
    signals: signals.filter(({ sentenceId }) => ids.includes(sentenceId)).map(({ sentenceId, waits, ...one }) => (
      { ...one, at: ids.indexOf(sentenceId), ...(waits && { waits: waits.map((id) => (id === friendsId ? OURS : id)) }) })),
    refused: refused.filter(({ code }) => SAID_OF_THEM.includes(code)),
    summary: { genre: summary.genre, success: withGroup(summary.success, friendsId, OURS), contact: summary.contact,
      ...(summary.meeting && { meeting: summary.meeting }), ...(summary.start && { start: summary.start }) },
  };
  const isOnItsWay = summary.start && distance(foe, lastOf(foe)) > SAME_PLACE_M;
  const next = { ...without(summary, 'contact', 'meeting', 'start'), genre: 'strike',
    success: { code: 'DESTROY_OBJECTIVE', groupId: foeId }, signals: signals.filter(({ sentenceId }) => !ids.includes(sentenceId)),
    ...(isOnItsWay && { start: summary.start }), apart };
  return [
    ...ids.map((sentenceId) => ({ op: 'delete_trigger', input: { sentenceId } })),
    { op: 'delete_objects', input: { refs: [{ kind: 'group', id: friendsId }], evenIfReferenced: true } },
    { op: 'set_generator', input: { ...generator, order: asking(order, 'none'), summary: next,
      refused: refused.filter(({ code }) => !SAID_OF_THEM.includes(code)) } },
  ];
}

/** A force as `place_template` takes it back. */
function asNoted({ name, side, country, units, route, orders, meta }) {
  const { template, level, threatPoints: _, set: __, touched: ___, ...notes } = meta, [, ...way] = route;
  return { templateId: template, level, side, country, meta: notes, name, orders,
    units: units.map(({ type, x, y, headingDeg, skill }) => ({ type, x, y, headingDeg, skill })),
    way: way.map(({ x, y, speedKmh, formation }) => ({ x, y, speedKmh, formation })) };
}

/**
 * A draw whose order wants none of our troops: the same one, out of which they are taken. So the enemy, the flights and all the rest are
 * where they would be with them, and they can be put in afterwards.
 * @param {{ operations: object[], refused: object[] }} drawn what the draw gave
 */
export function withoutOurs(drawn, { genre, forces }, { state, terrain, tables }) {
  if (genre !== 'support' || forces?.friends !== 'none' || !drawn.operations.length) return drawn;
  const after = runOperation({ state, terrain, tables }, 'apply_batch', { label: 'Draw', operations: drawn.operations }).state;
  if (!troopsInFight(after)?.isThere) return drawn;
  const refused = drawn.refused.filter(({ code }) => !SAID_OF_THEM.includes(code));
  return { ...drawn, operations: [...drawn.operations, ...troopsOut(after, tables)], refused };
}

/**
 * The operations that put our troops back into the fight: where they were, or as far from the enemy as they were when he has moved since.
 * @param {object} state where `troopsInFight` says that they are not
 * @returns {{ operations: { op: string, input: object }[] } | { code: string, params?: object }} a refusal, when they have no place there
 */
export function troopsIn(state, { terrain, tables }) {
  const { summary: { apart } } = state.meta.generator, foe = groupById(state, apart.foeId), at = placeOf(lastOf(foe));
  const hasMoved = distance(at, apart.foe) > SAME_PLACE_M;
  let why = { code: 'NO_PLACE' };
  for (const turnDeg of TURNS_DEG) {
    // where they were, they come back as they were: whether the place is good was seen when they were put there
    const isAsBefore = !hasMoved && !turnDeg, force = isAsBefore ? apart.group : turned(apart.group, apart.foe, at, turnDeg);
    if (!isAsBefore && !suits(state, terrain, force, foe, at)) continue;
    const operations = backWith(state, force, isAsBefore);
    try {
      runOperation({ state, terrain, tables }, 'apply_batch', { label: 'troops', operations });
      return { operations };
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      const { code, params } = error.code === 'OPERATION_FAILED' ? error.params : error;
      why = { code, params };
    }
  }
  return why;
}

/** A force taken along with the enemy that it faces, then turned around him. */
function turned(group, from, to, turnDeg) {
  const put = (p) => ({ ...p, ...placeOf(offset(to, headingTo(from, p) + turnDeg, distance(from, p))) });
  const facing = (unit) => ({ ...put(unit), headingDeg: (unit.headingDeg + turnDeg + 360) % 360 });
  return { ...group, way: group.way.map(put), units: group.units.map(facing) };
}

/** Is it a place to fight from: open ground, nobody there, and the enemy in sight from where they end? */
function suits(state, terrain, { units, way }, foe, at) {
  if (!terrain?.ground) return true;
  const end = way.at(-1), by = end ? { x: end.x - units[0].x, y: end.y - units[0].y } : { x: 0, y: 0 };
  const there = units.map(({ x, y }) => ({ x: x + by.x, y: y + by.y }));
  const others = groups(state).filter(({ id, category }) => id !== foe.id && ['vehicle', 'static'].includes(category)).flatMap((g) => g.units);
  const isOpen = (p) => terrain.ground(p) === 'free', isAlone = (p) => others.every((other) => distance(other, p) >= CLEAR_M);
  return [...units, ...there].every((p) => isOpen(p) && isAlone(p)) && sees(terrain, there[0], at);
}

/** Everything that went with them, written again for the force of this place. */
function backWith(state, { templateId, level, side, country, meta, name, orders, units, way }, isAsBefore) {
  const { generator } = state.meta, { summary, order, refused = [] } = generator, { apart, success: _, genre: __, ...rest } = summary;
  const isThere = (id) => groups(state).some((g) => g.id === id), friends = '$0.groupIds.0';
  const still = ({ recipe, values }) => (recipe === 'fightWaits' ? Object.fromEntries(Object.entries({ ...values,
    ...stillWaitedFor(values, isThere)[0] }).filter(([, value]) => value !== null)) : values);
  const route = way.map(({ x, y, speedKmh, formation }) => ({ pos: { x, y }, speedKmh, formation }));
  const force = { category: 'vehicle', name, orders, ...(route.length && { route }),
    units: units.map(({ type, x, y, headingDeg, skill }) => ({ type, pos: { x, y }, skill, ...(!route.length && { headingDeg }) })) };
  const signals = apart.signals.map(({ at, waits, ...one }) => ({ ...one, sentenceId: `$${at + 1}.sentenceId`,
    ...(waits && { waits: waits.map((id) => (id === OURS ? friends : id)) }) }));
  const next = { ...rest, ...apart.summary, success: withGroup(apart.summary.success, OURS, friends),
    signals: [...rest.signals ?? [], ...signals],
    contact: { ...apart.summary.contact, ...(!isAsBefore && placeOf(way.at(-1) ?? units[0])) } };
  return [
    { op: 'place_template', input: { templateId, level, side, country, groups: [force], meta } },
    ...apart.sentences.map(({ recipe, name: title, values }) => (
      { op: 'add_trigger', input: { recipe, name: title, values: withGroup(still({ recipe, values }), OURS, friends) } })),
    { op: 'set_generator', input: { ...generator, order: asking(order, apart.wanted), refused: [...refused, ...apart.refused], summary: next } },
  ];
}
