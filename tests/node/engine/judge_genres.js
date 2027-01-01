/**
 * What each genre asks of a mission, on top of the rules of `judge.js` that every mission keeps. Like it, this file borrows nothing from
 * the generator: hours are worked out from the routes, and what stands between two forces is looked at on the map.
 */
import { runOperation } from '../../../src/core/ops/registry.js';
import { groups } from '../../../src/core/views.js';
import { WAY, isSentThere, startMinAt, unchanged } from './judge.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const heading = (a, b) => (Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + 360) % 360;
const between = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
const MEDIUM_RANGE_M = 13000;
/** What a tank, a carrier and a man on foot are worth against vehicles, twice over. */
const WORTH = { tank: 20, carrier: 10, infantry: 2 };
const CREW = { Average: 1, Good: 1.2, High: 1.4 };
/** The eyes of a crew, and how wrong the heights of the map may be. */
const [EYES_M, HEIGHT_DOUBT_M] = [3, 0];

/** @returns {string[]} one line per broken rule. The arguments are those of `judge`. */
export function judgeGenre({ before, after }, order, result, { terrain, tables }) {
  const wrong = [];
  const say = (rule, group, detail = '') => wrong.push(`${rule} ${group ? `${group.name} ` : ''}${detail}`.trim());
  const all = groups(after);
  const old = unchanged(before, after, result.operations);
  const byId = (id) => all.find((g) => g.id === id);
  // the summary that stays in the mission: the references of the batch are numbers there
  const noted = after.meta.generator.summary;
  const context = {
    all, drawn: all.filter((g) => !old.has(g)).filter(isSentThere(after)), byId, noted, order, result, terrain, tables, say,
    told: new Set(result.refused.map((r) => r.code)),
    refused: new Set(result.refused.map((r) => r.role)),
    enemy: order.side === 'blue' ? 'red' : 'blue', after, isAsked: order.objective.groupId !== undefined,
    rangeOf: (g) => Math.max(0, ...g.units.map((u) => (tables.threatWeights.units[u.type] || {}).rangeM || 0)),
  };
  if (noted.genre !== order.genre) say('G0 another genre is noted', null, noted.genre);
  checkSuccess(context);
  checkHours(context);
  ({ support: checkSupport, interdiction: checkInterdiction, airDefence: checkAirDefence }[order.genre] || (() => {}))(context);
  return wrong;
}

const SUCCESS = { strike: 'DESTROY_OBJECTIVE', support: 'FRIENDS_HOLD', interdiction: 'STOP_BEFORE', airDefence: 'SILENCE_SITE',
  transport: 'DELIVER' };

/** The mission says what it is won with, and that thing is in it. */
function checkSuccess({ noted: { success }, byId, after, order, enemy, isAsked, say }) {
  // a column that is there before the players is no longer to be stopped: `checkInterdiction` says whether that is so
  const isTooLate = order.genre === 'interdiction' && isAsked && success.code === 'DESTROY_OBJECTIVE';
  if (success.code !== SUCCESS[order.genre] && !isTooLate) say('G1 success', null, success.code);
  const target = after.meta.targets.find((t) => t.id === success.targetId);
  const group = byId(success.groupId);
  if (!target && !group) say('G1 nothing to win with');
  // men are taken to troops of ours, who hold the place
  const wanted = order.genre === 'transport' ? order.side : enemy;
  if (group && group.side !== wanted && !isAsked) say('G1 not of the side that it should be', group);
  const { objective } = after.meta;
  if (objective.group !== success.groupId || objective.target !== success.targetId) say('G1 not the objective of the mission');
}

const legS = (a, b) => distance(a, b) / 1000 / b.speedKmh * 3600;
/** Those that the draw sent there, whoever flies them. */
/** Those of the order: the helicopter that guards a ship goes with its ship, and over no objective. */
const flightsOf = (drawn) => drawn.filter((g) => (g.players || g.meta?.role === 'flight') && !g.meta?.rescueOf);

