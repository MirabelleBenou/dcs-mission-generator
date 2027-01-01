/** What is in the mission: by role for what was put here, by side and by kind for what came with the file. */
import { distance } from '../../core/geo.js';
import { loadTables } from '../../core/tables.js';
import { isLife } from '../../core/life.js';
import { inRanks, teamOf } from '../../core/team.js';
import { standsFor } from '../../core/triggers/arrivals.js';
import { clock, groupById, groups } from '../../core/views.js';
import { fightersIn } from '../../engine/force_size.js';
import { timesAsStrong } from '../../engine/strength.js';
import { toldHour } from '../../export/story.js';
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { baseTitle } from '../names.js';
import { foundGroups, nothingFound, wordsOfGroups } from '../lists.js';
import { button, card, note, notice, section, showField } from '../kit.js';
import { letterOf, lettersIn } from '../letters.js';
import { warningText } from '../refusals.js';
import { isInSight, keepOpen, mode, setMode, showOnMap } from '../rp.js';
import { isLocked, piecesText, setOf, setTitle } from '../sets.js';
import { chooseSeveral, isSeveral, lock, toggle } from '../several.js';
import { groupTitle, nameAfterTitle, objectiveOf, targetTitle, titleOf } from '../titles.js';
import { groupLook, targetLook } from '../map/look.js';
import { flightTool } from '../map/tools/flight.js';
import { templateTool } from '../map/tools/template.js';
import { unitTool } from '../map/tools/unit.js';
import { sideMark } from '../side.js';
import { distanceText } from '../units.js';
import { anyTypeName, composition, hourText, listText, number, spoken } from '../words.js';
import { flightsThere, lastForm } from './asked.js';
import { isPiloted, placesOf } from './cards.js';
import { baseNameOf } from './order_base.js';
import { flightTitle } from './order_card.js';
import { checksOf, checksSection } from './checks.js';
import { farNotice, isPad, stillTooFar } from './far.js';
import { fuelHelp, fuelTold } from './fuel.js';
import { areForcesTouched, asItStands, drawnText, reasonsNow, whyList } from '../why.js';
import { levelRow, levelSummary } from './level.js';
import { lifePart } from './life.js';
import { timelineSection } from './timeline.js';
import { openById } from './triggers/sentence.js';
import { asFlown, toldBy, wayThere, whereMet } from '../way_there.js';

const ROLES = ['objective', 'close', 'airDefence', 'fighters', 'patrol', 'friendly', 'support', 'placed'];
const KINDS = { vehicle: 'vehicle', static: 'static', plane: 'air', helicopter: 'air', ship: 'ship' };
const SIDES = ['red', 'blue', 'neutrals'];
const SHOWN = 30;
/** What an empty map can start with. */
const FIRST = [unitTool, templateTool, flightTool];
const isFlight = ({ category }) => category === 'plane' || category === 'helicopter';
/** Of the file, touched or not: only what was put here says where it comes from. */
export const fromFile = group => !group.meta?.source;

/**
 * @param {import('../app.js').App} app
 * @param {{ search: { text: string }, unfolded: Set<string>, generator: import('./order.js').Generator, onClose: () => void }} options
 *   `search` and `unfolded`, the keys of the sets that show their pieces, are kept from one drawing to the next
 */
export function missionList(app, { search, unfolded, generator, onClose }) {
  const { state } = app.store, all = groups(state).filter(group => !isLife(group));
  const objective = objectiveOf(state), story = toldBy(state, all);
  const theirs = all.filter(fromFile), met = whereMet(state, all, story), way = wayThere(state, all, met);
  const life = lifePart(app, { unfolded, redraw: () => app.show('mission') });
  const checks = checksOf(app), far = stillTooFar(state, () => checks), isEmpty = !all.length && !state.meta.targets.length;
  return el('div', { class: 'mg-list' },
    heading(app, { all, theirs, objective, story, onClose }),
    ...unposedNotices(app, generator),
    state.archive && strangeThings(app.store),
    all.length > 0 && facts(state, all, way),
    isEmpty && firstSteps(app),
    !state.meta.generator && life,
    timelineSection(app),
    far && farNotice(state, far, generator),
    !isEmpty && checksSection(app, checks),
    state.meta.generator && drawSection(app, { story, way, far }, generator),
    // what the draw says of itself comes before: the life is then under the head of the list, which stays high
    ...(isEmpty ? [] : allGroups(app, { search, unfolded, met, generator, life: state.meta.generator && life })));
}

