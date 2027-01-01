/**
 * Every difference between two missions in the words of the page: a label, one of those of « Undo », and what it is about, with the value
 * that it has now. What has no words of its own is said all the same, under « Other settings », by the name that DCS gives it: nothing
 * goes by in silence. No DOM.
 *
 * @typedef {{ label: string, detail: string }} Line
 */
import { distance } from '../../core/geo.js';
import { weaponInfo } from '../../core/loadouts.js';
import { get, list } from '../../core/lua.js';
import { loadTables, typeInfo } from '../../core/tables.js';
import { airbaseSides, briefing, clock, countriesOfSides, groupById, groupOfUnit, tasksAt, weather, zones } from '../../core/views.js';
import { sentencesOf } from '../../core/triggers/ours.js';
import { hasProjection, mgrsOf } from '../../export/projection.js';
import { baseTitle, fromPlace } from '../names.js';
import { cloudsText } from '../panels/weather/clouds.js';
import { sentenceOf } from '../panels/equipment/words.js';
import { textOf } from '../panels/triggers/words.js';
import { groupTitle, objectiveOf, targetTitle } from '../titles.js';
import { hasText, t } from '../i18n.js';
import { basesText, countText, lifeByBase, lifeCount, lifeIn, lifeTold } from '../life.js';
import { distanceText, heightText, speedText } from '../units.js';
import { anyTypeName, bothWays, composition, hourText, listText, sideName, spoken, taskName } from '../words.js';
import { hasScript } from './scripts.js';
import { sourceOf } from './summary.js';

const op = (name) => t(`op.${name}`);
const says = (name, params) => t(`assistant.says.${name}`, params);
/** Less than that is no move. */
const STILL_M = 1;
const MOST_BASES = 3, MOST_WORDS = 90;

/**
 * @param {import('./differences.js').Thing[]} things @param {object} before @param {object} after
 * @param {{ isCounted?: (group: object) => boolean, hasDraw?: boolean }} [how]  the groups that a draw puts are counted, and not named
 * @returns {{ lines: (Line & { of: string })[], gone: string[] }}  `of`: the kind of thing that a line is about; `gone`: what was in the
 *   file that somebody opened, and is there no more, by its name
 */
export function wordsOf(things, before, after, { isCounted = () => false, hasDraw = false } = {}) {
  const ctx = { before, after, isCounted, hasDraw, tables: loadTables(), has: new Set(things.map(({ key }) => key)), gone: [] };
  const lines = things.flatMap((thing) => (WORDS[thing.kind] ?? other)(thing, ctx).filter(Boolean)
    .map((line) => Object.assign(line, { of: thing.kind })));
  return { lines, gone: ctx.gone };
}

/** The name of a thing in one of these states, or undefined. @param {string} key  as `differences.js` gives it */
export function nameOfThing(key, states) {
  const [, kind, id] = /^(\S+) ?(.*)$/.exec(key), find = (look) => states.map(look).find(Boolean);
  if (kind === 'group') return find((state) => { const group = groupById(state, Number(id)); return group && groupTitle(group); });
  if (kind === 'zone') return find((state) => zones(state).find((zone) => zone.id === Number(id))?.name);
  if (kind === 'target') return find((state) => targetIn(state, Number(id)));
  if (kind === 'airbase') return baseOf(states[0], id);
  return hasText(`assistant.says.the.${kind}`) ? says(`the.${kind}`) : says('the.mission');
}

const targetIn = (state, id) => {
  const target = state.meta.targets.find((one) => one.id === id);
  return target && targetTitle(state, target);
};
const baseOf = ({ theatre }, id) => {
  const name = loadTables().theatres.theatres[theatre]?.airports?.[id];
  return name ? baseTitle(name) : says('the.base', { id });
};
/** « d’Hélistation 10 (HS10) », « from Hama ». @param {string} title  the name of an airfield as the page writes it */
export const fromBase = (title) => (spoken().lang === 'fr' ? fromPlace(title) : spoken().from(title));
const short = (text) => (text.length > MOST_WORDS ? `${text.slice(0, MOST_WORDS)}…` : text);
const quoted = (text) => says('quoted', { text: short(text) });
/** The mission was read from a file: what it loses may be the work of somebody else. */
const isOpened = (state) => Boolean(state.archive);