/** The hour of a flight over the objective, from the one that its first point is locked at; DCS leaves the engines out of any other. */
function hourOver(g, context) {
  const over = g.route.findIndex((p) => p.name === 'OBJ');
  const from = g.route[1].etaS + (g.route[1].timeLocked ? 0 : startMinAt(g, context) * 60);
  return g.route.slice(2, over + 1).reduce((s, p, i) => s + legS(g.route[i + 1], p), from);
}

/**
 * The engines, longer on a large airfield and shorter on a ship, fifteen minutes for a plane, then the way to the first point, give or take
 * the taxiways; and over the objective before the session ends, or it is said.
 */
function checkHours(context) {
  const { drawn, order, told, tables, result, say } = context;
  flightsOf(drawn).forEach((g) => {
    const { kmh } = WAY[g.category], startMin = startMinAt(g, context);
    const [start, first] = g.route;
    // whoever has an hour of his own, that the session does not hold, has none at his points, and it is said
    if (!first.timeLocked && result.refused.some((r) => r.code === 'OWN_HOUR' && r.params.name === g.name)) return;
    if (!first.timeLocked) say('G2 no hour', g);
    const pace = kmh(tables.threatWeights.aircraft[g.units[0].type].cruiseKmh);
    const left = first.etaS - startMin * 60 - distance(start, first) / 1000 / pace * 3600;
    if (left < -60) say('G2 too early to be there', g, Math.round(left));
    const overMin = Math.round(hourOver(g, context) / 60);
    const isSaid = told.has('TOO_FAR_FOR_SESSION') || told.has('TOO_SHORT_TOGETHER');
    // whoever strikes at an hour of his own waits for nobody, and nobody for him
    const isHis = order.genre === 'strike' && start.etaS > 0;
    if (overMin > order.sessionMin - 10 && !isSaid && !isHis) say('G2 over the objective too late', g, overMin);
  });
}

function worthOf({ units }, { vehicles: { types } }) {
  return units.reduce((sum, u) => sum + (WORTH[types[u.type]?.family] || 0) * (CREW[u.skill] || 1), 0);
}

/** The units of a group once at the end of its route. */
const atTheEnd = (g) => {
  const last = g.route.at(-1) || g;
  return g.units.map((u) => ({ ...u, x: u.x + last.x - g.x, y: u.y + last.y - g.y }));
};

const middleOf = (units) => ({
  x: units.reduce((sum, u) => sum + u.x, 0) / units.length, y: units.reduce((sum, u) => sum + u.y, 0) / units.length,
});

/** By how much the ground stands above the line from one place to another, in metres. */
function hillOn(terrain, [a, b]) {
  const steps = Math.ceil(distance(a, b) / 40);
  const [from, to] = [a, b].map((p) => terrain.altitudeM(p) + EYES_M);
  return Math.max(...Array.from({ length: steps }, (_, i) => i / steps).map((k) => (
    terrain.altitudeM({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }) - from - (to - from) * k)));
}

/** A road, or some water, on the line between two places. */
function crossesSomething(terrain, a, b) {
  const steps = Math.round(distance(a, b) / 50);
  return Array.from({ length: steps }, (_, i) => ({ x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps }))
    .some((p) => terrain.ground(p) === 'water' || terrain.roads.nearest(p, 150));
}

/** How far a gun goes, and the missiles that are fired standing still, as the table says: what DCS shows is written there alone. */
const rangeIn = (kind, { type }, { vehicles: { types }, groundRanges }) => (
  (groundRanges.types[type]?.[kind] ?? groundRanges.usual[types[type]?.family]?.[kind])?.m ?? 0);
const gunOf = ({ units }, tables) => Math.max(0, ...units.map((u) => rangeIn('gun', u, tables)));
const missileOf = ({ units }, tables) => Math.max(0, ...units.map((u) => rangeIn('missile', u, tables)));

/** What DCS makes of a speed that is written: on the roads of each map, and across the fields, where light armour holds nearly all. */
const HELD = { road: { Syria: 0.95, GermanyCW: 0.85 }, usualRoad: 0.9, fields: 0.8, light: 0.95 };
const isLight = ({ units }, { vehicles: { types } }) => units.every(({ type }) => types[type]?.family === 'carrier');
const heldBy = (g, tables) => (isLight(g, tables) ? HELD.light : HELD.fields);

