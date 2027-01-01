/**
 * What a new sentence says before anybody changes it: the objective, the patrol that is the closest to it, the flight of the players, the
 * hour at which they arrive. It must already be true in THIS mission; when what it needs is not there, it says what is lacking.
 *
 * @typedef {{ side: 'blue' | 'red', language: 'fr' | 'en', toldAs?: (group: object) => string | null, calls?: number,
 *   fromTab?: boolean, spare?: number[] }} Wish
 *   `side`: that of the players; `toldAs`: what they know a group as, or null; `calls`: the group that somebody starts from,
 *   which the sentence must make appear; `fromTab`: he started from the tab all the same, and was given this group; `spare`: groups that
 *   something else is about to call
 * @typedef {{ kind: 'spot', name: string, pos: { x: number, y: number }, radiusM: number }} Spot  a place that is not in the mission yet
 * @typedef {{ values: object } | { lacks: 'called' | 'objective' | 'flight' | 'column' | 'threat' | 'watched' | 'place' | 'hour' }} Start
 *   `hour`: what it waits for comes later than a sentence can wait
 */
import { distance } from '../geo.js';
import { rangeOf } from '../budget.js';
import { MEDIUM_RANGE_M, SESSION } from '../limits.js';
import { startUpMinOf } from '../session.js';
import { leftFrom } from '../starts.js';
import { flownWay, meetingPlace } from '../player-checks.js';
import { teamOf } from '../team.js';
import { freeName, usedNames } from '../edit.js';
import { carriages } from '../carriage.js';
import { arrivalM } from '../transport.js';
import { groups } from '../views.js';
import { awayFromWay, comesInS, firstPassed, hourToBeMet, isMet, meetsAtS, meetsFighters } from './hours.js';
import { sentencesOf } from './ours.js';
import { placeOf, rolls, shortOf, startValues } from './recipes.js';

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
/** « A player comes within … of », unless he stands closer as the mission starts. */
const NEAR_M = 8000;
/** What is this close to the objective takes part in what happens there. */
export const AROUND_M = 15000;

const byNearest = (place) => (a, b) => distance(a, place) - distance(b, place);
const refOf = ({ id }) => ({ kind: 'group', id });

/** The flights that the draw set to work together for this side, as long as they still fly at its hours. */
function teamFor(state, all, side) {
  const team = teamOf(state, all);
  return team && !team.isOld && team.side === side ? team : null;
}

/**
 * What the mission is about, as the sentences need it: who plays, who is against them, what is at stake. `lead`: in a team, the players
 * that the others open the way for; `hasCover`: somebody can meet fighters.
 */
function sceneOf({ state, tables, terrain = null }, { side, spare = [] }) {
  const all = groups(state).filter(({ units, dead }) => units.length && !dead),
    { objective, targets } = state.meta;
  const main = all.find(({ id }) => id === objective?.group) ?? null,
    target = targets.find(({ id }) => id === objective?.target) ?? null;
  const enemies = all.filter((group) => group.side === OTHER[side]),
    players = all.filter((group) => group.side === side && group.players);
  const named = ({ values: { spawnId, groupId, otherId } }) => [spawnId, groupId, otherId], sentences = sentencesOf(state, tables),
    taken = new Set([...spare, ...sentences.flatMap(named)]),
    carried = new Set(sentences.flatMap(({ values }) => values.troops ?? []));
  const middle = main ?? target ?? enemies.find(({ category }) => category === 'vehicle') ?? enemies[0] ?? players[0] ?? all[0] ?? null;
  const team = teamFor(state, all, side),
    lead = team?.members.find(({ isMain, crew, isOld }) => isMain && crew === 'players' && !isOld)?.group ?? null;
  const metAt = (flight) => meetingPlace(state, flight) ?? middle,
    hasCover = all.some((group) => group.side === side && meetsFighters(group));
  return {
    all,
    terrain,
    side,
    main,
    target,
    enemies,
    players,
    taken,
    carried,
    lifts: carriages(state, tables).filter(({ how, to, troops }) => how === 'ai' && to && troops.length),
    middle,
    team,
    lead,
    metAt,
    hasCover,
    startUpS: (flight) => missingS({ state, terrain }, flight),
    ranges: (group) => rangeOf(group.units, tables),
  };
}

/** What a group is there for: what the generator said, else what it looks like. */
function roleOf({ meta, category, route }, rangeM) {
  if (meta?.role && meta.role !== 'placed') return meta.role;
  if (AIRCRAFT.includes(category)) return 'fighters';
  return route.length > 1 ? 'patrol' : rangeM > 0 ? 'airDefence' : 'close';
}

/**
 * Who can be made to appear: an enemy that nothing calls yet; one that already waits comes before all the others, fighters that nobody
 * could meet come last.
 */