// ---- the groups

const PUT = { vehicle: 'addGroup', ship: 'addGroup', static: 'addStatic', plane: 'addFlight', helicopter: 'addFlight' };

function groupWords(thing, ctx) {
  const { before, after, isCounted } = ctx, { id } = thing, [was, is] = [before, after].map((state) => groupById(state, id));
  if (!was) return isCounted(is) ? [] : [{ label: op(is.meta?.template ? 'placeTemplate' : PUT[is.category]),
    detail: titled(groupTitle(is), composition(is)) }];
  if (!is) return goneGroup(was, ctx);
  const leaves = new Set(thing.leaves);
  const take = (test) => {
    const some = [...leaves].filter(({ path }) => test(path));
    some.forEach((leaf) => leaves.delete(leaf));
    return some;
  };
  const lines = GROUP.flatMap((rule) => rule({ was, is, take, title: groupTitle(was), table: thing.is.table, ...ctx }));
  return [...lines, ...left([...leaves], groupTitle(was))];
}

/** « ZSU-23-4 Shilka, 2 × ZSU-23-4 Shilka » says it twice: a group that DCS names by its type is named once. */
export const titled = (title, made) => (made.endsWith(title) ? made : `${title}, ${made}`);

function goneGroup(was, ctx) {
  const scripts = hasScript(ctx.before, was.id) ? `, ${says('withScript')}` : '';
  if (sourceOf(was) !== 'file') return ctx.isCounted(was) ? [] : [{ label: op('delete'), detail: `${groupTitle(was)}${scripts}` }];
  ctx.gone.push(`${was.name} (${composition(was)}${scripts})`);
  return [{ label: op('delete'), detail: `${groupTitle(was)}${scripts}` }];
}

/** What no rule took: by the names of DCS, so that somebody who knows them can look. */
const left = (leaves, title) => (leaves.length ? [{ label: says('other'),
  detail: `${title} (${[...new Set(leaves.map(({ path }) => nameIn(path)))].slice(0, 4).join(', ')})` }] : []);
const nameIn = (path) => String(path.findLast((key) => typeof key === 'string') ?? '');

const isUnit = (...names) => ([list, , name]) => list === 'units' && names.includes(name);
const isOwn = (...names) => ([name]) => names.includes(name);
const isPoint = (...names) => ([route, points, , name]) => route === 'route' && points === 'points' && names.includes(name);
const ofFirst = ([route, points, n]) => route === 'route' && points === 'points' && n === 1;
const some = (...tests) => (path) => tests.some((test) => test(path));
const line = (name, title, ...texts) => ({ label: op(name), detail: [title, ...texts].filter(Boolean).join(', ') });
/** One line for each value that units have now, whoever has it. */
const eachValue = (leaves, name, title, write) => leaves.map(({ to }) => line(name, title, to === undefined ? '' : write(to)));
const unitOf = (group, id) => group.units.find((unit) => unit.id === id);

const sideRule = ({ is, take, title }) => (take(isOwn('side', 'countryId', 'category')).length
  ? [line('side', title, sideName(is.side), is.country)] : []);

/** The units that came and went, then those that became something else: what goes with a type goes with it. */
function unitsRule({ was, is, take, title, ...ctx }) {
  const fresh = is.units.filter(({ id }) => !unitOf(was, id)), lost = was.units.filter(({ id }) => !unitOf(is, id));
  take(([list, id]) => list === 'units' && [...fresh, ...lost].some((unit) => unit.id === id));
  if (lost.length) take(isPoint('ETA'));
  const made = (units) => composition({ units, category: is.category });
  if (lost.length && sourceOf(was) === 'file') ctx.gone.push(t('assistant.fromFile.units', { name: was.name, n: lost.length,
    units: made(lost) }));
  const typed = take(isUnit('type')), ids = typed.map(({ path }) => path[1]);
  take((path) => ids.includes(path[1]) && isUnit('Radio', 'AddPropAircraft', 'AddPropVehicle', 'datalinks', 'hardpoint_racks', 'ropeLength',
    'shape_name', 'category', 'canCargo', 'rate')(path));
  return [fresh.length && line('addUnit', title, made(fresh)), lost.length && line('removeUnit', title, made(lost)),
    ...typed.map(({ from, to }) => typeLine(title, ...[from, to].map((type) => (type ? anyTypeName(type) : ''))))];
}
/** « T-72B → T-55 »: a group that DCS names by its type is named once. */
const typeLine = (title, was, now) => line('type', title === was ? '' : title, says('becomes', { was, now }));