/** Where the units of a group are, so many seconds after the start: straight on, whatever the ground. */
function placesAt(g, atS, tables) {
  let left = atS * heldBy(g, tables);
  for (let i = 1; i < g.route.length; i++) {
    const [a, b] = [g.route[i - 1], g.route[i]];
    const share = left / legS(a, b);
    if (share < 1) return moveBy(g, a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share);
    left -= legS(a, b);
  }
  return atTheEnd(g);
}

const moveBy = (g, x, y) => g.units.map((u) => ({ ...u, x: u.x + x - g.x, y: u.y + y - g.y }));
const shareOfPairs = (ours, theirs, test) => ours.flatMap((a) => theirs.map((b) => Number(test(a, b))))
  .reduce((sum, one) => sum + one, 0) / (ours.length * theirs.length);

const apartOf = (ours, theirs) => Math.min(...ours.flatMap((a) => theirs.map((b) => distance(a, b))));

/** From how far the tanks of a force open, with the longest of their weapons; 0 without any. */
const opensOf = ({ units }, { vehicles: { types }, groundRanges }) => Math.max(0, ...units
  .filter(({ type }) => types[type]?.family === 'tank').map(({ type }) => groundRanges.types[type].opens.m));

/** How long the one that comes drives before it is in range: of the guns of either, or of the missiles of the one that stands. */
function drivesFor(foe, ours, tables) {
  const stands = [foe, ours].find((g) => g.route.length < 2) ?? ours;
  const isLaunched = !stands.units.some(({ type }) => tables.groundRanges.types[type]?.missile?.heldBack);
  const rangeM = Math.max(gunOf(foe, tables), gunOf(ours, tables), opensOf(foe, tables), opensOf(ours, tables),
    isLaunched ? missileOf(stands, tables) : 0);
  const lengthS = (g) => g.route.slice(1).reduce((s, p, i) => s + legS(g.route[i], p), 0) / heldBy(g, tables);
  const lastS = Math.max(...[foe, ours].map(lengthS));
  for (let s = 0; s < lastS; s += 10) if (apartOf(placesAt(foe, s, tables), placesAt(ours, s, tables)) < rangeM) return s;
  return lastS;
}

/** When a flight is first so near to a place, by the hours of its points. */
function entersAt(g, place, distanceM, context) {
  const over = g.route.findIndex((p) => p.name === 'OBJ');
  let hourS = hourOver(g, context);
  for (let i = over; i > 1; i--) hourS -= legS(g.route[i - 1], g.route[i]);
  for (let i = 1; i < over; i++) {
    const [a, b] = [g.route[i], g.route[i + 1]];
    for (let k = 0; k < 100; k++) {
      const at = { x: a.x + (b.x - a.x) * k / 100, y: a.y + (b.y - a.y) * k / 100 };
      if (distance(at, place) < distanceM) return hourS + legS(a, b) * k / 100;
    }
    hourS += legS(a, b);
  }
  return hourS;
}

/** Nothing but open ground between two vehicles, for all but the first and the last hundred metres. */
function isInTheOpen(terrain, a, b) {
  const steps = Math.ceil(distance(a, b) / 50);
  return Array.from({ length: Math.max(0, steps - 4) }, (_, i) => (i + 2) / steps)
    .every((k) => !['forest', 'town'].includes(terrain.ground({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k })));
}

/** With a gun of tank or a missile against tanks; the others hardly reach two kilometres. */
const REACHES = /^(BMP|BMD|M-2 |M1045|M1134|VAB_M|BRDM-2_m)/;

/**
 * Two forces that end face to face at 1.5 to 3 km over free ground, with something between them; ours is the weaker. Until the players are
 * near, both sleep, out of range of any weapon of the other.
 */
