/**
 * What a new sentence says before anybody changes it: the objective, the patrol that is the closest to it, the flight of the players, the
 * hour at which they arrive. It must already be true in THIS mission; when what it needs is not there, it says what is lacking.
 *
 * @typedef {{ side: 'blue' | 'red', language: 'fr' | 'en', toldAs?: (group: object) => string | null, calls?: number,
 *   spare?: number[] }} Wish
 *   `side`: that of the players; `toldAs`: what they know a group as, or null; `calls`: the group that the sentence must make appear;
 *   `spare`: groups that something else is about to call
 * @typedef {{ kind: 'spot', name: string, pos: { x: number, y: number }, radiusM: number }} Spot  a place that is not in the mission yet
 * @typedef {{ values: object } | { lacks: 'called' | 'objective' | 'flight' | 'column' | 'threat' | 'watched' | 'place' }} Start
 */
import { distance } from '../geo.js';
import { rangeOf } from '../budget.js';
import { MEDIUM_RANGE_M, START_UP_MIN } from '../limits.js';
import { shareOf } from '../player-checks.js';
import { freeName, usedNames } from '../edit.js';
import { groups } from '../views.js';
import { sentencesOf } from './ours.js';
import { rolls, shortOf, startValues } from './recipes.js';

const OTHER = { blue: 'red', red: 'blue' };
const AIRCRAFT = ['plane', 'helicopter'],
  ON_THE_GROUND = ['vehicle', 'ship'];
/** What is to appear, from the best: by what the generator placed it for, or by what it looks like. */
const CALLED_FIRST = {
  playerNear: ['patrol', 'close', 'fighters', 'airDefence'],
  reinforceAtTime: ['patrol', 'fighters', 'close', 'airDefence'],
  reinforceMaybe: ['fighters', 'patrol', 'close', 'airDefence'],
  reactToLosses: ['patrol', 'close', 'fighters', 'airDefence'],
};
/** An ambush wakes well inside its own range. */
const SHARE_OF_RANGE = 0.6,
  LEAST_AMBUSH_M = 2000,
  KM = 1000;
const FIVE_MINUTES_S = 300;

const byNearest = (place) => (a, b) => distance(a, place) - distance(b, place);
const refOf = ({ id }) => ({ kind: 'group', id });

/** What the mission is about, as the sentences need it: who plays, who is against them, what is at stake. */
function sceneOf({ state, tables }, { side, spare = [] }) {
  const all = groups(state).filter(({ units, dead }) => units.length && !dead),
    { objective, targets } = state.meta;
  const main = all.find(({ id }) => id === objective?.group) ?? null,
    target = targets.find(({ id }) => id === objective?.target) ?? null;
  const enemies = all.filter((group) => group.side === OTHER[side]),
    players = all.filter((group) => group.side === side && group.players);
  const taken = new Set([...spare, ...sentencesOf(state, tables).flatMap(({ values }) => [values.spawnId, values.groupId])]);
  const middle = main ?? target ?? enemies.find(({ category }) => category === 'vehicle') ?? enemies[0] ?? players[0] ?? all[0] ?? null;
  return { all, side, main, target, enemies, players, taken, middle, ranges: (group) => rangeOf(group.units, tables) };
}

/** What a group is there for: what the generator said, else what it looks like. */
function roleOf({ meta, category, route }, rangeM) {
  if (meta?.role && meta.role !== 'placed') return meta.role;
  if (AIRCRAFT.includes(category)) return 'fighters';
  return route.length > 1 ? 'patrol' : rangeM > 0 ? 'airDefence' : 'close';
}

/** Who can be made to appear: an enemy that nothing calls yet; one that already waits comes before all the others. */
function calledBy(scene, recipe, isNot) {
  const wanted = CALLED_FIRST[recipe],
    rank = (group) => {
      const at = wanted.indexOf(roleOf(group, scene.ranges(group)));
      return group.lateActivation ? -1 : at < 0 ? wanted.length : at;
    };
  return scene.enemies
    .filter(({ id, category, players, meta }) => category !== 'static' && !players && meta?.role !== 'objective' && !scene.taken.has(id))
    .filter((group) => group !== scene.main && group.id !== isNot)
    .sort((a, b) => rank(a) - rank(b) || byNearest(scene.middle)(a, b))[0];
}