function calledBy(scene, recipe, isNot) {
  const wanted = CALLED_FIRST[recipe],
    rank = (group) => {
      const at = wanted.indexOf(roleOf(group, scene.ranges(group)));
      if (AIRCRAFT.includes(group.category) && !scene.hasCover) return wanted.length + 1;
      return group.lateActivation ? -1 : at < 0 ? wanted.length : at;
    };
  return scene.enemies
    .filter(({ id, category, players, meta }) => category !== 'static' && !players && meta?.role !== 'objective' && !scene.taken.has(id))
    .filter((group) => group !== scene.main && group.id !== isNot)
    .sort((a, b) => rank(a) - rank(b) || byNearest(scene.middle)(a, b))[0];
}

/**
 * The objective, if a condition of DCS can see it destroyed; for a runway, what stands on its airfield. In a mission that has none, or
 * where it is ours to hold, the first enemy on the ground: the user says which one he means. Never one that a sentence takes aboard: DCS
 * counts it as destroyed from then on.
 */
function destroyedIn({ main, target, enemies: all, middle, side, carried }) {
  const enemies = all.filter(({ id }) => !carried.has(id));
  if (main && main.side !== side && !carried.has(main.id)) return refOf(main);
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

/** The hours of a flight that somebody put may leave no time to start the engines; those of a draw do. This is what they lack. */
function missingS(ctx, { category, units, route }) {
  if (route[0].type !== 'parkingCold' || route.length < 2) return 0;
  const startUpMin = startUpMinOf({ category, type: units[0].type, count: units.length }, leftFrom(ctx, route[0]));
  return Math.max(0, startUpMin * 60 - flownWay(route)[0].etaS);
}

/** When the first players are over the objective, in seconds from the start; undefined when nobody goes there. */
function arrivalS({ players, team, metAt, startUpS }) {
  if (team) return team.atS;
  const overS = (flight) => flight.route.slice(1).sort(byNearest(metAt(flight)))[0]?.etaS;
  const hours = players.filter((flight) => overS(flight) > 0).map((flight) => overS(flight) + startUpS(flight));
  return hours.length ? Math.min(...hours) : undefined;
}

/**
 * When a group has to appear for the players to have to do with it: as they are over the objective. What flies comes from far behind, so it
 * appears sooner; for a team, at an hour when somebody is there to meet it.
 */
function hourFor(scene, called, isAsked) {
  const { team, middle } = scene,
    flies = AIRCRAFT.includes(called.category);
  const metS = team && flies && called.side !== scene.side ? hourToBeMet(team, called, middle) : undefined;
  if (metS) return { afterS: metS };
  const overS = arrivalS(scene);
  if (!overS) return {};
  const passedS = isAsked && !flies && hourPassed(scene, called);
  if (passedS) return { afterS: passedS };
  if (!flies) return { afterS: team ? overS : Math.ceil(overS / FIVE_MINUTES_S) * FIVE_MINUTES_S };
  return { afterS: Math.max(1, Math.floor((overS - comesInS(called, middle)) / FIVE_MINUTES_S)) * FIVE_MINUTES_S };
}

/**
 * After this, everybody has landed, even a little late: the team and the players, or the flights of the AI when they are alone. The hours
 * of a route say nothing of the time that those who go for the objective spend over it. Undefined when nobody has a way home.
 */
function homeS({ all, side, team, players, startUpS }) {
  const over = ({ category }) => SESSION[category].overMin * 60,
    members = team?.members ?? [],
    flights = team || players.length ? players : all.filter((group) => group.side === side && AIRCRAFT.includes(group.category));
  // a player whom somebody added after the draw is in no team, and is waited for too
  const others = flights.filter((flight) => rolls(flight) && !members.some(({ group }) => group.id === flight.id));
  const landed = [
    ...members.map(({ group, atS }) => group.route.at(-1).etaS + (atS !== null && atS >= team.atS ? over(group) : 0)),
    ...others.map((flight) => flight.route.at(-1).etaS + startUpS(flight) + over(flight)),
  ];
  const lastS = Math.max(0, ...landed);
  return lastS ? Math.ceil((lastS + FIVE_MINUTES_S) / FIVE_MINUTES_S) * FIVE_MINUTES_S : undefined;
}

/** The way of what a sentence is about: that of the group, or its one point. */
const wayOfThing = (thing) => (thing.route?.length ? thing.route : [thing]);

/**
 * « A player » is any aircraft of the side. When others come within the distance before those that it is meant for, planes that open the
 * way would spend the surprise: it then watches our helicopters, whichever flight is manned, or that very flight when this does not tell
 * them apart.
 */
function meantFor({ all, side, lead, middle }, thing, metres) {
  if (!lead) return {};
  const way = wayOfThing(thing ?? middle),
    leadS = meetsAtS(lead, way, metres);
  const others = all.filter((group) => group.side === side && AIRCRAFT.includes(group.category) && group !== lead && !group.lateActivation),
    before = others.filter((group) => rolls(group) && meetsAtS(group, way, metres) < leadS);
  if (leadS === Infinity || !before.length) return {};
  const isTold = [lead, ...before].filter(({ category }) => category === 'helicopter');
  return isTold.length === 1 && isTold[0] === lead ? { aircraft: 'helicopter' } : { flightId: lead.id };
}

/** Those whom a surprise is for: in a team, the ones that the others open the way for. */
const guestsOf = ({ lead, players }) => (lead ? [lead] : players);

/** How far from a place the players fly; Infinity when nobody flies. */
const fromTheirLegs = (scene, place) => Math.min(...guestsOf(scene).map((flight) => awayFromWay(flight, place)));

/** How far a group is from where the players fly. */
function fromTheirWay(scene, group) {
  const away = fromTheirLegs(scene, group);
  return away < Infinity ? away : distance(group, scene.middle);
}

/** For somebody who starts from a group on the ground, where the players have to do with it: see `firstPassed`. */
const placeOfAsked = (scene, called, metres) => firstPassed(called, (place) => fromTheirLegs(scene, place), metres, scene.terrain);

/**
 * The hour at which it has to appear to be there as they pass, to the five minutes before. Undefined when they never pass, and for what
 * stands around the objective: the hour that counts is then theirs over it.
 */
function hourPassed(scene, called) {
  if (distance(called, scene.middle) <= AROUND_M) return undefined;
  const place = placeOfAsked(scene, called, NEAR_M),
    metS = Math.min(...guestsOf(scene).map((flight) => meetsAtS(flight, [place], NEAR_M) + scene.startUpS(flight)));
  return metS < Infinity ? Math.max(1, Math.floor((metS - place.afterS) / FIVE_MINUTES_S)) * FIVE_MINUTES_S : undefined;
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
  playerNear(scene, { called, isAsked, language }) {
    if (!called) return 'called';
    if (isAsked && !AIRCRAFT.includes(called.category)) {
      const place = placeOfAsked(scene, called, NEAR_M),
        distanceM = clearOf(scene, place, NEAR_M);
      const pos = { x: Math.round(place.x), y: Math.round(place.y) },
        spot = { kind: 'spot', name: `${ROAD_OF[language]} ${called.name}`, pos, radiusM: 100 };
      return { around: place.afterS ? spot : refOf(called), spawnId: called.id, distanceM, ...meantFor(scene, pos, distanceM) };
    }
    const around = placeIn(scene) ?? (scene.middle && refOf(scene.middle)),
      thing = scene.main ?? scene.target ?? scene.middle,
      isItself = around.id === called.id && around.kind === 'group',
      distanceM = clearOf(scene, thing, NEAR_M);
    return { around, spawnId: called.id, distanceM, ...meantFor(scene, isItself ? called.route[0] : thing, distanceM) };
  },
  ambush(scene) {
    const wakesM = ({ group, rangeM }) => clearOf(scene, group, Math.max(LEAST_AMBUSH_M, Math.round((rangeM * SHARE_OF_RANGE) / KM) * KM));
    const isPassed = (one) => guestsOf(scene).some((flight) => meetsAtS(flight, wayOfThing(one.group), wakesM(one)) < Infinity);
    const near = threatsIn(scene)
      .filter(({ rangeM }) => rangeM < MEDIUM_RANGE_M)
      .sort((a, b) => (a.group === scene.main) - (b.group === scene.main) || fromTheirWay(scene, a.group) - fromTheirWay(scene, b.group));
    const one = near.find(isPassed) ?? near[0]; // nobody falls in an ambush that is not on his way
    if (!one) return 'threat';
    const distanceM = wakesM(one);
    return { groupId: one.group.id, distanceM, ...meantFor(scene, one.group, distanceM) };
  },
  reinforceAtTime: (scene, { called, isAsked }) => (called ? { spawnId: called.id, ...hourFor(scene, called, isAsked) } : 'called'),
  reinforceMaybe: (scene, { called, isAsked }) => (called ? { spawnId: called.id, ...hourFor(scene, called, isAsked) } : 'called'),
  reactToLosses(scene, { called }) {
    if (!called) return 'called';
    // what is ours to hold is no loss of the enemy
    const held = scene.main?.side === scene.side ? [] : [scene.main];
    const watched = [...held, ...scene.enemies.toSorted(byNearest(scene.middle))].find(
      (group) =>
        group &&
        ON_THE_GROUND.includes(group.category) &&
        !scene.carried.has(group.id) &&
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
    if (!column) return 'column';
    const distanceM = clearOf(scene, column, 15000),
      stands = column.route[0]; // the sentence holds it where it starts
    return { groupId: column.id, distanceM, ...meantFor(scene, { route: [stands] }, distanceM) };
  },
  troopsArrived({ lifts, carried, all, side }) {
    const isOurs = ({ flightId, troops }) => all.find(({ id }) => id === flightId)?.side === side && !troops.some((id) => carried.has(id));
    const lift = lifts.find(isOurs);
    if (!lift) return 'lift';
    const { units } = all.find(({ id }) => id === lift.flightId);
    return { troops: lift.troops, to: { x: lift.to.x, y: lift.to.y }, distanceM: arrivalM(units.length) };
  },
  fightWaits(scene) {
    const fights = (side) => scene.all.filter((group) => group.category === 'vehicle' && group.side === side && !group.lateActivation
      && !scene.taken.has(group.id) && group.units.length > 1);
    const foes = fights(OTHER[scene.side]),
      pairs = fights(scene.side).flatMap((ours) => foes.map((theirs) => ({ ours, theirs, metres: distance(ours, theirs) })));
    const { ours, theirs } = pairs.filter(({ metres }) => metres < FACING_M).sort((a, b) => a.metres - b.metres)[0] ?? {};
    return ours ? { groupId: ours.id, otherId: theirs.id, distanceM: clearOf(scene, ours, 9000) } : 'facing';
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
    const afterS = homeS(scene); // the objective falls while they are all still in the air
    return target ? { target, ...(afterS && { afterS }) } : 'objective';
  },
};

/** The sentences that start from a thing of the map, and not from the list of the triggers: what one has to choose there. */
export const FROM_THE_MAP = { troopsCarried: 'troops', loadDelivered: 'load', troopsTogether: 'team' };

/** Two forces this near are there for each other. */
const FACING_M = 15000;
const CUT = { fr: 'Couper :', en: 'Switch off:' };
const ROAD_OF = { fr: 'la route de', en: 'the road of' };

/** A flight may leave on the next day; a sentence waits for a day at most. */
const isTooLate = (fields, values) => Object.entries(fields).some(([name, { type, max }]) => type === 'seconds' && values[name] > max);

/**
 * @param {{ state: object, tables: object }} ctx
 * @param {string} recipe
 * @param {Wish} wish
 * @returns {Start}
 */
export function startOf(ctx, recipe, wish) {
  if (FROM_THE_MAP[recipe]) return { lacks: FROM_THE_MAP[recipe] };
  const scene = sceneOf(ctx, wish),
    { language, toldAs = () => null, calls, fromTab = false } = wish;
  const called = calls ? scene.all.find(({ id }) => id === calls) : CALLED_FIRST[recipe] && scene.middle && calledBy(scene, recipe);
  const found = STARTS[recipe](scene, { called, isAsked: Boolean(calls) && !fromTab, toldAs, language });
  if (typeof found === 'string') return { lacks: found };
  const { fields } = ctx.tables.triggerRecipes.recipes[recipe];
  const values = { ...startValues(ctx.tables, recipe, language), ...(fields.side && { side: wish.side }), ...found };
  return isTooLate(fields, values) ? { lacks: 'hour' } : { values };
}

/**
 * As far as the routes say, does what a sentence tells come about for somebody? One whom it watches comes within its distance; the fighters
 * that it brings find somebody to meet them.
 * @param {{ state: object, tables: object }} ctx
 * @param {object} values  complete
 * @param {Wish} wish
 */
export function happens(ctx, { flightId, distanceM, around, groupId, spawnId, afterS, delayS = 0 }, wish) {
  const scene = sceneOf(ctx, wish),
    { all, team, middle, hasCover } = scene,
    groupOf = (id) => all.find((group) => group.id === id);
  let onS = afterS ?? (team ? team.atS + delayS : 0); // losses come at about H
  if (distanceM) {
    const ref = around ?? refOf({ id: groupId }),
      thing = (ref.kind === 'group' && groupOf(ref.id)) || placeOf(ctx.state, ref);
    const watched = flightId ? [groupOf(flightId)] : guestsOf(scene).filter(rolls);
    if (watched.length) onS = Math.min(...watched.map((flight) => meetsAtS(flight, wayOfThing(thing), distanceM)));
    if (onS === Infinity) return false;
  }
  const called = groupOf(spawnId);
  if (!called || called.side === scene.side || !AIRCRAFT.includes(called.category)) return true;
  return hasCover && (!team || isMet(team, onS + comesInS(called, middle)));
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