function checkSupport(context) {
  const { all, drawn, byId, noted, order, after, terrain, tables, say, rangeOf, enemy, isAsked, told } = context;
  const [foe, ours] = [byId(noted.success.groupId), byId(noted.success.friendsId)];
  if (!ours || ours.side !== order.side) { say('S1 nobody to help'); return; }
  const [theirPlaces, ourPlaces] = [foe, ours].map(atTheEnd);
  if (!isAsked) {
    const apart = ourPlaces.flatMap((a) => theirPlaces.map((b) => distance(a, b)));
    if (Math.min(...apart) < 1450 || Math.min(...apart) > 3050) say('S2 not face to face', ours, Math.round(Math.min(...apart)));
    if (Math.max(...apart) > 4000) say('S2 scattered', ours, Math.round(Math.max(...apart)));
    // a formation comes to its place turned another way than it started: a few of its vehicles may end in the edge of a wood
    [ourPlaces, theirPlaces].forEach((places) => {
      const off = places.filter((u) => terrain.ground(u) !== 'free').length;
      if (off > places.length / 3) say('S3 no ground to fight on', ours, off);
    });
    if (shareOfPairs(ourPlaces, theirPlaces, (a, b) => isInTheOpen(terrain, a, b)) < 0.4) say('S2 woods or houses between them', ours);
    [foe, ours].filter((g) => drawn.includes(g)).forEach((g) => {
      const reaches = ({ type }) => tables.vehicles.types[type].family === 'tank' || REACHES.test(type);
      if (!g.units.some(reaches)) say('S12 nobody reaches the others', g);
    });
    // from the middle of a force to that of the other, or to the leader of the one that comes
    const [a, b] = [ours, foe].map((g) => (g.route.length > 1 ? g.route.at(-1) : middleOf(g.units)));
    const lines = [[a, b], [ourPlaces, theirPlaces].map(middleOf)];
    const hillM = terrain.altitudeM ? Math.min(...lines.map((line) => hillOn(terrain, line))) : 0;
    if (hillM > HEIGHT_DOUBT_M) say('S2 a hill between them', ours, Math.round(hillM));
    if (!lines.some((line) => crossesSomething(terrain, ...line))) say('S3 nothing between them', ours);
  }
  const [own, against] = [ours, foe].map((g) => worthOf(g, tables));
  if (!isAsked && (against / own < 1.02 || against / own > 1.9)) say('S4 not a stronger enemy', foe, (against / own).toFixed(2));

  const moves = [foe, ours].filter((g) => g.route.length > 1);
  const { sentences } = runOperation({ state: after, terrain: null, tables }, 'list_triggers', {});
  const waits = sentences.filter((s) => s.recipe === 'fightWaits');
  const isOfBoth = ({ values: { groupId, otherId } }) => [foe.id, ours.id].every((id) => [groupId, otherId].includes(id));
  if (!isAsked && (waits.length !== 1 || !isOfBoth(waits[0]))) { say('S5 they do not wait for the players', ours, waits.length); return; }
  if (!isAsked) checkWaiting(context, { foe, ours, moves, sentence: waits[0] });

  // who comes drives over nobody, and least of all over his own guns
  moves.filter((g) => drawn.includes(g)).forEach((g) => {
    const [from, to] = [g.route[0], g.route.at(-1)];
    all.filter((other) => other !== g && ['vehicle', 'static'].includes(other.category) && other.route.length < 2).forEach((other) => {
      const nearest = Math.min(...other.units.flatMap((u) => g.units.map((v) => (
        distanceToLeg(u, moveBy({ ...g, units: [v] }, from.x, from.y)[0], moveBy({ ...g, units: [v] }, to.x, to.y)[0])))));
      if (nearest < 80) say('S11 drives over', g, `${other.name} ${Math.round(nearest)}`);
    });
  });
  drawn.filter((g) => g.side === enemy && g.category === 'vehicle' && rangeOf(g) > MEDIUM_RANGE_M)
    .forEach((g) => say('S7 a medium range', g));
  const [ourEnd, theirEnd] = [ours, foe].map((g) => g.route.at(-1) || g);
  // of a second objective, the main group: its own guard stands around it
  const isWithIt = (g) => (/^second/.test(g.meta.slot) ? g.name === g.meta.site : ['airDefence', 'close'].includes(g.meta.role));
  drawn.filter((g) => g.side === enemy && isWithIt(g)).forEach((g) => {
    const ahead = distance(g, theirEnd) * Math.cos(between(heading(theirEnd, g), heading(theirEnd, ourEnd)) * Math.PI / 180);
    if (ahead > 600) say('S10 in front of its own line', g, Math.round(ahead));
  });
  const smokes = sentences.filter((s) => s.recipe === 'radioCommand' && [foe.id, ours.id].includes(s.values.at.id));
  if (smokes.length !== 1) { say('S8 smoke', null, smokes.length); return; }
  const marked = byId(smokes[0].values.at.id);
  if (marked.route.length > 1 && !isAsked) say('S8 smoke on a force that moves', marked);
  if (smokes[0].values.colour !== (marked === ours ? 'green' : 'red')) say('S8 colour', marked, smokes[0].values.colour);
  flightsOf(drawn).forEach((g) => {
    const [over, ip] = ['OBJ', 'IP'].map((name) => g.route.find((p) => p.name === name));
    const isTold = told.has('ROUTE_KEPT') || told.has('OVER_FRIENDS');
    if (over && ip && !isTold && between(heading(over, ip), heading(over, ourEnd)) < 35) {
      say('S9 fires over our troops', g);
    }
  });
}