function nameRule({ was, is, take, title }) {
  const own = take(isOwn('name')), units = take(isUnit('name'));
  return [own.length && { label: op('rename'), detail: says('renamed', { was: was.name, now: is.name }) },
    ...(own.length ? [] : units.map(({ from, to }) => line('rename', title, says('renamed', { was: from, now: to }))))];
}

const FLIES = ['plane', 'helicopter'];
/** Where a flight leaves from, and when: its stands and its first point go with it. */
function startRule({ was, is, take, title, after }) {
  if (!FLIES.includes(is.category)) return [];
  const isStart = (path) => ofFirst(path) && isPoint('airdromeId', 'helipadId', 'linkUnit', 'action', 'type')(path);
  const starts = take(some(isStart, isOwn('uncontrolled'), isUnit('parking', 'parking_id', 'coldAtStart', 'parking_landing',
    'parking_landing_id'))), hours = take(isOwn('start_time'));
  if (starts.length) take((path) => (ofFirst(path) && isPoint('alt', 'alt_type', 'speed', 'speed_locked', 'ETA', 'ETA_locked',
    'formation_template')(path)) || isUnit('alt', 'alt_type', 'speed')(path));
  const [point = {}] = is.route, place = point.airbaseId ? fromBase(baseOf(after, point.airbaseId)) : null;
  const isOther = starts.length > 0 && (point.airbaseId !== was.route[0]?.airbaseId || point.type !== was.route[0]?.type);
  return [starts.length > 0 && line('start', title, place ?? (isOther ? says(point.padUnitId ? 'fromPad' : 'inTheAir') : '')),
    ...hours.map(({ to }) => line('start', title, hourText(clock(after).startS + (to ?? 0))))];
}

/** Moved, turned or laid out otherwise; the points that made the same way go along. */
function placeRule({ was, is, take, title }) {
  const isPlace = some(isOwn('x', 'y', 'heading'), isUnit('x', 'y', 'heading', 'psi', 'offsets'), (path) => ofFirst(path)
    && isPoint('x', 'y')(path)), moved = take(isPlace);
  const by = { x: is.x - was.x, y: is.y - was.y }, metres = distance(was, is);
  if (!moved.length) return [];
  const isAlong = is.route.length > 1 && is.route.length === was.route.length && is.route.every(({ x, y }, i) => (
    Math.abs(x - was.route[i].x - by.x) < STILL_M && Math.abs(y - was.route[i].y - by.y) < STILL_M));
  if (isAlong) take(isPoint('x', 'y', 'ETA'));
  const stays = (unit) => { const old = unitOf(was, unit.id); return old && distance(old, unit) < STILL_M; };
  // the first of a group says where the group is: when he goes away, nobody has moved
  const isStill = is.units.every(stays), isTurned = moved.some(({ path }) => path.at(-1) === 'heading');
  if (isStill) return isTurned || was.units.length === is.units.length ? [line('turn', title)] : [];
  return [metres >= STILL_M ? line('move', title, distanceText(metres)) : line('arrange', title)];
}

function skillRule({ was, is, take, title }) {
  const skills = take(isUnit('skill')), seats = was.players !== is.players;
  const isSeat = (skill) => ['Client', 'Player'].includes(skill);
  return [seats && { label: says('seats'), detail: says('seatsNow', { name: title, was: was.players, now: is.players }) },
    ...eachValue(skills.filter(({ to }) => !isSeat(to)), 'skill', title, (to) => (hasText(`skill.${to}`) ? t(`skill.${to}`) : String(to)))];
}

/** What a box says: « late activation », « 5 % of chances to be there ». */
function ordersRule({ take, title }) {
  const drives = [...new Set(take(isUnit('playerCanDrive')).map(({ to }) => says(`drives.${to ? 'on' : 'off'}`)))];
  const all = take(isOwn('lateActivation', 'probability', 'hidden', 'hiddenOnPlanner', 'hiddenOnMFD', 'uncontrollable', 'visible', 'dead'));
  const texts = all.map(({ path: [name], to }) => (name === 'probability' ? says('probability', { percent: to ?? 100 })
    : says(`${name}.${to ? 'on' : 'off'}`)));
  return texts.length || drives.length ? [line('orders', title, ...texts, ...drives)] : [];
}