/**
 * The objective, if a condition of DCS can see it destroyed; for a runway, what stands on its airfield. In a mission that has none, or
 * where it is ours to hold, the first enemy on the ground: the user says which one he means.
 */
function destroyedIn({ main, target, enemies, middle, side }) {
  if (main && main.side !== side) return refOf(main);
  if (target?.zoneId && target.kind !== 'runway') return { kind: 'target', id: target.id };
  const closest = (place, isOne) => enemies.filter(isOne).sort(byNearest(place))[0];
  const facing = () => closest(main, ({ category }) => ON_THE_GROUND.includes(category));
  const there = target ? closest(target, ({ meta }) => meta?.role === 'objective') : main ? facing() : middle;
  return enemies.includes(there) ? refOf(there) : null;
}

const placeIn = ({ main, target }) => (main ? refOf(main) : target ? { kind: 'target', id: target.id } : null);

/** The usual distance, or a shorter one when an aircraft of the side is already within it as the mission starts. */
function clearOf({ all, side }, middle, usualM) {
  const there = all.filter((group) => group.side === side && AIRCRAFT.includes(group.category) && !group.lateActivation);
  const nearestM = Math.min(...there.flatMap(({ units }) => units.map((unit) => distance(unit, middle))));
  return Math.min(usualM, shortOf(nearestM));
}

/** When the first players are over the objective, in seconds from the start, to the next five minutes; undefined when nobody goes there. */
function arrivalS({ players, middle }) {
  const hourOf = ({ route: [start, ...points] }) => {
    const over = points.sort(byNearest(middle))[0]?.etaS;
    return over > 0 ? over + (start.type === 'parkingCold' && !start.etaS ? START_UP_MIN * 60 : 0) : 0;
  };
  const hours = players.map(hourOf).filter(Boolean);
  return hours.length ? Math.ceil(Math.min(...hours) / FIVE_MINUTES_S) * FIVE_MINUTES_S : undefined;
}

/** How far a place is from a leg of a route. */
function fromLeg(place, a, b) {
  const share = shareOf(a, b, place);
  return distance(place, { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });
}

/** How far a group is from where the players fly. */
function fromTheirWay({ players, middle }, group) {
  const legs = players.flatMap(({ route }) => route.slice(1).map((point, i) => fromLeg(group, route[i], point)));
  return legs.length ? Math.min(...legs) : distance(group, middle);
}

function threatsIn(scene) {
  const armed = scene.enemies.filter((group) => ON_THE_GROUND.includes(group.category) && !scene.taken.has(group.id));
  return armed.map((group) => ({ group, rangeM: scene.ranges(group) })).filter(({ rangeM }) => rangeM > 0);
}