/** They sleep out of range; whoever comes wakes them on his way in, and is there as they open fire: neither long before nor after. */
function checkWaiting(context, { foe, ours, moves, sentence }) {
  const { all, drawn, byId, order, noted, tables, say, told } = context, { values: { groupId, flights, distanceM }, problems } = sentence;
  problems.forEach(({ code }) => say('S5 something is said against it', ours, code));
  const stands = byId(groupId), rangeM = Math.max(...[foe, ours].flatMap((g) => [gunOf(g, tables), missileOf(g, tables)]));
  if (stands.route.length > 1) say('S5 they wake around one that goes away', stands);
  if (apartOf(foe.units, ours.units) < rangeM) say('S6 in range from the start', ours, Math.round(apartOf(foe.units, ours.units)));
  if (moves.length !== 1) say('S6 one of the two comes to the other', ours, moves.length);
  const flying = all.filter((g) => g.side === order.side && ['plane', 'helicopter'].includes(g.category) && !g.lateActivation);
  flying.filter((g) => distance(g, stands) < distanceM).forEach((g) => say('S6 awake from the start', g));
  const comes = flightsOf(drawn).filter((g) => g.route.some((p) => p.name === 'OBJ') && (!flights || flights.includes(g.id)));
  if (!comes.length) return;
  const wakesS = Math.min(...comes.map((g) => entersAt(g, stands, distanceM, context))), drivesS = drivesFor(foe, ours, tables);
  const firstS = Math.min(...comes.map((g) => hourOver(g, context))), shotS = wakesS + drivesS;
  if (Math.abs(shotS - noted.contact.atS) > 90) say('S6 another hour is told', ours, Math.round(shotS - noted.contact.atS));
  const lateS = shotS - firstS;
  // tanks that are in range of the others as they wake fire at once: they wake as the players arrive, 90 s before at most
  if (apartOf(foe.units, ours.units) < Math.max(opensOf(foe, tables), opensOf(ours, tables))) {
    if ((lateS < -90 || lateS > 0) && !told.has('OWN_HOUR')) say('S6 the players miss the fight', null, Math.round(lateS));
    return;
  }
  if (drivesS < 150 || drivesS > 12 * 60) say('S6 no time, or too much', ours, Math.round(drivesS));
  if ((lateS < -30 || lateS > 8 * 60) && !told.has('OWN_HOUR')) say('S6 the players miss the fight', null, Math.round(lateS));
}

function distanceToLeg(p, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const share = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return distance(p, { x: a.x + dx * share, y: a.y + dy * share });
}
const distanceToWay = (p, points) => Math.min(...points.slice(1).map((q, i) => distanceToLeg(p, points[i], q)));

