/**
 * Ensembles: ours, which are made of our templates in a year, for a country, at a level; and where each thing of an ensemble falls once it
 * is put somewhere, on the ground that is there.
 *
 * @typedef {import('../core/ensembles.js').Ensemble} Ensemble
 * @typedef {{ x: number, y: number, headingDeg: number }} At  where the middle of an ensemble goes, and where its front looks
 * @typedef {{ type: string, category: string, side: string, x: number, y: number, headingDeg: number, group: number, why: string | null,
 *   fromM: number }} LaidUnit  `why`: what is wrong with its place; `fromM`: how far it stands from the one that it has in the ensemble
 * @typedef {{ input: Object, units: LaidUnit[], zones: Object[], aside: number[], asideM: number, bad: Map<string, Set<number>>,
 *   halted: number, elsewhere: Map<string, number>, foeM: number | null, isOff: boolean }} Laid
 *   `input`: what `place_ensemble` takes; `aside`: the groups that stand a little aside, by their place in the list, and `asideM` the
 *   furthest; `bad`: those that the ground does not take, by what is wrong; `halted`: how many left their route, which does not go there;
 *   `elsewhere`: the groups that go to another country than the one that was asked for, by its name; `foeM`: how far from one of its pads
 *   the enemy is, when he is so close that he would take it; `isOff`: a part of it is off the map
 */
import { headingAt, isOnRoad, placeAt, sideFor } from '../core/ensembles.js';
import { distance, offset } from '../core/geo.js';
import { groundProblem, hasGround, landOnLeg, waterOnLeg } from '../core/ground.js';
import { ON_ROAD, isAircraft } from '../core/kinds.js';
import { staysLike } from '../core/fitness.js';
import { foeBeside, trucksIn } from '../core/ops/farp.js';
import { isNearLine } from '../core/power-lines.js';
import { NEAR_ROAD_M } from '../core/route.js';
import { typeInfo } from '../core/tables.js';
import { groups as allGroups } from '../core/views.js';
import { LEVELS, findTemplate, inUse, templateInput, workOut } from './templates.js';

// ---------------------------------------------------------------- ours

export const everyEnsemble = ({ ensembles }) => ensembles.ensembles;
/** @returns {Object | undefined}  one of ours */
export const findEnsemble = (id, tables) => everyEnsemble(tables).find((one) => one.id === id);

const TRUCKS_BEHIND_M = 80, BETWEEN_TRUCKS_M = 15;      // as add_farp puts them: DCS looks for them up to 150 m
const USUAL_RADIO = { callsignId: 1, mhz: 127.5 };
const NO_ORDERS = { alarm: 0, dispersalS: 0 };
/** Guns and missiles are on alert, as in our templates, but when it is easy. */
const ON_ALERT = { easy: NO_ORDERS, normal: { alarm: 2, dispersalS: 0 }, hard: { alarm: 2, dispersalS: 0 } };

/**
 * One of ours as it stands in a year, at a level, for a country: in the form of one of the user.
 * @param {Object} ours  from `ensembles.json`
 * @param {{ level?: string, year: number, side: 'blue'|'red', country?: string, nameOf?: (name: { fr: string, en: string }) => string }}
 *   options  `nameOf`: in the language of the page
 * @returns {Ensemble}
 */
export function makeEnsemble(ours, { level = 'normal', year, side, country, nameOf = ({ en }) => en }, tables) {
  const options = { year, side, country };
  const groups = ours.pieces.flatMap((piece, site) => {
    const [ahead, right, headingDeg] = piece.at, at = { x: ahead, y: right, headingDeg };
    if (piece.pad) return padGroups(piece, { at, site, country, year, level, name: nameOf(piece.name) }, tables);
    const template = piece.template ? findTemplate(piece.template, tables) : asTemplate(ours, piece, site);
    if (template.years && !inUse(template, year)) return [];
    const most = LEVELS.indexOf(piece.most ?? level), held = LEVELS[Math.min(most, LEVELS.indexOf(level))];
    const resolved = workOut(template, { ...options, ...at, level: held, layout: piece.layout }, tables);
    if (!resolved.units.length) return [];
    const input = templateInput(resolved, { side, name: nameOf(template.name) });
    return groupsOf(input, { site, isTemplate: Boolean(piece.template), isMain: groupsSeen() });
  });
  return { id: ours.id, kind: 'ensemble', name: nameOf(ours.name), side, groups, zones: [], drawings: [] };
}