/** An empty map: three things to put on it, each with its tool in hand. */
const firstSteps = app => el('div', { class: 'mg-cards' }, ...FIRST.map(({ id, icon: picture, take }) => card({ icon: picture,
  name: `first.${id}`, title: t(`list.first.${id}`), text: t(`list.first.${id}.text`), onClick: () => {
    app.show('map');
    setMode('edit');
    app.session.tool.set(id);
    take?.(app);
  } })));

/**
 * Every group of the mission: by role for what was put here, by side and kind for what came with the file. While several are being chosen,
 * a touch on a line adds its groups or takes them out.
 * @param {import('../app.js').App} app
 * @param {{ search: { text: string }, unfolded: Set<string>, met?: Object | null, generator?: Object }} options  `search` and `unfolded`
 *   are kept from one drawing to the next; `met`: see whereMet(); `life`: what goes under the head
 */
export function allGroups(app, { search, unfolded, met, generator, life }) {
  const { state } = app.store, all = groups(state).filter(group => !isLife(group));
  const ours = all.filter(group => !fromFile(group)), theirs = all.filter(fromFile);
  const context = { objective: met === undefined ? whereMet(state, all) : met, unfolded, redraw: () => app.show('mission'),
    several: isSeveral(app.session) };
  const row = group => groupRow(app, group, context);
  const unposed = generator ? unposedRows(app, generator) : [];
  return [all.length > 1 && listHead(app, all), life, flights(app, ours, theirs, row, unposed), ...ROLES.map(role => rolePart(app,
    role, ours, context)),
    theirs.length > 0 && filePart(app, theirs, search, row)].filter(Boolean);
}

/** The head of the list: how many groups, and all those of a side at one touch. */
function listHead(app, all) {
  const bySide = SIDES.map(side => [side, all.filter(group => group.side === side)]).filter(([, list]) => list.length);
  const countOf = list => list.filter(group => !standsFor(group)).length, count = countOf(all);
  return el('div', { class: 'mg-list-head', role: 'group', 'aria-label': t('several.bySide') },
    el('b', {}, `${number(count)} ${t('list.groups', { n: count })}`),
    ...bySide.map(([side, list]) => {
      const line = allButton(app, list, `side.${side}`, t('several.ofSide', { side: t(`side.${side}`) }));
      line.replaceChildren(sideMark(side), ` ${number(countOf(list))}`);
      return line;
    }));
}

/** Puts all of these groups in hand, or takes them out when they are all there. */
function allButton(app, list, name, label) {
  const { session } = app, ids = list.map(({ id }) => id), inHand = new Set(session.many.get());
  const isOn = ids.every(id => inHand.has(id));
  return button({ label, icon: 'several', iconOnly: true, quiet: true, name: `all.${name}`, pressed: isOn, onClick: () => {
    if (!isSeveral(session)) chooseSeveral(session, true);
    if (mode() !== 'edit') setMode('edit');
    toggle(session, ids);
    if (!isOn && !isInSight(list)) showOnMap(list);
  } });
}

/** The padlock of a group, of its site, or of a whole kind. */
function lockButton({ session }, list, name, what) {
  const locked = list.every(isLocked);
  return button({ label: t(locked ? 'lock.off.of' : 'lock.on.of', { name: what }), icon: locked ? 'lock' : 'unlock', iconOnly: true,
    quiet: true, name: `lock.${name}`, pressed: locked, onClick: () => lock(session, list.map(({ id }) => id), !locked) });
}

function heading(app, { all, theirs, objective, story, onClose }) {
  const touched = theirs.filter(({ meta }) => meta?.touched).length;
  const file = theirs.length > 0 && [t('list.read', { n: theirs.length }), touched ? t('list.touched', { n: touched })
    : t('list.untouched')];
  const toCarry = app.store.run('list_triggers', {}).sentences.filter(({ recipe }) => CARRYING.includes(recipe)).length;
  const about = file ? file.join(' ') : !all.length ? t('mission.empty')
    : objective ? t(story?.genre === 'support' ? 'list.support' : isLift(app.store.state) ? 'list.drop' : 'list.objective',
      { objective: objective.title })
      : toCarry ? t('list.toCarry', { n: toCarry }) : t('list.noObjective');
  return el('header', { class: 'mg-heading' },
    el('div', {}, el('h2', { tabindex: -1 }, titleOf(app) || t('mission.unnamed')), el('p', {}, about)),
    button({ label: t('mission.close'), quiet: true, onClick: onClose }));
}