/** The whole way of a group on the roads: { points, lengthM, hourAt(metres) }. */
function roadOf(g, terrain) {
  const held = HELD.road[terrain.theatre] ?? HELD.usualRoad;
  const legs = g.route.slice(1).map((p, i) => ({ path: terrain.roads.path(g.route[i], p), speedKmh: p.speedKmh * held }));
  if (legs.some(({ path }) => !path)) return null;
  const at = (atS) => {
    let left = atS;
    for (const { path: { points, lengthM }, speedKmh } of legs) {
      const tookS = lengthM / speedKmh * 3.6;
      if (left <= tookS) return along(points, left * speedKmh / 3.6);
      left -= tookS;
    }
    return g.route.at(-1);
  };
  const lastS = legs.reduce((s, { path, speedKmh }) => s + path.lengthM / speedKmh * 3.6, 0);
  return { at, lastS, points: legs.flatMap(({ path }) => path.points) };
}

function along(points, metres) {
  let left = metres;
  for (let i = 1; i < points.length; i++) {
    const leg = distance(points[i - 1], points[i]);
    if (left <= leg) {
      const k = leg ? left / leg : 0;
      return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * k, y: points[i - 1].y + (points[i].y - points[i - 1].y) * k };
    }
    left -= leg;
  }
  return points.at(-1);
}

/** A column on the roads, met by the players, with time left before it is through; short range at most rolls with it. */
function checkInterdiction(context) {
  const { all, drawn, byId, noted, order, terrain, tables, say, rangeOf, isAsked, enemy, told, refused } = context;
  const column = byId(noted.success.groupId);
  const { objective, end, base } = noted;
  const road = column.followsRoads && roadOf(column, terrain);
  if (column.route.length < 2 || (!road && !isAsked)) { say('I1 not on the road', column); return; }
  if (!road) return;
  flightsOf(drawn).forEach((g) => {
    const metres = distance(road.at(hourOver(g, context)), objective);
    if (metres > 3500 && !told.has('ROUTE_KEPT') && !told.has('COLUMN_PASSED')) say('I2 the players miss it', g, Math.round(metres));
  });
  // nobody is asked to stop what is there already, nor told that it is late when it is not
  const comes = flightsOf(drawn).map((g) => hourOver(g, context));
  const leftMin = comes.length ? (road.lastS - Math.min(...comes)) / 60 : (road.lastS - noted.meeting.atS) / 60;
  const isToStop = noted.success.code === 'STOP_BEFORE';
  if (isToStop && leftMin < 3) say('I9 to be stopped, and there already', column, Math.round(leftMin));
  if (!isToStop && leftMin > 7) say('I9 there is time to stop it', column, Math.round(leftMin));
  if (!isToStop !== told.has('COLUMN_ARRIVES_FIRST')) say('I9 not told', column);
  checkRoad({ all, drawn, column, terrain, tables, order, say, told });
  if (distance(end, column.route.at(-1)) > 5) say('I3 another end is told', column);
  if (Math.abs(end.atS - road.lastS) > 60) say('I3 another hour is told', column, Math.round(end.atS - road.lastS));
  if (isAsked) return;
  if (end.atS - noted.meeting.atS < 14 * 60) say('I3 through too soon', column, Math.round((end.atS - noted.meeting.atS) / 60));
  // one that stays from an earlier draw went to the front of another base; near a place that was asked, any road will do
  const isFree = drawn.includes(column) && !order.objective.near;
  if (isFree && distance(end, base) > distance(column, base) - 3500) say('I3 not to the front', column);
  if (distance(end, base) < 7500) say('I3 ends on our base', column);
  const around = [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => deg * Math.PI / 180)
    .map((a) => ({ x: objective.x + 400 * Math.cos(a), y: objective.y + 400 * Math.sin(a) }));
  const houses = [objective, ...around].filter((p) => terrain.ground(p) === 'town').length;
  if (houses > 2 && drawn.includes(column)) say('I6 met among the houses', column);
  const farM = distance(column, objective);
  if (noted.meeting.atS < 12 * 60 || farM < 2500) say('I3 there from the start', column, Math.round(farM));

  const escort = drawn.filter((g) => g.meta.site === column.meta.site && g !== column);
  if (drawn.includes(column) && !escort.length && !refused.has('escort')) say('I4 no escort, and not told', column);
  escort.forEach((g) => {
    if (g.meta.role !== 'airDefence') say('I4 what is that', g, g.meta.role);
    if (rangeOf(g) > 9000) say('I4 the escort shoots far', g, rangeOf(g));
    const [head, tail] = [g.units[0], column.units.at(-1)];
    if (distance(head, tail) > 300) say('I4 the escort is away', g, Math.round(distance(head, tail)));
    if (g.route.some((p, i) => i && p.speedKmh !== column.route[i]?.speedKmh)) say('I4 another pace', g);
  });
  const decoys = all.filter((g) => g.side === enemy && g.meta?.slot === 'decoy');
  if (order.difficulty !== 'hard' && decoys.length) say('I5 a decoy in a mission that is not hard', decoys[0]);
  if (order.difficulty === 'hard' && !decoys.length && !refused.has('decoy')) say('I5 no decoy, and not told');
  decoys.forEach((g) => {
    const path = roadOf(g, terrain);
    if (!path || !g.followsRoads) { say('I5 the decoy is off the road', g); return; }
    if (![g, column].every((c) => drawn.includes(c))) return; // one of them stays from an earlier draw
    if (path.points.some((p) => distance(p, objective) < 4500)) say('I5 the decoy comes to the meeting', g);
    const looks = Array.from({ length: 41 }, (_, i) => path.at(path.lastS * i / 40));
    const shared = looks.filter((p) => distanceToWay(p, road.points) < 300).length / looks.length;
    if (shared > 0.4) say('I5 the decoy is on the same road', g, shared.toFixed(2));
    if (!/^OBJ-\d+$/.test(g.name)) say('I5 its name tells', g);
  });
}