/** True once: the first group of a template carries the points of the whole. */
function groupsSeen() {
  let isFirst = true;
  return () => isFirst && !(isFirst = false);
}

/** A few units around our templates, in the form of a template, so that the year and the country change them in the same way. */
function asTemplate({ id }, { name, units, why }, site) {
  return { id: `${id} ${site}`, name, eras: [], levels: ON_ALERT, why, layouts: [{ id: 'A', moving: false, units }] };
}

/** What `place_template` would be given, as groups of an ensemble: a static is a group of its own. */
function groupsOf({ templateId, level, threatPoints, groups }, { site, isTemplate, isMain }) {
  return groups.flatMap(({ category, units, name, orders }) => {
    const kept = units.map(({ type, pos, headingDeg, skill, look }) => ({ type, ahead: pos.x, right: pos.y, headingDeg,
      ...(skill && { skill }), ...(look && { look }) }));
    const note = () => isTemplate && { template: { id: templateId, level, points: isMain() ? threatPoints : 0 } };
    if (category !== 'static') return [{ category, name, site, of: 'own', units: kept, orders, ...note() }];
    return kept.map((unit, i) => ({ category, name: units[i].name, site, of: 'own', units: [unit], ...note() }));
  });
}

/** A pad for helicopters with the trucks of its country and its year, which look at it. */
function padGroups({ pad, callsignId = USUAL_RADIO.callsignId, mhz = USUAL_RADIO.mhz }, { at, site, country, year, level, name }, tables) {
  const types = trucksIn(tables, country, year).map(({ type }) => type).filter(Boolean);
  const spots = types.map((_, i) => offset(at, at.headingDeg, -TRUCKS_BEHIND_M, (i - (types.length - 1) / 2) * BETWEEN_TRUCKS_M));
  const trucks = types.map((type, i) => ({ type, ahead: Math.round(spots[i].x), right: Math.round(spots[i].y), headingDeg: at.headingDeg,
    skill: tables.templates.skills[level] }));
  return [{ category: 'static', name, site, of: 'own', units: [{ type: pad, ahead: at.x, right: at.y, headingDeg: at.headingDeg }],
    radio: { callsignId, mhz } },
  ...(trucks.length ? [{ category: 'vehicle', name: `${name}-1`, site, of: 'own', units: trucks }] : [])];
}

/** Is this one of ours, still to be made? */
export const isOurs = (thing) => Array.isArray(thing?.pieces);

// ---------------------------------------------------------------- on the ground

const OF_A_PLACE = [15, 30, 45, 60, 80, 100, 125, 150];      // how far aside a group goes when its place does not do
const OF_A_SHIP = [200, 400, 700, 1000];
const WAYS = Array.from({ length: 16 }, (_, i) => i * 22.5);
const HULL_ENDS = [-0.45, 0, 0.45];                          // as src/core/hulls.js looks at it
const APART_M = 3, LEAST_APART_M = 8, VEHICLE_M = 5;

/** Half the length and half the width of what a unit covers, from corner to corner. */
function reachOf(tables, category, { type }) {
  const box = tables.unitSizes.boxesM[type], kinds = category === 'static' ? ['static', 'helicopter', 'plane'] : [category];
  if (box && category !== 'ship') return Math.hypot(Math.max(box[0], box[1]), Math.max(box[2], box[3]));
  const sizeM = kinds.map((kind) => typeInfo(tables, kind, type)?.sizeM).find(Boolean);
  return sizeM ? Math.hypot(sizeM[0], sizeM[1]) / 2 : VEHICLE_M;
}

/** What DCS calls the kind of a static: an aircraft can stand on an airfield, and a ship in the water. */
function kindOf(tables, { type, look }) {
  const known = typeInfo(tables, 'static', type);
  if (known) return known.category;
  return typeInfo(tables, 'plane', type) || typeInfo(tables, 'helicopter', type) ? 'Planes' : look?.category;
}

/** A pad, or a helicopter that stands on the ground: one comes down there, or leaves from there. */
const isForHelicopters = (tables, category, unit) => category === 'static'
  && (kindOf(tables, unit) === 'Heliports' || Boolean(typeInfo(tables, 'helicopter', unit.type)));