function radioRule({ is, take, title }) {
  const tuned = take(some(isOwn('frequency', 'modulation', 'radioSet', 'communication'), isUnit('frequency', 'modulation')));
  const channels = take(isUnit('Radio')), mhz = is.frequencyMhz && t('assistant.says.mhz', { mhz: is.frequencyMhz });
  return [tuned.length > 0 && line('frequency', title, mhz), channels.length > 0 && line('radio', title)];
}

const roleRule = ({ take, title }) => take(isOwn('task')).map(({ to }) => line('role', title, to && taskName(to)));

/** « 2 x AIM-9M, 4 x Mk-82 », as DCS names them. */
function weaponsOf(table, tables) {
  const pylons = get(list(get(table, 'units'))[0], 'payload', 'pylons'), count = new Map();
  for (const pylon of list(pylons)) {
    const code = get(pylon, 'CLSID'), name = (weaponInfo(tables, code)?.name ?? code ?? '').split(' - ')[0];
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count].filter(([name]) => name).map(([name, n]) => `${n} × ${name}`).join(', ');
}

function loadRule({ is, take, title, table, tables }) {
  const leaves = take(isUnit('payload', 'ammo_type', 'mass')), names = new Set(leaves.map(({ path }) => path[3] ?? path[2]));
  const [unit] = is.units, full = typeInfo(tables, is.category, unit.type)?.fuelKg;
  const fuelText = (kg) => (full && Number.isFinite(kg) ? says('fuel', { percent: Math.round(kg / full * 100) }) : says('fuelAlone'));
  const fuels = leaves.filter(({ path }) => path[3] === 'fuel').map(({ to }) => fuelText(to));
  const texts = [names.has('pylons') && (weaponsOf(table, tables) || t('flight.unarmed').toLowerCase()), ...new Set(fuels),
    ['flare', 'chaff'].some((name) => names.has(name)) && says('decoys'), names.has('gun') && says('gun'), names.has('mass') && op('mass')];
  return leaves.length ? [line('load', title, ...texts)] : [];
}

const looksRule = ({ take, title }) => [...eachValue(take(isUnit('livery_id')), 'livery', title, (to) => to && String(to)),
  ...callsigns(take(isUnit('callsign')), title), ...eachValue(take(isUnit('onboard_num')), 'onboard', title, String)];
const callsigns = (leaves, title) => (leaves.length ? [line('callsign', title,
  leaves.filter(({ path, to }) => path[3] === 'name' || (path.length === 3 && to)).map(({ to }) => to).join(', '))] : []);

const fittingsRule = ({ take, title }) => (take(isUnit('AddPropAircraft', 'AddPropVehicle', 'datalinks', 'hardpoint_racks', 'ropeLength'))
  .length ? [line('fittings', title)] : []);

const placeIn = ({ theatre }) => (point) => (hasProjection(theatre) ? mgrsOf(theatre, point) : '');
/** What a group is told at its points: each thing that it is told and was not, or is told no more. */
function tasksRule({ was, is, take, title, before, after }) {
  if (!take(some(isPoint('task'), isOwn('tasks', 'taskSelected'))).length) return [];
  const [old, now] = [[before, was], [after, is]].map(([state, group]) => group.route.flatMap((_, i) => tasksAt(state, group.id, i)
    .map((entry) => ({ text: sentenceOf(state, group, entry, placeIn(state)), isOption: Boolean(entry.option) }))));
  const without = (list, others) => {
    const rest = others.map(({ text }) => text);
    return list.filter(({ text }) => {
      const at = rest.indexOf(text);
      if (at >= 0) rest.splice(at, 1);
      return at < 0;
    });
  };
  const fresh = without(now, old), lost = without(old, now);
  const lines = [...fresh.map(({ text, isOption }) => line(isOption ? 'conduct' : 'addTask', title, text)),
    ...lost.map(({ text, isOption }) => line(isOption ? 'conduct' : 'removeTask', title, isOption ? says('noLonger', { text }) : text))];
  return lines.length ? lines : [line('task', title)];
}