const FIGHTS = ['tank', 'carrier', 'infantry', 'artillery', 'aaa', 'sam'];

/** A column that we place meets no troops of the players on its way, and drives over nobody; that of the user may, and it is told. */
function checkRoad({ all, drawn, column, terrain, tables, order, say, told }) {
  const fights = (g) => g.units.some((u) => FIGHTS.includes(tables.vehicles.types[u.type]?.family));
  const troops = all.filter((g) => g.side === order.side && g.category === 'vehicle' && fights(g));
  const columns = all.filter((g) => (g === column || g.meta?.slot === 'decoy') && g.route.length > 1);
  columns.forEach((g) => {
    const points = [g, ...roadOf(g, terrain).points];
    const nearest = troops.map((t) => ({ t, metres: distanceToWay(t, points) })).filter(({ metres }) => metres < 4600);
    const isOurs = drawn.includes(g);
    nearest.filter(({ t }) => isOurs || drawn.includes(t)).forEach(({ t, metres }) => (
      say('I7 meets our troops', g, `${t.name} ${Math.round(metres)}`)));
    if (!isOurs && g === column && nearest.length && !told.has('COLUMN_MEETS_FRIENDS')) say('I7 meets our troops, and not told', g);
    if (!isOurs) return;
    all.filter((other) => ['vehicle', 'static'].includes(other.category) && other.route.length < 2).forEach((other) => {
      const metres = Math.min(...other.units.map((u) => distanceToWay(u, points)));
      if (metres < 15) say('I8 drives over', g, `${other.name} ${Math.round(metres)}`);
    });
  });
}