/** What is wrong with a place for a unit, by the ground alone: 'water', 'forest', 'town', 'building', 'slope', 'line'…, or null. */
function wrongPlace({ terrain, tables }, category, unit, place, road) {
  if (!terrain) return null;
  if (category === 'ship') {
    const lengthM = typeInfo(tables, 'ship', unit.type)?.sizeM?.[0] ?? 0;
    return HULL_ENDS.map((end) => groundProblem(terrain, category, offset(place, place.headingDeg, end * lengthM))).find(Boolean) ?? null;
  }
  const how = category === 'static' ? staysLike(kindOf(tables, unit)) : { road }, why = groundProblem(terrain, category, place, how);
  if (why || !hasGround(terrain)) return why;
  if (isForHelicopters(tables, category, unit) && isNearLine(terrain, place)) return 'line';
  return terrain.buildings.near(place, 0).length ? 'building' : null;
}

/** What stands on the map around a place, as discs that nothing goes on. */
function standingAround(state, tables, at, radiusM) {
  return allGroups(state).filter(({ category, route }) => !isAircraft(category) || route[0]?.type !== 'turningPoint')
    .flatMap(({ category, units }) => units.filter((unit) => distance(unit, at) < radiusM)
      .map((unit) => ({ x: unit.x, y: unit.y, reachM: reachOf(tables, category, unit) })));
}

const shifted = (place, by) => ({ ...place, x: Math.round((place.x + by.x) * 100) / 100, y: Math.round((place.y + by.y) * 100) / 100 });
const touches = (unit, others) => others.some((other) => (
  distance(unit, other) < Math.max(LEAST_APART_M, unit.reachM + other.reachM + APART_M)));

/**
 * Where all of an ensemble goes: each thing at its place beside the others. What the ground does not take, or what would stand on something
 * that is there, goes a little aside with all of its site, if there is room around; else it stays, and is in `bad`.
 * @param {Ensemble} ensemble @param {At} at
 * @param {{ side: 'blue'|'red'|'neutrals', countryOf: (side: string, category: string, types: string[]) => string, country?: string,
 *   layersAt?: (drawings: Object[], at: At) => Object[] }} given  `country`: the one that was asked for; `layersAt`: of
 *   src/export/drawn_kept.js, for what is drawn
 * @param {{ state: Object, terrain: Object | null, tables: Object }} ctx
 * @returns {Laid}
 */
export function layOut(ensemble, at, { side, country, countryOf, layersAt }, ctx) {
  const { tables, terrain } = ctx, sites = new Map(), laid = ensemble.groups.map((group) => laidGroup(group, at, tables));
  laid.forEach((group, i) => sites.set(group.site, [...(sites.get(group.site) ?? []), i]));
  const widest = Math.max(0, ...laid.flatMap(({ units }) => units.map((unit) => distance(unit, at) + unit.reachM)));
  const there = standingAround(ctx.state, tables, at, widest + OF_A_PLACE.at(-1) + 100), bad = new Map(), moved = new Map();
  /** What is wrong with a site, once it is moved by that much: nothing, or the first thing of each of its groups. */
  const wrongs = (members, by, others) => members.flatMap((i) => laid[i].units.map((unit) => {
    const place = by ? shifted(unit, by) : unit;
    return wrongPlace(ctx, laid[i].category, unit, place, laid[i].road) ?? (touches(place, others) ? 'taken' : null);
  }));
  const isClear = (members, by, others) => members.every((i) => laid[i].units.every((unit) => {
    const place = shifted(unit, by);
    return !touches(place, others) && !wrongPlace(ctx, laid[i].category, unit, place, laid[i].road);
  }));
  for (const [site, members] of sites) {
    const found = wrongs(members, null, there);
    if (!found.some(Boolean)) continue;
    const rings = members.some((i) => laid[i].category === 'ship') ? OF_A_SHIP : OF_A_PLACE;
    const others = [...there, ...laid.flatMap(({ units }, i) => (members.includes(i) ? [] : units.map((unit) => shifted(unit,
      moved.get(laid[i].site)?.by ?? { x: 0, y: 0 }))))];
    const room = rings.flatMap((farM) => WAYS.map((way) => ({ by: offset({ x: 0, y: 0 }, at.headingDeg + way, farM), farM })))
      .find(({ by }) => isClear(members, by, others));
    if (room) moved.set(site, room);
    else {
      let k = 0;
      for (const i of members) for (const unit of laid[i].units) unit.why = found[k++];
    }
  }
  laid.forEach((group, i) => {
    for (const { why } of group.units) if (why) bad.set(why, (bad.get(why) ?? new Set()).add(i));
  });
  return finished(ensemble, at, { laid, moved, bad, side, country, countryOf, layersAt }, ctx);
}