function routeRule({ was, is, take, title, after }) {
  const isPath = ([name]) => name === 'route', points = is.route.length - 1, old = was.route.length - 1;
  const value = (leaves, write) => listText([...new Set(leaves.filter(({ to }) => Number.isFinite(to)).map(({ to }) => write(to)))]);
  if (points === old) {
    const lands = take(isPoint('airdromeId', 'helipadId', 'linkUnit')), speeds = take(isPoint('speed'));
    const heights = take(isPoint('alt', 'alt_type'));
    const paces = take(isPoint('action', 'type', 'formation_template')), hours = take(isPoint('ETA', 'ETA_locked', 'speed_locked'));
    const named = take(isPoint('name')), path = take(isPoint('x', 'y')), rest = take(isPath), end = is.route.at(-1);
    const others = lands.length + speeds.length + heights.length + paces.length + named.length + path.length;
    return [(path.length > 0 || (rest.length > 0 && !others)) && line('route', title),
      speeds.length > 0 && line('speed', title, value(speeds, (to) => speedText(to * 3.6))),
      heights.length > 0 && line('altitude', title, value(heights, heightText)),
      lands.length > 0 && line('landing', title, end.airbaseId && baseOf(after, end.airbaseId)),
      paces.length > 0 && !lands.length && line('pace', title),
      ...named.map(({ to }) => line('rename', title, says('point', { name: to ? quoted(String(to)) : '' }))),
      hours.length > 0 && !others && line('teamHour', title)];
  }
  take(isPath);
  return [line('route', title, points ? says('points', { n: points }) : says('noRoute'))];
}

const lockRule = ({ take, title }) => take(isOwn('locked')).map(({ to }) => line(to ? 'lock' : 'unlock', title));

const GROUP = [lockRule, sideRule, unitsRule, nameRule, startRule, placeRule, skillRule, ordersRule, radioRule, roleRule, loadRule,
  looksRule, fittingsRule, tasksRule, routeRule];

// ---- what is not a group

/** The target or the sentence that a zone goes with, as `differences.js` calls it. */
function ownersOf(state, zoneId) {
  const sentences = sentencesOf(state, loadTables()).filter(({ made }) => [made.zoneId, made.fromZoneId].includes(zoneId));
  return [...state.meta.targets.filter((target) => target.zoneId === zoneId).map(({ id }) => `target ${id}`),
    ...sentences.map(({ id }) => `sentence ${id}`)];
}

function zoneWords({ id, was, leaves }, { before, after, gone, has }) {
  const [old, now] = [before, after].map((state) => zones(state).find((zone) => zone.id === id)), { name } = now ?? old;
  // the zone of a target, or that of a sentence, comes, moves and goes with it
  if ([before, after].some((state) => ownersOf(state, id).some((key) => has.has(key)))) return [];
  if (!old) return [{ label: op('addZone'), detail: `${name}, ${distanceText(now.radiusM)}` }];
  if (!now) {
    if (was && isOpened(before)) gone.push(says('zone', { name }));
    return [{ label: op('delete'), detail: says('zone', { name }) }];
  }
  const metres = distance(old, now), holds = (key) => leaves.some(({ path }) => path[0] === key);
  const others = leaves.filter(({ path: [key] }) => !['x', 'y', 'radius', 'name', 'hidden', 'color', 'verticies', 'type', 'linkUnit',
    'heading', 'properties'].includes(key));
  return [metres >= STILL_M && { label: op('moveZone'), detail: `${name}, ${distanceText(metres)}` },
    holds('radius') && { label: op('zone'), detail: says('radius', { name, radius: distanceText(now.radiusM) }) },
    holds('name') && { label: op('rename'), detail: says('renamed', { was: old.name, now: now.name }) },
    ['hidden', 'color', 'type', 'linkUnit', 'heading', 'properties'].some(holds) && { label: op('zone'), detail: name },
    holds('verticies') && metres < STILL_M && !holds('radius') && { label: op('zone'), detail: name }, ...left(others, name)];
}

function targetWords({ id, was, is }, { before, after, gone, isCounted }) {
  const title = targetIn(is ? after : before, id);
  if (isCounted({ meta: is ?? was })) return [];
  if (!was) return [{ label: op('addTarget'), detail: title }];
  if (is) return [{ label: op('setTarget'), detail: title }];
  if (isOpened(before)) gone.push(title);
  return [{ label: op('delete'), detail: title }];
}