/** A whole site, with its guns and its guard, that somebody can silence; whoever hunts radars goes first. */
function checkAirDefence(context) {
  const { drawn, all, byId, noted, order, tables, terrain, say, rangeOf, enemy, isAsked, told, refused } = context;
  const site = byId(noted.success.groupId);
  const weights = tables.threatWeights;
  if (!rangeOf(site) && !site.units.some((u) => weights.units[u.type]?.radarM)) say('D1 neither missiles nor radar', site);
  const around = (metres, test) => all.filter((g) => g.side === enemy && g.category === 'vehicle' && distance(g, noted.objective) <= metres)
    .some((g) => g.units.some(test));
  const familyOf = (u) => tables.vehicles.types[u.type]?.family;
  if (!isAsked && !around(2500, (u) => ['gun', 'guns', 'aaa'].includes(familyOf(u)) || isGun(u, weights)) && !refused.has('guns')
    && !refused.has('airDefence')) say('D2 no guns, and not told', site);
  const others = all.filter((g) => g.side === enemy && g !== site && g.meta?.role === 'airDefence'
    && rangeOf(g) > distance(g, noted.objective) && rangeOf(g) > 5500);
  if (order.difficulty === 'hard' && !isAsked && !others.length && !refused.has('short')) say('D3 nobody covers it, and not told', site);
  // what the players ticked and did not get, while two points, the price of the cheapest, went to the fill
  const isFill = (g) => /^(close|light|earlyWarning|second)|\d$/.test(g.meta?.slot ?? '');
  const pointsOf = (g) => g.units.reduce((sum, u) => sum + (weights.units[u.type]?.points || 0), 0);
  const fill = drawn.filter((g) => g.side === enemy && isFill(g)).reduce((sum, g) => sum + pointsOf(g), 0);
  const isRefused = ['fighters', 'patrol'].some((role) => refused.has(role)) && told.has('SITE_FIRST');
  if (isRefused && fill >= 2) say('D7 the fill came before what was asked', null, fill);
  // in a team, those who hunt are sent for that, and stay away from the objective
  const flights = noted.package ? all.filter((g) => noted.package.flights.some((f) => f.name === g.name)) : flightsOf(drawn);
  const year = Number(order.date.slice(0, 4));
  // a type drawn before its time takes its oldest weapons
  const isHunter = (g) => {
    const known = tables.loadouts.types[g.units[0].type] || [];
    const now = known.filter((l) => l.from <= year);
    return (now.length ? now : known).some((l) => l.roles.includes('sead'));
  };
  // a flight that somebody placed does what its task says, and a team what its parts say
  const hunters = flights.filter((g) => isHunter(g) && ((!noted.package && g.meta?.source === 'generated') || g.task === 'SEAD'));
  flights.forEach((g) => { if (g.task === 'SEAD' && !isHunter(g)) say('D4 no weapon against a radar', g); });
  // rockets and machine guns only: an old Huey or a Hip goes over the site to hit it
  const canDoIt = hunters.length || flights.some((g) => g.category === 'helicopter' && !/^(UH-1H|Mi-8MT|CH-47|OH58D|SA342(L|Min|Mis))/
    .test(g.units[0].type));
  if (flights.length && !canDoIt && !told.has('NOBODY_HUNTS_RADARS')) say('D4 nobody can, and not told');
  if (canDoIt && told.has('NOBODY_HUNTS_RADARS')) say('D4 told for nothing');
  // the hours of a team are in `judge_joint.js`
  if (hunters.length && !noted.package) {
    const last = Math.max(...hunters.map((g) => hourOver(g, context)));
    flights.filter((g) => !hunters.includes(g)).forEach((g) => {
      if (hourOver(g, context) < last + 5 * 60 - 5) {
        say('D5 before the hunters are done', g, Math.round((hourOver(g, context) - last) / 60));
      }
    });
  }
  flightsOf(drawn).filter((g) => g.category === 'helicopter' && !told.has('ROUTE_KEPT')).forEach((g) => {
    const over = g.route.findIndex((p) => p.name === 'OBJ');
    const isHigh = g.route.slice(over - 1, over + 2).some((p) => p.altM > 50 || (p.altRef !== 'AGL' && terrain.ground(p) !== 'water'));
    if (isHigh) say('D6 seen from afar', g);
  });
}

/** Short reach, and it fires: guns, on wheels or towed. */
const isGun = (u, weights) => { const facts = weights.units[u.type]; return Boolean(facts) && facts.points > 0 && facts.rangeM <= 6500; };