function laidGroup(group, at, tables) {
  const { category, units } = group;
  return { ...group, road: isOnRoad(group), units: units.map((unit) => ({ ...unit, category, ...placeAt(at, unit),
    headingDeg: headingAt(at, unit), reachM: reachOf(tables, category, unit), why: null })) };
}

function finished(ensemble, at, { laid, moved, bad, side, country, countryOf, layersAt }, ctx) {
  const elsewhere = new Map(), aside = [];
  let halted = 0, isOff = [...bad.keys()].includes('outside');
  const groups = laid.map((group, i) => {
    const { by = { x: 0, y: 0 }, farM = 0 } = moved.get(group.site) ?? {};
    const { category, name, site, of, orders, late, settings, radio } = group, told = group.told && toldThere(group.told, at);
    isOff ||= Boolean(told?.tasks?.some(({ params: { pos } }) => pos && ctx.terrain?.ground(pos) === 'outside'));
    if (farM) aside.push(i);
    const route = group.route && routeAt(ctx.terrain, group, at, by), own = sideFor(of, side);
    if (group.route && !route) halted += 1;
    if (group.road && route?.[0].formation !== ON_ROAD) offRoad(ctx, group, by, (why) => bad.set(why, (bad.get(why) ?? new Set()).add(i)));
    const types = group.units.map(({ type }) => type), given = countryOf(own, category, types);
    if (own === side && country && given !== country) elsewhere.set(given, (elsewhere.get(given) ?? 0) + 1);
    const isWrong = group.units.some(({ why }) => why && !['taken', 'building'].includes(why));
    return { category, side: own, country: given, name, site, units: group.units.map((unit) => unitInput(unit, by, Boolean(route))),
      ...(route && { route }), ...(orders && { orders }), ...(late && { lateActivation: true }), ...(settings && { settings }),
      ...(radio && { radio }), ...(told && { told }), ...(group.template && { template: group.template }),
      ...(isWrong && { evenIfBadGround: true }) };
  });
  const zones = ensemble.zones.map(({ name, radiusM, corners, color, hidden, properties, ...spot }) => ({ name,
    ...(corners ? { corners: corners.map((corner) => placeAt(at, corner)) } : { pos: placeAt(at, spot), radiusM: Math.max(1, radiusM) }),
    ...(color && { color }), ...(hidden && { hidden }), ...(properties && { properties }) }));
  isOff ||= zones.some(({ pos, corners }) => (corners ?? [pos]).some((point) => ctx.terrain?.ground(point) === 'outside'));
  const drawings = ensemble.drawings.length && layersAt
    ? layersAt(ensemble.drawings.map((layer) => ({ ...layer, to: whoSees(layer.to, side) })), at) : [];
  const units = laid.flatMap((group, i) => group.units.map(({ type, category, why, headingDeg, ...place }) => {
    const { by = { x: 0, y: 0 }, farM = 0 } = moved.get(group.site) ?? {}, { x, y } = shifted(place, by);
    return { type, category, side: sideFor(group.of, side), x, y, headingDeg, group: i, why, fromM: farM };
  }));
  return { input: { groups, ...(zones.length && { zones }), ...(drawings.length && { drawings }) }, units, zones, aside,
    asideM: Math.max(0, ...[...moved.values()].map(({ farM }) => farM)), bad, halted, elsewhere, isOff,
    foeM: foeOfPads(ctx, groups, laid) };
}

/** What a group is told at its start, with the places of the map: one to fire on turns with the ensemble, and does not go aside. */
const toldThere = (told, at) => ({ ...told, ...(told.tasks && { tasks: told.tasks.map(({ spot, ...task }) => (
  spot ? { ...task, params: { ...task.params, pos: placeAt(at, spot) } } : task)) }) });

/** How far the closest enemy of a pad stands, in the mission or in the ensemble itself. */
function foeOfPads({ state, tables }, groups, laid) {
  const places = groups.map(({ category, side, units }) => ({ category, side, units: units.map(({ pos }) => pos) }));
  const pads = places.filter((_, i) => laid[i].category === 'static' && kindOf(tables, laid[i].units[0]) === 'Heliports');
  if (!pads.length) return null;
  const all = [...allGroups(state), ...places], near = pads.map(({ side, units: [pos] }) => foeBeside(all, side, pos)?.distanceM);
  return near.filter((metres) => metres !== undefined).sort((a, b) => a - b)[0] ?? null;
}