function objectiveWords(_, { before, after, has }) {
  const now = objectiveOf(after);
  // another draw says what the mission is about
  return has.has('draw') ? [] : [{ label: op('objective'),
    detail: now?.title ?? says('noObjective', { was: objectiveOf(before)?.title ?? '' }) }];
}

function sentenceWords({ was, is }, { before, after, gone }) {
  if (is) return [{ label: op(was ? 'trigger' : 'addTrigger'), detail: textOf(after, is) }];
  if (isOpened(before)) gone.push(textOf(before, was));
  return [{ label: op('removeTrigger'), detail: textOf(before, was) }];
}

const ruleWords = ({ was, is }) => [{ label: op(is ? was ? 'trigger' : 'addTrigger' : 'removeTrigger'), detail: says('ofDcs') }];

/** Twenty airfields that change sides together are one line, with their number. */
function airbaseWords({ id, leaves }, ctx) {
  const all = ctx.bases ??= new Map(), [was, is] = [ctx.before, ctx.after].map((state) => airbaseSides(state)[id]);
  const lines = [], note = (key, line) => {
    if (!all.has(key)) lines.push(line);
    all.set(key, [...(all.get(key) ?? []), baseOf(ctx.after, id)]);
  };
  const names = (key) => () => {
    const bases = all.get(key), n = bases.length - MOST_BASES;
    return n > 0 ? t('assistant.someMore', { names: bases.slice(0, MOST_BASES).join(', '), n }) : bases.join(', ');
  };
  const write = (key, label, lead) => ({ label, get detail() { return lead(names(key)(), all.get(key).length); } });
  if (was !== is) note(is, write(is, op('sides'), (bases, n) => says('bases', { n, side: sideName(is).toLowerCase(), bases })));
  if (leaves.some(({ path }) => path[0] !== 'coalition')) note('stock', write('stock', op('stock'), (bases) => bases));
  return lines;
}

/** The stock of a ship, of a pad or of a depot goes with its group. */
function stockWords({ id }, { before, after, has }) {
  const group = [after, before].map((state) => groupOfUnit(state, Number(id))).find(Boolean), isSaid = group && has.has(`group ${group.id}`)
    && !(groupById(before, group.id) && groupById(after, group.id) && groupById(before, group.id).side === groupById(after, group.id).side);
  return isSaid ? [] : [{ label: op('stock'), detail: group ? groupTitle(group) : String(id) }];
}

function countryWords({ leaves }, { before, after, tables }) {
  const sidesOf = (state) => new Map(Object.entries(countriesOfSides(state)).flatMap(([side, ids]) => ids.map((id) => [id, side])));
  const [was, is] = [before, after].map(sidesOf), nameOf = (id) => Object.entries(tables.countries.countries)
    .find(([, country]) => country.id === id)?.[0] ?? String(id);
  const moved = [...is].filter(([id, side]) => was.get(id) !== side), lost = [...was.keys()].filter((id) => !is.has(id));
  const sides = [...new Set(moved.map(([, side]) => side))];
  if (!moved.length && !lost.length) return left(leaves, says('the.countries'));
  return [...sides.map((side) => ({ label: op('sides'), detail: says('countries', { side: sideName(side).toLowerCase(),
    countries: moved.filter((one) => one[1] === side).map(([id]) => nameOf(id)).join(', ') }) })),
  lost.length > 0 && { label: op('sides'), detail: says('noCountry', { countries: lost.map(nameOf).join(', ') }) }];
}

function dateWords({ leaves }, { after }) {
  const { date, startS } = clock(after), has = (name) => leaves.some(({ path }) => path[0] === name);
  const texts = [has('date') && spoken().date(date), has('start_time') && hourText(startS)];
  return [{ label: has('date') ? op('date') : says('hour'), detail: texts.filter(Boolean).join(', ') }];
}