/** What was drawn carries men: they are put down where the objective of another mission would be. */
const isLift = ({ meta: { generator } }) => generator?.summary?.genre === 'transport';

/** The sentences that give the crews something to do, without an objective. */
const CARRYING = ['troopsCarried', 'loadDelivered'];

const saidOfFile = new WeakMap();

/** What the user should know of a file that comes from outside: a module it needs, a newer DCS, units that are not known here. */
function strangeThings(store) {
  const { archive } = store.state;
  if (!saidOfFile.has(archive)) saidOfFile.set(archive, store.run('describe_mission', {}).warnings);
  const said = saidOfFile.get(archive);
  return said.length > 0 && el('ul', { class: 'mg-warnings' }, ...said.map(warning => el('li', {}, warningText(warning))));
}

/** What the mission is won with, and the hour that matters, the same as in the briefing. */
function outcome({ store: { state }, work: { intel } }, story) {
  const { genre, stance, atS, end, stops, waves, startUpMin } = story, { startS } = clock(state), { summary } = state.meta.generator;
  const hour = seconds => hourText(startS + seconds), told = seconds => hour(toldHour(story, seconds, { startS, intel }));
  const flown = startUpMin ? (summary.flights ?? []).flatMap(({ overS }) => overS ?? []) : [];
  const over = flown.length ? hour(summary.package?.atS ?? Math.min(...flown)) : '';
  if (genre === 'transport') return carriedOutcome(summary, { story, hour, over });
  const site = summary.kind === 'earlyWarning' ? 'radar' : 'site';
  const variant = { support: stance, interdiction: stops && 'stops', airDefence: site }[genre];
  const said = [t(['success', genre, variant].filter(Boolean).join('.'), end ? { hour: told(end.atS) } : {})];
  if (story.atOnce) said.push(t('hours.support.atOnce'));
  if (genre === 'support' && story.waits) said.push(...waitingSaid(story, { hour, told }));
  else if (genre === 'support' && atS) said.push(t(over ? 'hours.support' : 'hours.support.alone', { hour: told(atS), over }));
  if (genre === 'interdiction') said.push(t(stops ? 'hours.interdiction.stops' : 'hours.interdiction', { hour: told(atS) }));
  if (genre === 'airDefence' && over) said.push(t('hours.airDefence', { over }));
  if (waves.length > 1) said.push(t('hours.later', { minutes: Math.round(waves[1].afterS / 60) }));
  return notice({ title: t('success.title'), text: said.join(' ') });
}

/** Two forces that wait for a flight: that first, then the first shots, which have an hour only as long as the flights are on time. */
function waitingSaid({ atS, waits: { afterS, overS, isInRange, tanks, later } }, { hour, told }) {
  const flights = later && listText(later.names);
  if (later?.isFirst) return [t('hours.support.waits'), t('hours.support.others.first', { flights, hour: told(atS) })];
  const minutes = Math.max(1, Math.round(Math.abs(afterS) / 60)), whose = tanks ? t(`hours.support.tanks.${tanks}`) : '';
  const shots = afterS === null ? '' : isInRange ? `.inRange${tanks ? '.tanks' : ''}` : afterS < 0 ? '.before' : '.shots';
  return [t(`hours.support.waits${shots}`, { minutes, whose }),
    atS !== null && t(`hours.support.onTime${isInRange ? '.inRange' : ''}`, { hour: told(atS), over: hour(overS) }),
    later && t('hours.support.others', { flights, hour: told(later.fromS) })].filter(Boolean);
}