const STARTS = {
  groupDestroyed(scene) {
    const target = destroyedIn(scene);
    return target ? { target } : 'objective';
  },
  playerNear(scene, { called }) {
    const around = placeIn(scene) ?? (scene.middle && refOf(scene.middle));
    if (!called) return 'called';
    if (around.id === called.id && around.kind === 'group') return { around, distanceM: clearOf(scene, called, 8000), spawnId: called.id };
    return { around, spawnId: called.id, distanceM: clearOf(scene, scene.main ?? scene.target ?? scene.middle, 8000) };
  },
  ambush(scene) {
    const near = threatsIn(scene)
      .filter(({ rangeM }) => rangeM < MEDIUM_RANGE_M)
      .sort(
        (a, b) => (a.group === scene.main) - (b.group === scene.main) || fromTheirWay(scene, a.group) - fromTheirWay(scene, b.group),
      )[0];
    if (!near) return 'threat';
    const wakesM = Math.max(LEAST_AMBUSH_M, Math.round((near.rangeM * SHARE_OF_RANGE) / KM) * KM);
    return { groupId: near.group.id, distanceM: clearOf(scene, near.group, wakesM) };
  },
  reinforceAtTime: (scene, { called }) => (called ? { spawnId: called.id, ...at(arrivalS(scene)) } : 'called'),
  reinforceMaybe: (scene, { called }) => (called ? { spawnId: called.id, ...at(arrivalS(scene)) } : 'called'),
  reactToLosses(scene, { called }) {
    if (!called) return 'called';
    const watched = [scene.main, ...scene.enemies.toSorted(byNearest(scene.middle))].find(
      (group) =>
        group &&
        ON_THE_GROUND.includes(group.category) &&
        group.id !== called.id &&
        !group.lateActivation &&
        (group === scene.main || !scene.taken.has(group.id)),
    );
    return watched ? { groupId: watched.id, spawnId: called.id } : 'watched';
  },
  convoyLeaves(scene) {
    const { main } = scene,
      escorts = ({ id, meta }) => main && id !== main.id && Boolean(meta?.site) && meta.site === main.meta?.site;
    const drives = (group) => group.category === 'vehicle' && rolls(group) && !scene.taken.has(group.id) && !escorts(group);
    // the column that the mission is about, not what guards it; then those of the enemy
    const last = (group) => (group === main ? 0 : group.side === OTHER[scene.side] ? 1 : 2);
    const column = scene.all.filter(drives).sort((a, b) => last(a) - last(b) || byNearest(scene.middle)(a, b))[0];
    return column ? { groupId: column.id, distanceM: clearOf(scene, column, 15000) } : 'column';
  },
  flightLanded(scene) {
    const flight =
      scene.players.find(({ category }) => category === 'helicopter') ??
      scene.players[0] ??
      scene.all.find(({ side, category }) => side === scene.side && AIRCRAFT.includes(category));
    if (!flight) return 'flight';
    // to its own base a flight has not to come back: it stands there as the mission starts, and the sentence would be true at once
    const friend = scene.all.filter(({ side, category }) => side === scene.side && category === 'vehicle').sort(byNearest(scene.middle))[0];
    const around = friend ? refOf(friend) : placeIn(scene);
    return around ? { flightId: flight.id, around } : 'place';
  },
  radioCommand(scene) {
    const at = placeIn(scene) ?? (scene.enemies.length ? refOf(scene.middle) : null);
    return at ? { at } : 'place';
  },
  threatSwitchedOff(scene, { toldAs, language }) {
    const worst = threatsIn(scene).sort((a, b) => b.rangeM - a.rangeM)[0]?.group;
    if (!worst) return 'threat';
    const known = toldAs(worst); // the whole side reads the menu: the threat has a name there only if the briefing gives it
    return { groupId: worst.id, ...(known && { menuText: `${CUT[language]} ${known}` }) };
  },
  messageAtStart: () => ({}),
  endMission(scene) {
    const target = destroyedIn(scene);
    return target ? { target } : 'objective';
  },
};

const CUT = { fr: 'Couper :', en: 'Switch off:' };
const at = (seconds) => (seconds ? { afterS: seconds } : {});

/**
 * @param {{ state: object, tables: object }} ctx
 * @param {string} recipe
 * @param {Wish} wish
 * @returns {Start}
 */
export function startOf(ctx, recipe, wish) {
  const scene = sceneOf(ctx, wish),
    { language, toldAs = () => null, calls } = wish;
  const called = calls ? scene.all.find(({ id }) => id === calls) : CALLED_FIRST[recipe] && scene.middle && calledBy(scene, recipe);
  const found = STARTS[recipe](scene, { called, toldAs, language });
  if (typeof found === 'string') return { lacks: found };
  const { fields } = ctx.tables.triggerRecipes.recipes[recipe];
  return { values: { ...startValues(ctx.tables, recipe, language), ...(fields.side && { side: wish.side }), ...found } };
}

/**
 * The operations that write a sentence. A place that is touched on the map becomes a zone first, for the sentence to name it.
 * @param {object} state
 * @param {'add_trigger' | 'set_trigger'} op
 * @param {{ values: Record<string, *> }} input  a value may be a `Spot`
 * @returns {{ op: string, input: object }[]}
 */
export function writingOf(state, op, input) {
  const [field, spot] = Object.entries(input.values).find(([, value]) => value?.kind === 'spot') ?? [];
  if (!spot) return [{ op, input }];
  const { name, pos, radiusM } = spot,
    zone = { name: freeName(name, usedNames(state).zone), shape: 'circle', pos, radiusM };
  const values = { ...input.values, [field]: { kind: 'zone', id: '$0.zoneId' } };
  return [
    { op: 'add_zone', input: zone },
    { op, input: { ...input, values } },
  ];
}

/** The sentences that make a group appear: those that one can start from the group. */
export const CALLING = Object.keys(CALLED_FIRST);