/** The winds as DCS has them, in the order of `weather()`, each with the words that say how high it blows. */
const WINDS = ['atGround', 'at2000', 'at8000'];
/** The sky, then each number with the value that it has. */
function weatherWords({ leaves }, { after }) {
  const now = weather(after), names = new Set(leaves.map(({ path }) => path[1]));
  const has = (...some_) => some_.some((name) => names.delete(name));
  const texts = [has('clouds', 'type_weather', 'atmosphere_type', 'cyclones', 'name', 'halo') && (cloudsText(now) ?? says('sky')),
    ...(has('wind') ? windsText(now, leaves) : []),
    has('season') && says('temperature', { degrees: now.temperatureC }), has('qnh') && `${t('weather.qnh')} ${now.qnhHpa} hPa`,
    has('groundTurbulence') && `${t('weather.turbulence')} ${now.turbulence}`,
    has('fog', 'fog2', 'enable_fog', 'visibility') && t(hasFog(now) ? 'assistant.weather.fog' : 'assistant.weather.noFog'),
    has('dust_density', 'enable_dust') && t('assistant.weather.dust')];
  if (texts.some(Boolean)) names.delete('modifiedTime');
  return [texts.some(Boolean) && { label: op('weather'), detail: texts.filter(Boolean).join(', ') },
    ...left(leaves.filter(({ path: [, name, level] }) => names.has(name) || (name === 'wind' && !WINDS.includes(level))), op('weather'))];
}
/** Each wind that changes, and no other: where it comes from and how hard it blows. */
function windsText({ winds }, leaves) {
  const changed = new Set(leaves.filter(({ path }) => path[1] === 'wind').map(({ path }) => path[2]));
  return WINDS.flatMap((level, i) => (!changed.has(level) ? [] : says(`wind.${level}`, { wind: speedText(winds[i]?.speedKmh ?? 0),
    from: bothWays(winds[i]?.fromDeg ?? 0).from })));
}
const hasFog = ({ fog }) => Boolean(fog);

const TEXTS = { sortie: 'title', descriptionText: 'situation', descriptionBlueTask: 'blueTask', descriptionRedTask: 'redTask',
  descriptionNeutralsTask: 'neutralTask' };
function briefingWords({ leaves }, { before, after }) {
  const [was, is] = [before, after].map(briefing), names = new Set(leaves.map(({ path }) => TEXTS[path[0]]));
  return [...names].filter((name) => was[name] !== is[name]).map((name) => (name === 'title'
    ? { label: op('title'), detail: is.title ? quoted(is.title) : says('emptied', { text: t('settings.name') }) }
    : { label: op('correct'), detail: is[name] ? says('written', { text: says(`the.${name}`), now: quoted(is[name]) })
      : says('emptied', { text: says(`the.${name}`) }) }));
}

const lineWords = ({ is }) => [{ label: op('rewrite'), detail: is ? quoted(is.text) : '' }];
/** The hour that a team shares is a note of the draw; the rest of these notes only says how it was made. */
function drawWords({ was, is }, { after, hasDraw }) {
  const atS = is?.package?.atS;
  return hasDraw || atS === undefined || atS === was?.package?.atS ? [] : [{ label: op('teamHour'),
    detail: hourText(clock(after).startS + atS) }];
}
const fileWords = ({ id, is }) => [{ label: says(is ? 'addFile' : 'noFile'), detail: String(id) }];
const other = ({ id, leaves }) => [{ label: says('other'), detail: [says('the.mission'),
  [...new Set([String(id), ...leaves.map(({ path }) => nameIn(path))])].filter(Boolean).slice(0, 4).join(', ')].join(', ') }];

/** « Donner de la vie : 43 objets, Incirlik »: put, put again or taken away. */
function lifeWords({ was, is }, { after }) {
  if (!is) return [{ label: op('lifeAway'), detail: t('life.pieces', { n: was }) }];
  const bases = basesText(lifeByBase({ state: after, terrain: null }));
  return [{ label: op('life'), detail: [countText(lifeCount(lifeIn(after))), bases].filter(Boolean).join(', ') }, ...lifeTold(after)
    .map((detail) => ({ label: null, detail }))];
}

const WORDS = { group: groupWords, life: lifeWords, zone: zoneWords, target: targetWords, objective: objectiveWords,
  sentence: sentenceWords,
  rule: ruleWords, airbase: airbaseWords, stock: stockWords, countries: countryWords, date: dateWords, weather: weatherWords,
  briefing: briefingWords, line: lineWords, draw: drawWords, file: fileWords, mission: other };