/** The same for men who are taken somewhere: how many groups have to be there, by what hour, and what may come after it. */
function carriedOutcome({ lift }, { story: { byS, lateS }, hour, over }) {
  const { loads = [] } = lift ?? {}, sum = field => loads.reduce((total, load) => total + load[field], 0), all = sum('groups');
  const { team } = lift ?? {}, alone = loads.filter(load => !load.isTeam).reduce((total, load) => total + load.enough, 0);
  const enough = alone + (team?.enough ?? 0), trips = Math.max(1, ...loads.map(load => load.trips));
  const key = all === 1 ? '.single' : enough === all ? '.all' : '';
  const won = t(`success.transport${key}${byS === null ? '.anytime' : ''}`, { enough, all, hour: hour(byS) });
  const said = [won, over && t('hours.transport', { over }),
    trips > 1 && t('hours.transport.trips', { trips }), lateS && t('hours.transport.late', { hour: hour(lateS) })];
  return el('div', {}, notice({ title: t('success.title'), text: said.filter(Boolean).join(' ') }), note(t('genre.transport.untried')));
}

/**
 * How many vehicles fight on each side, as they stand now, and how strong they are, as long as nobody touched them since the draw.
 * @param {boolean} isSaid  that one is much stronger comes with the warnings
 */
function forcesText(state, { friends }, isSaid) {
  const foe = groupById(state, state.meta.objective.group), both = [foe, friends], { contact } = state.meta.generator.summary;
  const [theirs, ours] = both.map(({ units }) => number(fightersIn(units, loadTables())));
  const times = isSaid || areForcesTouched(state) || !contact?.ratio ? 0 : timesAsStrong(contact.ratio);
  const who = times === 1 ? 'even' : contact.ratio > 1 ? 'theirs' : 'ours';
  return [t('list.forces', { theirs, ours }), times && t(`list.forces.${who}`, { ratio: number(times) })].filter(Boolean).join(' ');
}

/** What the draw says of the mission and that is nothing missing: a note, not a warning. */
const NOTED = ['NOBODY_REFUELS'];

/** What the last draw says of itself, but for what was said above: what it is won with, its budget, why there, what found no place. */
function drawSection(app, { story, way, far }, generator) {
  const { store, store: { state } } = app, { order, refused: said = [], summary } = state.meta.generator;
  const all = said.flatMap(item => asItStands(state, item) ?? []);
  const [refused, noted] = [false, true].map(isNote => all.filter(item => item !== far && !isPad(item)
    && NOTED.includes(item.code) === isNote));
  const why = reasonsNow(store, null, summary?.objective?.why ?? []).map(reason => asFlown(reason, way));
  return section({ id: 'mission.draw', title: t('list.draw'), open: refused.length > 0,
    summary: joined(levelSummary(state), t('order.seed.short', { seed: order.seed })), body: [
      levelRow(state, generator),
      summary && note(t('list.budget', { n: summary.threatPoints + (summary.alreadyThere ?? 0), budget: summary.budget })),
      // nothing is won by those who cover nobody
      story && !story.nobody && !all.some(item => item.code === 'NOBODY_TO_COVER') && outcome(app, story),
      story?.genre === 'support' && note(forcesText(state, story, all.some(item => item.code === 'FORCE_CRUSHED'))),
      story?.waits && el('div', { class: 'mg-row' }, button({ label: t('list.fight.set'), icon: 'triggers', quiet: true, name: 'fight.set',
        onClick: () => openById(app, story.waits.sentenceId) })),
      why.length > 0 && whyList(why),
      refused.length > 0 && el('ul', { class: 'mg-warnings' }, ...sayRefused(app, refused).map((text, i) => el('li', {}, text,
        fuelHelp(app, refused[i], generator)))),
      ...noted.map(item => note(drawnText(item))),
      summary?.unspent?.points > 0 && note(t(`unspent.${summary.unspent.code}`, { n: summary.unspent.points })),
      button({ label: t('list.changeOrder'), onClick: generator.open })].filter(Boolean) });
}

// ---- what was asked and has no place

/** What the draw refused; a flight that stands nowhere is said as at the head, with the same base. */
function sayRefused(app, refused) {
  const unposed = [...unposedFlights(app.store.state)];
  return refused.map(item => {
    const at = item.role === 'flight' ? unposed.findIndex(({ card }) => card.type === item.params?.type) : -1;
    return at < 0 ? drawnText(fuelTold(app, item)) : unposedText(app, unposed.splice(at, 1)[0]);
  });
}

const unposedNotices = (app, generator) => unposedFlights(app.store.state).map(one => el('div', { class: 'mg-notice', role: 'alert' },
  el('b', {}, unposedText(app, one)),
  button({ label: t('list.unposed.change'), name: `unposed.change.${one.index}`, onClick: () => changeBase(app, generator, one) })));