/** A group that was let stand in a village because it starts on a road, and that has none here. */
function offRoad(ctx, { category, units }, by, say) {
  for (const unit of units) {
    unit.why ??= wrongPlace(ctx, category, unit, shifted(unit, by), false);
    if (unit.why) say(unit.why);
  }
}

const whoSees = (to, side) => (to === 'own' || to === 'foe' ? (side === 'neutrals' ? null : sideFor(to, side)) : to);

/** On a route, DCS sets the headings. */
function unitInput({ type, headingDeg, skill, livery, dead, look, ...place }, by, isLed) {
  const { x, y } = shifted(place, by);
  return { type, pos: { x, y }, ...(!isLed && { headingDeg }), ...(skill && { skill }), ...(livery && { livery }), ...(dead && { dead }),
    ...(look && { look }) };
}

/** The points of a route, those that follow the roads back on one; null when the group cannot go that way. */
function routeAt(terrain, { category, units, route }, at, by) {
  const points = route.map(({ ahead, right, ...point }) => {
    const pos = shifted(placeAt(at, { ahead, right }), by);
    if (point.formation !== ON_ROAD || !hasGround(terrain)) return { ...point, pos };
    const road = terrain.roads.nearest(pos, NEAR_ROAD_M);
    return road ? { ...point, pos: { x: road.x, y: road.y } } : { ...point, pos, formation: 'Off Road' };
  });
  if (!terrain) return points;
  const ways = [{ pos: shifted(units[0], by), formation: points[0].formation }, ...points];
  const barred = category === 'ship' ? landOnLeg : waterOnLeg;
  const isOpen = ways.slice(1).every(({ pos, formation }, i) => {
    const before = ways[i], isRoad = formation === ON_ROAD;
    if (terrain.ground(pos) === 'outside' || (!isRoad && groundProblem(terrain, category, pos))) return false;
    return (isRoad && before.formation === ON_ROAD) || !barred(terrain, before.pos, pos);
  });
  return isOpen ? points : null;
}

// ---------------------------------------------------------------- another place

const RINGS_M = [100, 200, 300, 400, 500, 650, 800, 1000, 1250, 1500, 1750, 2000, 2500, 3000];
const LEAST_WAYS = 8, STEP_M = 250;

/**
 * The closest place around that takes all of it, the same way round; null when there is none within 3 km.
 * @param {Parameters<typeof layOut>} asked  the same things as for `layOut`
 * @returns {{ at: At, laid: Laid } | null}
 */
export function closestRoom(ensemble, at, given, ctx) {
  const centre = { x: at.x, y: at.y };
  for (const farM of RINGS_M) {
    const count = Math.max(LEAST_WAYS, Math.round((2 * Math.PI * farM) / STEP_M));
    for (let i = 0; i < count; i++) {
      const { x, y } = offset(centre, (360 * i) / count, farM), spot = { x: Math.round(x), y: Math.round(y), headingDeg: at.headingDeg };
      const wrong = ensemble.groups.filter((group) => group.units.some((unit) => wrongPlace(ctx, group.category, unit,
        { ...placeAt(spot, unit), headingDeg: headingAt(spot, unit) }, isOnRoad(group)))).length;
      // one that would put most of its groups aside is no longer itself
      if (wrong > ensemble.groups.length / 4) continue;
      const laid = layOut(ensemble, spot, given, ctx);
      if (!laid.bad.size && !laid.isOff) return { at: spot, laid };
    }
  }
  return null;
}

/** The closest road, and which way it goes there: the one of its two ways that looks the most to `aheadDeg`. */
export function onRoad(terrain, point, aheadDeg, withinM) {
  const road = hasGround(terrain) ? terrain.roads.nearest(point, withinM, { tracks: false }) : null;
  if (!road) return null;
  const turned = Math.abs(((road.headingDeg - aheadDeg + 540) % 360) - 180) > 90;
  return { x: Math.round(road.x), y: Math.round(road.y), headingDeg: Math.round((road.headingDeg + (turned ? 180 : 0)) % 360) };
}