const unposedRows = (app, generator) => unposedFlights(app.store.state).map(one => el('button', { type: 'button',
  class: 'mg-item mg-unposed', name: `unposed.${one.index}`, onclick: () => changeBase(app, generator, one) },
el('span', { class: 'mg-item-text' }, el('b', {}, flightTitle(one.flights, one.index)),
  el('small', {}, joined(t('list.unposed'), whatOf(one.card))))));

const whatOf = ({ type, count }) => type && `${count} × ${anyTypeName(type)}`;

/** The flights of players that the last draw was asked for, and that stand nowhere. */
function unposedFlights(state) {
  const { generator } = state.meta, side = generator?.order?.form?.side;
  if (!generator?.order?.form?.flights || flightsThere(state, side).length) return [];
  const { flights } = lastForm(state);
  return placesOf(flights, isPiloted).map((index, n) => ({ flights, index, n, card: flights[index] }))
    .filter(({ card }) => card.placed === undefined);
}

function unposedText(app, { flights, index, card }) {
  const { state } = app.store, refused = state.meta.generator.refused?.find(one => one.role === 'flight' && one.params?.type === card.type);
  const { airports = {} } = loadTables().theatres.theatres[state.theatre] ?? {};
  const base = baseNameOf(app, card) ?? (airports[card.airfieldId] && baseTitle(airports[card.airfieldId]));
  const why = refused?.code === 'NO_STAND' || !refused
    ? t(base ? 'list.unposed.full' : 'list.unposed.fullAll', base ? { atBase: spoken().at(base) } : {}) : drawnText(refused);
  return t('list.unposed.text', { flight: flightTitle(flights, index), what: whatOf(card) ?? '', why });
}

/** Back to the order, on the card of this flight, with its base open. */
function changeBase(app, generator, { index, n }) {
  keepOpen(`order.flight.${n}`, true);
  keepOpen(`order.flight.${n}.base`, true);
  generator.open();
  setTimeout(() => showField(`order.base.${index}`), 50);
}

// ---- the numbers

function facts(state, groupsThere, way) {
  const all = groupsThere.filter(group => !standsFor(group));       // men who get off are those who climbed aboard
  const players = all.filter(group => group.players > 0);
  const ground = all.filter(({ category }) => category === 'vehicle').reduce((sum, { units }) => sum + units.length, 0);
  const last = [number(ground), t('list.groundUnits', { n: ground })];
  if (!way) {
    const seats = players.reduce((sum, group) => sum + group.players, 0);
    return factsRow([[number(all.length), t('list.groups', { n: all.length })], [number(seats), t('list.seats', { n: seats })], last]);
  }
  return factsRow([[distanceText(way.distanceM), t(isLift(state) ? 'list.toDrop' : 'list.toObjective')],
    [way.minutes === null ? '–' : `${way.minutes} min`, t(way.isZone ? 'list.zoneTime' : 'list.flightTime')], last]);
}

const factsRow = list => el('div', { class: 'mg-facts' },
  ...list.map(([value, text]) => el('div', {}, el('b', {}, value), el('span', {}, text))));

// ---- the groups

/** Those of players first, each with its support under it; then what the AI flies for nobody in particular. */
function flights(app, ours, theirs, row, unposed) {
  const { state } = app.store, letters = [...lettersIn(app).keys()], team = teamOf(state, groups(state))?.members ?? [];
  const servedBy = new Map(team.filter(({ served }) => served)
    .map(({ group, role, served }) => [group.id, { ...served, role }]));
  const all = ours.filter(inFlights).map(group => ({ id: group.id, group, served: servedBy.get(group.id) }));
  const sorted = all.map(one => (all.some(({ id }) => id === one.served?.id) ? one : { ...one, served: undefined }))
    .toSorted((a, b) => letters.indexOf(a.id) - letters.indexOf(b.id));
  const mine = inRanks(sorted).map(({ group, served }) => ({ ...group, served }));
  const inFile = theirs.filter(({ players }) => players > 0);
  if (mine.length || unposed.length) {
    return part(app, { name: 'flights', title: t('list.flights'), list: mine }, [...mine.map(row), ...unposed]);
  }
  const seats = inFile.reduce((sum, { players }) => sum + players, 0);
  const why = inFile.length ? t('list.flightsInFile', { seats: number(seats), n: inFile.length }) : t('list.noFlights');
  return part(app, { name: 'flights', title: t('list.flights'), list: [] }, [note(why)]);
}

function rolePart(app, role, ours, context) {
  const { state } = app.store, sets = new Set(ours.filter(group => !inFlights(group)).map(({ id }) => setOf(state, id)));
  const here = [...sets].filter(({ main }) => roleOf(listedWith(state, main)) === role), rows = here.map(set => setRow(app, set, context));
  const targets = state.meta.targets.filter(target => targetRole(state, target) === role).map(target => targetRow(app, target));
  return (targets.length > 0 || rows.length > 0) && part(app, { name: role, title: t(`list.role.${role}`),
    list: here.flatMap(({ members }) => members) }, [...targets, ...rows]);
}

/** Under « flights »: those that pilots fly, and those of the draw that the AI flies. What the user put stays where he put it. */
const inFlights = group => isFlight(group) && (group.players > 0 || isAiOfDraw(group));
const isAiOfDraw = group => isFlight(group) && !group.players && group.meta?.role === 'flight';

const roleOf = ({ meta }) => (ROLES.includes(meta?.role) ? meta.role : 'placed');
/**
 * The group whose part a group is listed in: the helicopter that the draw put beside a ship goes with the ship, and men who get off with
 * those who climbed aboard.
 */
function listedWith(state, group) {
  const { rescueOf, touched } = group.meta ?? {}, source = standsFor(group);
  if (source) return groups(state).find(({ name }) => name === source) ?? group;
  return (rescueOf && touched === false && groups(state).find(({ units }) => units.some(({ id }) => id === rescueOf))) || group;
}
const targetRole = ({ meta }, { id }) => (meta.objective?.target === id ? 'objective' : 'placed');

/** A kind of group: its name, all of them at one touch, and the padlock of them all. */
const part = (app, { name, title, list }, rows) => el('section', { class: 'mg-part' },
  el('div', { class: 'mg-part-head' }, el('h3', {}, title),
    list.length > 1 && lockButton(app, list, name, title),
    list.length > 1 && allButton(app, list, name, t('several.ofKind', { kind: title }))), ...rows);

/** A set takes one line, which unfolds to choose one of its pieces. Touching the line chooses the main one and shows all of them. */
function setRow(app, set, context) {
  const { key, main, members } = set, { unfolded, redraw } = context;
  if (members.length === 1) return groupRow(app, main, context);
  const open = unfolded.has(key), name = setTitle(set), ref = { kind: 'group', id: main.id };
  const toggle = () => {
    if (!unfolded.delete(key)) unfolded.add(key);
    redraw();
  };
  const line = row(app, { ref, picture: drawing(groupLook(main, loadTables())), title: `${name}${members.some(isTouched) ? ' ✎' : ''}`,
    detail: joined(nameAfterTitle(main), piecesText(members)), distanceM: awayFrom(context.objective, main),
    show: () => showOnMap(members), context });
  if (context.several) return line;
  const fold = button({ label: t(open ? 'list.fold' : 'list.unfold', { name }), icon: open ? 'up' : 'down', iconOnly: true, quiet: true,
    name: `set.${key}`, onClick: toggle });
  fold.setAttribute('aria-expanded', String(open));
  return el('div', { class: 'mg-set' }, el('div', { class: 'mg-set-line' }, line, lockButton(app, members, key, name), fold),
    open && el('div', { class: 'mg-set-pieces' }, ...members.map(group => pieceRow(app, group))));
}

const joined = (...parts) => parts.filter(Boolean).join(' · ');

/** Touched here, a group of a set is in hand by itself. */
const pieceRow = (app, group) => row(app, { ref: { kind: 'group', id: group.id, alone: true },
  picture: drawing(groupLook(group, loadTables())),
  letter: letterOf(app, group), title: group.name, detail: composition(group), distanceM: null });

const isTouched = ({ meta }) => Boolean(meta?.touched);
const awayFrom = (objective, group) => (objective && !(objective.ref.kind === 'group' && objective.ref.id === group.id)
  ? distance(group, objective) : null);

function groupRow(app, group, context) {
  const title = groupTitle(group), { served } = group;
  const line = row(app, { ref: { kind: 'group', id: group.id }, picture: drawing(groupLook(group, loadTables())),
    letter: letterOf(app, group), title: `${title}${isTouched(group) ? ' ✎' : ''}`,
    detail: joined(served && t(`serves.${served.role}`, served), isAiOfDraw(group) && t('order.crew.ai'), nameAfterTitle(group),
      composition(group)),
    distanceM: fromFile(group) ? null : awayFrom(context.objective, group), context });
  return context.several ? line : el('div', { class: served ? 'mg-set-line mg-serves' : 'mg-set-line' }, line,
    lockButton(app, [group], `group ${group.id}`, title));
}

function targetRow(app, target) {
  return row(app, { ref: { kind: 'target', id: target.id }, picture: drawing(targetLook(target)),
    title: targetTitle(app.store.state, target),
    detail: t('list.onMap'), distanceM: null });
}

function row(app, { ref, picture, letter, title, detail, distanceM, show = () => app.session.show(ref), context = {} }) {
  if (context.several) return pickRow(app, { ref, picture, letter, title, detail });
  const chosen = app.session.selection.get();
  const on = chosen?.kind === ref.kind && chosen.id === ref.id && chosen.alone === Boolean(ref.alone);
  return el('button', { type: 'button', class: 'mg-item', 'aria-current': on ? 'true' : null, onclick: () => {
    app.session.selection.set(ref);
    show();
  } }, el('span', { class: 'mg-item-picture' }, picture),
    el('span', { class: 'mg-item-text' }, el('b', {}, letter, title), el('small', {}, detail)),
  distanceM !== null && el('span', { class: 'mg-item-end' }, distanceText(distanceM)));
}

/** The line of a group while several are being chosen: it has a box, and stays where it is. */
function pickRow({ session }, { ref, picture, letter, title, detail }) {
  const taken = session.many.get().includes(ref.id), box = el('span', { class: 'mg-tickbox' }, taken && icon('check'));
  return el('button', { type: 'button', class: 'mg-item', name: `pick.${ref.id}`, 'aria-pressed': String(taken),
    onclick: () => toggle(session, [ref.id]) }, box, el('span', { class: 'mg-item-picture' }, picture),
  el('span', { class: 'mg-item-text' }, el('b', {}, letter, title), el('small', {}, detail)));
}

/** The drawing of a thing, as on the map. */
function drawing({ html }) {
  const holder = el('span', {});
  holder.innerHTML = html;                                    // made from codes of ours, never from a text of the file
  return holder;
}

// ---- what came with the file: maybe more than a thousand groups, folded, with a search

function filePart(app, theirs, search, row) {
  const lists = el('div', {});
  const draw = () => {
    const found = foundGroups(search.text, theirs);
    const of = (side, kind) => found.filter(group => group.side === side && KINDS[group.category] === kind);
    lists.replaceChildren(...SIDES.flatMap(side => ['vehicle', 'static', 'air', 'ship']
      .map(kind => kindPart(app, of(side, kind), { side, kind, open: Boolean(search.text.trim()) }, row))).filter(Boolean),
    found.length ? '' : note(nothingFound(wordsOfGroups(theirs))));
  };
  const field = el('input', { type: 'search', name: 'search', placeholder: t('list.search'), 'aria-label': t('list.search'),
    autocomplete: 'off',
    oninput: () => {
      search.text = field.value;
      draw();
    } });
  field.value = search.text;
  draw();
  return el('section', { class: 'mg-part' }, el('h3', {}, t('list.inFile')), el('div', { class: 'mg-field mg-search' }, field), lists);
}

function kindPart(app, found, { side, kind, open }, row) {
  if (!found.length) return null;
  const more = found.length - SHOWN;
  const title = el('span', {}, sideMark(side), ` ${t(`list.kind.${kind}`)}`), name = `file.${side}.${kind}`, what = t(`list.kind.${kind}`);
  const all = el('div', { class: 'mg-part-head' }, el('span', {}, t('several.allOfThem', { n: found.length })),
    lockButton(app, found, name, what), allButton(app, found, name, t('several.ofKind', { kind: what })));
  return section({ id: `file.${side}.${kind}${open ? '.found' : ''}`, title, summary: number(found.length), open,
    body: [found.length > 1 && all, ...found.slice(0, SHOWN).map(row), more > 0 && note(t('list.more', { n: more }))].filter(Boolean) });
}
