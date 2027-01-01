/**
 * The briefing, written from the mission in French or in English, one line at a time. Whoever makes the mission can correct a line; the
 * correction is kept in `meta.briefing` and takes the place of ours, until the mission changes what the line said.
 *
 * @typedef {{ label: string, kind: string, range: string, place: string, bearing: string }} Threat  what a sentence says of a threat,
 *   in columns, for the screen: nothing more than the sentence, which is what the files have
 * @typedef {{ key: string, text: string, written: string, corrected: boolean, stale: boolean, added?: boolean, removed?: string[],
 *   gone?: boolean, level?: string, threats?: Threat[] }} Line  `written` is our text; `stale`: it is no longer the one that was
 *   corrected; `added`: we had written nothing; `removed`, `gone`: nobody reads it, for it was taken away (the keys that say so), or the
 *   mission has nothing left to say there; `level`: it was typed when the players were told that much of the enemy, and they are told
 *   less now; `threats`: those that it tells
 * @typedef {{ lang: 'fr' | 'en', intel: string, title: string, sections: { id: string, title: string, lines: Line[], newKey: string,
 *   isForAll: boolean }[] }} Briefing  `newKey`: that of the next line that somebody adds to the section; `isForAll`: both sides read it
 */
import { labelIn } from './systems.js';
import { carrierLines } from './carriers.js';
import { distance, headingTo } from '../core/geo.js';
import { executionLines, flightLines, frequencyLines, teamLines, timingLines } from './briefing_flights.js';
import { carryLines, waitingLines } from './briefing_carried.js';
import { atOf, nearestOf, whereOf } from './briefing_places.js';
import { weatherLines } from './briefing_weather.js';
import { LEVELS, pictureOf } from './picture.js';
import { LANGUAGES, wordsFor } from './words.js';

const NEAR_M = 1000;
const MOST_PLACES = 5;
const MOST_FRIENDS = 3;
const MOST_SEEN = 12;
const SEEN_WITHIN_M = 30000;
/** A longer task is not read before a flight: more flights than this are then counted, not told. */
const MOST_LETTERS = 6000;
const MOST_FLIGHTS = 12;
const OF_A_FLIGHT = /\.(?:execution|flights|timings|frequencies)\.(\d+)(?:\.|$)/;
/** What both sides may read: it says where and when, never what for. */
export const FOR_EVERYBODY = ['context', 'weather'];
/** What does not depend on what the players are told of the enemy: a correction there holds at every level. */
const SAME_AT_EVERY_LEVEL = ['flights', 'timings', 'frequencies'];

/** @type {Record<string, (picture: object, words: object) => [string, string, Threat[]?][]>} the lines of each section, by key */
const SECTIONS = {
  context: contextLines,
  situation: situationLines,
  enemy: enemyLines,
  objective: objectiveLines,
  team: teamLines,
  execution: executionLines,
  flights: flightLines,
  weather: weatherLines,
  timings: timingLines,
  frequencies: frequencyLines,
};

/**
 * @param {import('../core/state.js').State} state
 * @param {{ lang?: 'fr' | 'en', everyLine?: boolean } & import('./picture.js').PictureOptions} [options]  `everyLine`: with those that are
 *   not told, for whoever corrects them
 * @returns {Briefing & { warnings: import('./picture.js').Warning[] }}
 */
export function writeBriefing(state, { lang = 'fr', everyLine = false, ...options } = {}) {
  const { picture, warnings, namesIn: hiddenNamesIn } = pictureOf(state, options),
    briefing = readableBriefingOf(picture, lang, state.meta.briefing, everyLine),
    texts = typedTexts(briefing);
  const marked = ({ lines, ...section }) => ({ ...section, lines: lines.map((line) => withLevel(state, picture, line)) });
  return {
    ...briefing,
    sections: briefing.sections.map(marked),
    warnings: [...warnings, ...hiddenNamesIn(texts), ...levelWarnings(state, picture, texts)],
  };
}

/** From the least that the players may be told to the most. */
const FROM_LEAST = ['none', 'known', 'exact'];

/** A line that was typed when the players were told more of the enemy may say what they are not told any more. */
function withLevel({ meta: { briefingLevels = {} } }, { intel }, line) {
  const level = Object.hasOwn(briefingLevels, line.key) ? briefingLevels[line.key] : null;
  return line.corrected && FROM_LEAST.indexOf(level) > FROM_LEAST.indexOf(intel) ? { ...line, level } : line;
}

/** @param {{ key: string, corrected?: boolean }[]} texts  as `typedTexts` gives them */
export function levelWarnings(state, picture, texts) {
  const count = texts.filter((text) => withLevel(state, picture, text).level).length;
  return count ? [{ code: 'LINES_OF_HIGHER_LEVEL', params: { count }, refs: [] }] : [];
}

/** The same, from a picture, however long it is. */
export function briefingOf(picture, lang, corrections = {}, everyLine = false) {
  const words = wordsFor(picture, lang);
  const sections = Object.entries(SECTIONS).map(([id, linesOf]) => {
    const own = SAME_AT_EVERY_LEVEL.includes(id) ? [picture.side] : [picture.side, picture.intel],
      prefix = [lang, ...(FOR_EVERYBODY.includes(id) ? [] : own)].join('.');
    const lines = linesOf(picture, words).map(([key, text, threats]) => ({
      ...lineOf(`${prefix}.${key}`, words.typeset(text), corrections),
      ...(threats && { threats }),
    }));
    const isForAll = FOR_EVERYBODY.includes(id);
    return { id, title: words.text('sections', id), isForAll, ...withTyped(lines, `${prefix}.${id}.`, corrections) };
  });
  const told = sections.map((section) => ({ ...section, lines: section.lines.filter((line) => everyLine || isTold(line)) }));
  // a flight alone has no table of who does what: its title would stand over nothing
  const kept = told.filter(({ lines }) => lines.length);
  return { lang, intel: picture.intel, title: picture.title || words.text('untitled'), sections: kept };
}

/** The briefing as somebody reads it: when it says too much for one side, a dozen flights are told and the others are counted. */
export function readableBriefingOf(picture, lang, corrections = {}, everyLine = false) {
  const whole = briefingOf(picture, lang, corrections, everyLine);
  if (lengthOf(whole) <= MOST_LETTERS) return whole;
  return briefingOf(withFewFlights(picture, corrections), lang, corrections, everyLine);
}

/**
 * The picture with twelve flights of the players, and `flightsLeft`, how many others there are. Those that somebody corrected a line of
 * come first, all of them even beyond twelve; then those that the draw set an hour for, then in the order of the mission.
 */
export function withFewFlights(picture, corrections = {}) {
  const { flights, winds, team, story } = picture,
    waves = story?.waves ?? [];
  if (flights.length <= MOST_FLIGHTS) return picture;
  const written = Object.keys(corrections).filter((key) => typed(corrections, key)?.text),
    corrected = new Set(written.map((key) => Number(OF_A_FLIGHT.exec(key)?.[1]))),
    timed = new Set([...(team?.members ?? []).map(({ id }) => id), ...waves.flatMap(({ ids }) => ids)]);
  const rank = ({ id }) => (corrected.has(id) ? 0 : timed.has(id) ? 1 : 2),
    most = Math.max(MOST_FLIGHTS, flights.filter(({ id }) => corrected.has(id)).length),
    first = flights.toSorted((a, b) => rank(a) - rank(b)).slice(0, most),
    kept = new Set(first.map(({ id }) => id)),
    ofKept = (list) => list.filter(({ id }) => kept.has(id));
  return {
    ...picture,
    ...{ flights: ofKept(flights), flightsLeft: flights.length - most },
    winds: winds.map((wind) => ({ ...wind, flights: ofKept(wind.flights) })).filter((wind) => wind.flights.length),
    story: story && { ...story, waves: waves.filter(({ ids }) => ids.some((id) => kept.has(id))) },
  };
}

/** Not one that was taken away, nor one of which the mission has no more to say. */
const isTold = ({ removed, gone }) => !removed && !gone;

/** What the task of a side has to hold. */
const lengthOf = ({ sections }) =>
  sections
    .filter(({ id }) => !FOR_EVERYBODY.includes(id))
    .map(({ title, lines }) => [title, ...lines.filter(isTold).map(({ text }) => text)].join('\n'))
    .join('\n\n').length;

/** The text of a line that somebody typed, or undefined. What comes from a file may be anything. */
const typed = (corrections, key) => {
  const kept = Object.hasOwn(corrections, key) ? corrections[key] : null;
  return typeof kept?.text === 'string' ? kept : undefined;
};

/** Where it is said that a line was taken away: a correction without a text, in any language, takes it away in all of them. */
const removalsOf = (corrections, key) =>
  LANGUAGES.map((lang) => `${lang}${key.slice(key.indexOf('.'))}`).filter((one) => typed(corrections, one)?.text === '');

function lineOf(key, written, corrections) {
  const removed = removalsOf(corrections, key),
    kept = typed(corrections, key);
  if (removed.length) return { key, text: kept?.text || written, written, corrected: true, stale: false, removed };
  if (!kept) return { key, text: written, written, corrected: false, stale: false };
  return { key, text: kept.text, written, corrected: true, stale: kept.from !== written };
}

const ADDED = 'added.';

/**
 * With the lines that somebody added, after ours, and those that he corrected and that the mission has no more to say of: `gone`. These are
 * told to nobody but him; they would speak of a flight that left, or of the last draw.
 */
function withTyped(lines, prefix, corrections) {
  const ours = new Set(lines.map(({ key }) => key)),
    others = Object.keys(corrections).filter((key) => key.startsWith(prefix) && !ours.has(key) && typed(corrections, key)?.text);
  const numberOf = (key) => (key.startsWith(prefix + ADDED) ? Number(key.slice(prefix.length + ADDED.length)) : NaN),
    added = others.filter((key) => Number.isInteger(numberOf(key))).sort((a, b) => numberOf(a) - numberOf(b));
  const lineFrom = (key, more) => ({ key, text: corrections[key].text, written: '', corrected: true, stale: false, ...more });
  return {
    lines: [
      ...lines,
      ...added.map((key) => lineFrom(key, { added: true })),
      ...others.filter((key) => !added.includes(key)).map((key) => lineFrom(key, { gone: true })),
    ],
    newKey: `${prefix}${ADDED}${1 + Math.max(0, ...added.map(numberOf))}`,
  };
}

/** What somebody typed: the title and the corrections. Our own sentences only say what the picture holds. */
export function typedTexts({ title, sections }) {
  const isRead = (line) => line.corrected && isTold(line);
  return [{ key: 'title', text: title }, ...sections.flatMap(({ lines }) => lines.filter(isRead))];
}

/**
 * How many lines somebody corrected or added, by language: none of them is translated; and how many of this language are for another level
 * of intelligence.
 * @param {import('../core/state.js').State} state
 * @param {{ lang: 'fr' | 'en', intel: string, side?: string }} told
 * @returns {{ fr: number, en: number, elsewhere: number }}
 */
export function typedCounts({ meta: { briefing } }, { lang, intel, side }) {
  const keys = Object.keys(briefing).filter((key) => typed(briefing, key)?.text),
    count = (prefix) => keys.filter((key) => key.startsWith(prefix)).length,
    others = LEVELS.filter((level) => level !== intel);
  return { fr: count('fr.'), en: count('en.'), elsewhere: others.reduce((sum, level) => sum + count(`${lang}.${side}.${level}.`), 0) };
}

/**
 * What somebody wrote in the briefing of one language, for that of another: his lines, as they are, where that one has none of his.
 * @param {import('../core/state.js').State} state
 * @param {{ lang: 'fr' | 'en' } & import('./picture.js').PictureOptions} told
 * @param {'fr' | 'en'} next
 * @returns {{ key: string, text: string, from: string, level: string }[]}  as `set_briefing_line` takes them
 */
export function linesToKeep(state, told, next) {
  const linesIn = (lang) => writeBriefing(state, { ...told, lang, everyLine: true }).sections.flatMap(({ lines }) => lines),
    written = new Map(linesIn(next).map((line) => [line.key, line])),
    his = linesIn(told.lang).filter(({ corrected, removed, gone }) => corrected && !removed && !gone);
  return his
    .map(({ key, text }) => ({ key: `${next}${key.slice(key.indexOf('.'))}`, text, level: told.intel ?? 'known' }))
    .filter(({ key }) => !typed(state.meta.briefing, key))
    .map((line) => ({ ...line, from: written.get(line.key)?.written ?? '' }));
}

// ---------------------------------------------------------------- places

/**
 * « à 3 km au nord-est de l’objectif », or nothing without an objective. A place told to the kilometre has no hundreds of metres. Without
 * intelligence nobody knows how far the objective is: it is counted from the centre of its circle, and that is said.
 */
function bearingOf({ intel, objective }, words, place) {
  if (!objective) return '';
  const away = distance(objective.place, place),
    told = intel === 'exact' ? away : Math.round(away / 1000) * 1000,
    isCircle = intel === 'none' && !objective.ours;
  if (told < (intel === 'exact' ? 100 : NEAR_M)) return words.say(isCircle ? 'nearCircle' : 'nearObjective');
  const towards = words.towards(headingTo(objective.place, place));
  return words.say(isCircle ? 'fromCircle' : 'fromObjective', { distance: words.distance(told), towards });
}

/** « 3 chars et 1 véhicule blindé », or « 2 MiG-21bis ». */
export function membersText(words, { counts, models }) {
  if (models?.length) return words.list(models.map(({ model, count }) => `${count} ${model}`));
  return words.list(Object.entries(counts).map(([what, n]) => words.count(what, n)));
}

/** The names that a sentence about the objective may need. */
function namesIn(words, { system, airfield }) {
  return { system, ofAirfield: airfield && words.of(airfield), atAirfield: airfield && words.at(airfield) };
}

export const theObjective = (words, objective) => words.ofThing(objective.thing, 'the', namesIn(words, objective));

// ---------------------------------------------------------------- context and situation

/** The other side reads this too: the region is that of an airfield, for the nearest town would say where to look. */
function contextLines({ theatre, date, startS, objective, airfields, isTraining }, words) {
  const near = objective && nearestOf(airfields, objective.place);
  const when = words.say('context.when', {
    theatre: words.text('theatres', theatre) ?? theatre,
    region: near ? words.say('context.region', { ofPlace: words.of(near.name), place: near.name }) : '',
    date: words.date(date),
    time: words.time(startS),
  });
  return [...(isTraining ? [['context.training', words.say('context.training')]] : []), ['context.when', when]];
}

function situationLines(picture, words) {
  const { objective, friends } = picture;
  const carried = waitingLines(picture, words);
  if (!objective) {
    const free = carried.length ? carried : [['situation.objective', words.say('situation.free')]];
    return [...free, ...carrierLines(picture, words)];
  }
  const troops = troopLines(picture, words);
  return [
    ['situation.objective', heldText(picture, words)],
    ...troops,
    ...(troops.length && !friends.length ? [] : friendLines(picture, words, friends)),
    ...carried,
    ...carrierLines(picture, words),
  ];
}

function heldText(picture, words) {
  const { objective, story, startS } = picture,
    where = whereOf(picture, words, objective.place);
  if (story?.genre === 'support' && story.waits) {
    const { isInRange, tanks } = story.waits, form = !isInRange ? `${story.stance}.waits` : tanks ? 'inRange.tanks' : 'inRange.waits';
    return `${words.say(`situation.support.${form}`, { where, whose: words.text('tanks', tanks) ?? '' })}${shotsText(picture, words)}`;
  }
  if (story?.genre === 'support') {
    const key = story.atS ? story.stance : 'fights',
      time = words.time(startS + (story.atS ?? 0));
    return words.say(`situation.support.${key}`, { where, time }) + (story.atOnce ? words.say('situation.support.atOnce') : '');
  }
  if (story?.genre === 'interdiction') {
    if (story.atS === null) return words.say('situation.column.somewhere', { where });
    return words.say(story.stops ? 'situation.column.stops' : 'situation.column', { where, time: words.time(startS + story.atS) });
  }
  if (story?.genre === 'transport') return words.say('situation.transport', { where });
  if (objective.ours) return words.say('situation.ours', { where, the: theObjective(words, objective) });
  const form = objective.moves && words.text('things', objective.thing, 'moving') ? 'moving' : 'held';
  return words.ofThing(objective.thing, form, { where, ...namesIn(words, objective) });
}

/** When the first shots come, of two forces that wait for a flight: after it, and at an hour only if it is on time. */
function shotsText({ story: { atS, waits }, startS }, words) {
  const { afterS, isInRange, later } = waits, hour = (seconds) => words.time(startS + seconds);
  const flights = later && words.list(later.names);
  if (later?.isFirst) return words.say('situation.support.shots.others', { flights, time: hour(atS) });
  const isAfter = later ? words.say('situation.support.others', { flights, time: hour(later.fromS) }) : '';
  if (afterS === null || (isInRange && atS === null)) return isAfter;
  const when = isInRange ? '.inRange' : afterS < 0 ? '.before' : '';
  const values = { minutes: Math.max(1, Math.round(Math.abs(afterS) / 60)), time: hour(atS ?? 0) };
  return words.say(`situation.support.shots${when}${atS === null ? '' : '.onTime'}`, values) + isAfter;
}

/** Those that the players help. */
function troopLines(picture, words) {
  const { troops, isUrgent, stance } = picture.story ?? {};
  if (!troops) return [];
  const values = { bearing: bearingOf(picture, words, troops.place), at: atOf(words, troops.place), counts: membersText(words, troops) };
  return [
    ['situation.troops', words.say(`situation.troops.${stance}`, values)],
    ...(isUrgent ? [['situation.holds', words.say('situation.holds')]] : []),
  ];
}

function friendLines(picture, words, friends) {
  if (!friends.length) return [['situation.friends', words.say('situation.alone')]];
  const lines = friends.slice(0, MOST_FRIENDS).map((group, i) => {
    const { place } = group,
      values = { bearing: bearingOf(picture, words, place), at: atOf(words, place), counts: membersText(words, group) };
    return [`situation.friend.${i + 1}`, words.say('situation.friend', values)];
  });
  const n = friends.length - MOST_FRIENDS;
  return n > 0 ? [...lines, ['situation.friends', words.say(`situation.friends.${words.plural(n)}`, { n })]] : lines;
}

// ---------------------------------------------------------------- enemy

function enemyLines(picture, words) {
  const { intel, objective, threats, fighters } = picture;
  if (intel === 'none') return [['enemy.unknown', untoldText(picture, words)]];
  const underWayOf = new Map(); // each group under way has a line of its own, numbered within its system
  const lines = threats.map((threat) => {
    const { system: { id }, course } = threat,
      row = threatRow(picture, words, threat);
    if (course) underWayOf.set(id, (underWayOf.get(id) ?? 0) + 1);
    return [course ? `enemy.${id}.${underWayOf.get(id)}` : `enemy.${id}`, threatText(picture, words, threat), [row]];
  });
  if (objective?.defences.length)
    lines.unshift([
      'enemy.onSite',
      words.say('enemy.onSite', { list: words.list(objective.defences.map((s) => reachText(words, s))) }),
      objective.defences.map((system) => onSiteRow(words, system)),
    ]);
  // short of everything, only what stands or is met far from its start is told: nothing may be said of what is not fixed
  if (!lines.length) lines.push(['enemy.quiet', words.say(intel === 'known' ? 'enemy.quietFixed' : 'enemy.quiet')]);
  const { lateS } = picture.story ?? {};
  if (Number.isFinite(lateS)) lines.push(['enemy.late', words.say('enemy.late', { time: words.time(picture.startS + lateS) })]);
  if (fighters.length) lines.push(['enemy.fighters', words.say('enemy.fighters', { list: words.list(fighters) })]);
  if (intel === 'known') return [...lines, ['enemy.untold', words.say('enemy.untold')]];
  return [...lines, ...seenLines(picture, words)];
}

/** What is said of the enemy when nothing is told. */
export const untoldText = ({ objective }, words) => words.say(objective && !objective.ours ? 'enemy.unknownDefence' : 'enemy.unknown');

function reachText(words, system) {
  const label = labelIn(system, words.lang);
  if (system.kind === 'radar') return words.say('enemy.sees', { label });
  return words.say('enemy.reach', { label, range: words.distance(system.fireM) });
}

const KNOT_KMH = 1.852;

const rangeOf = (words, { kind, fireM, detectM }) => words.distance(kind === 'radar' ? detectM : fireM);

/** The places of a system, the nearest to the objective first, as far as they are read; and how many are left. */
function placesToRead({ objective }, words, places) {
  const near = objective ? places.toSorted((a, b) => distance(a, objective.place) - distance(b, objective.place)) : places,
    names = near.filter((p) => p.mgrs).map((p) => p.mgrs),
    left = names.length - MOST_PLACES;
  return left > 0 ? [...names.slice(0, MOST_PLACES), words.say(`enemy.morePlaces.${words.plural(left)}`, { n: left })] : names;
}

function threatText(picture, words, threat) {
  const { system, course } = threat,
    text = placedText(picture, words, threat);
  return course ? `${text} ${words.say('enemy.underWay', { course: courseText(words, system, course) })}` : text;
}

const courseText = (words, { kind }, { headingDeg, speedKmh }) =>
  words.say(`enemy.course.${kind === 'ship' ? 'sea' : 'land'}`, {
    heading: words.heading(headingDeg),
    speed: Math.round(kind === 'ship' ? speedKmh / KNOT_KMH : speedKmh),
  });

function placedText(picture, words, { system, places }) {
  const { kind } = system,
    label = labelIn(system, words.lang),
    range = rangeOf(words, system);
  if (places.length === 1) {
    const [place] = places;
    return words.say(`enemy.${kind}.one`, { label, range, bearing: bearingOf(picture, words, place), at: atOf(words, place) });
  }
  const list = placesToRead(picture, words, places);
  const values = { label, range, n: places.length, places: list.length ? words.say('enemy.places', { list: words.list(list) }) : '' };
  return words.say(`enemy.${kind}.many`, values);
}

/** The same, in columns. @returns {Threat} */
function threatRow(picture, words, { system, places, course }) {
  const { kind } = system,
    label = labelIn(system, words.lang),
    n = places.length,
    range = rangeOf(words, system);
  return inColumns(words, {
    label,
    kind: [words.say(`threat.${kind}.${n === 1 ? 'one' : 'many'}`, { n }), course ? courseText(words, system, course) : '']
      .filter(Boolean)
      .join(', '),
    range: kind === 'radar' ? words.say('threat.sees', { range }) : range,
    place: words.list(placesToRead(picture, words, places)),
    bearing: n === 1 ? bearingOf(picture, words, places[0]) : '',
  });
}

/** One of those that defend the objective. How far a radar sees is not in the sentence: it is not here either. @returns {Threat} */
const onSiteRow = (words, { label, kind, fireM }) =>
  inColumns(words, {
    label,
    kind: words.say(`threat.${kind}.one`),
    range: kind === 'radar' ? '' : words.distance(fireM),
    place: words.say('threat.onSite'),
    bearing: '',
  });

const inColumns = (words, row) => Object.fromEntries(Object.entries(row).map(([name, text]) => [name, words.typeset(text.trim())]));

/** The other groups of the enemy, the nearest first, as far as they matter. */
function seenLines(picture, words) {
  const { objective, seen } = picture,
    away = (group) => (objective ? distance(group.place, objective.place) : 0);
  const near = seen
    .filter((group) => away(group) < SEEN_WITHIN_M)
    .toSorted((a, b) => away(a) - away(b))
    .slice(0, MOST_SEEN);
  const lines = near.map((group, i) => {
    const { place, moves, later, thing } = group,
      state = (moves ? words.say('enemy.moving') : '') + (later ? words.say('enemy.later') : '');
    const values = { bearing: bearingOf(picture, words, place), at: atOf(words, place), counts: membersText(words, group), state };
    return [`enemy.seen.${i + 1}`, words.say({ ship: 'enemy.seenShip', flight: 'enemy.seenFlight' }[thing] ?? 'enemy.seen', values)];
  });
  const n = seen.length - near.length;
  return n ? [...lines, ['enemy.more', words.say(`enemy.more.${words.plural(n)}`, { n })]] : lines;
}

// ---------------------------------------------------------------- objective

/** What to do, and where. */
function orderText({ objective, intel, story, startS, transports }, words) {
  const { place, radiusM } = objective,
    names = namesIn(words, objective);
  if (story?.genre === 'transport' && transports.length) {
    const men = transports.reduce((sum, one) => sum + one.men, 0);
    return words.say(`objective.transport${story.byS === null ? '.anytime' : ''}`,
      { counts: words.count('infantry', men), at: atOf(words, place), time: words.time(startS + story.byS) });
  }
  if (objective.ours) return words.say('objective.protect', { the: theObjective(words, objective), at: atOf(words, place) });
  const own = { support: 'objective.support', interdiction: story?.stops ? 'objective.destroy' : 'objective.stop' }[story?.genre];
  const order = own ? words.say(own, { the: theObjective(words, objective) }) : words.ofThing(objective.thing, 'order', names);
  if (intel !== 'none') return words.say('objective.order', { order, at: atOf(words, place) });
  if (!place.mgrs) return words.say('objective.order', { order, at: '' });
  return words.say('objective.within', { order, radius: words.distance(radiusM), mgrs: place.mgrs });
}

function objectiveLines(picture, words) {
  const { objective, intel } = picture;
  const carried = carryLines(picture, words);
  if (!objective) return carried.length ? carried : [['objective.order', words.say('objective.free')]];
  const lines = [['objective.order', orderText(picture, words)], ...successLines(picture, words)],
    many = Object.values(objective.counts).reduce((a, b) => a + b, 0) > 1;
  if (intel === 'known' && !objective.ours && objective.place.mgrs)
    lines.push(['objective.precision', words.say('objective.toTheKilometre')]);
  const size = sizeText(words, objective);
  if (size) lines.push(['objective.size', size]);
  if (many) {
    const key = objective.moves ? 'objective.moving' : 'objective.standing';
    lines.push(['objective.counts', words.say(key, { counts: membersText(words, objective) })]);
  }
  return [...lines, ...carried];
}

/** What the mission is won with, and the smoke that shows who is who. */
function successLines({ objective: { thing }, story, startS }, words) {
  // who carries men reads it with what he carries
  if (!story || story.nobody || story.genre === 'transport') return [];
  const { genre, stance, end, signal, stops } = story,
    lines = [];
  if (genre === 'interdiction' && end) {
    const values = { mgrs: end.place.mgrs, time: words.time(startS + end.atS) };
    lines.push(['objective.success', words.say(end.place.mgrs ? 'success.before' : 'success.beforeHour', values)]);
  } else {
    const struck = thing === 'runway' ? 'airfield' : 'destroyed',
      key = { strike: struck, support: stance, interdiction: stops ? 'destroyed' : 'column' }[genre];
    lines.push(['objective.success', words.say(`success.${key ?? (thing === 'earlyWarning' ? 'radar' : 'silent')}`)]);
  }
  if (signal) lines.push(['objective.signal', words.say(`objective.signal.${signal.colour}`, { menuText: signal.menuText })]);
  return lines;
}

function sizeText(words, { thing, size }) {
  if (!size?.lengthM) return null;
  const { headingDeg, lengthM, widthM } = size,
    length = words.metres(lengthM < 1000 ? lengthM : Math.round(lengthM / 10) * 10);
  if (thing === 'building') return widthM ? words.say('objective.building', { length, width: words.metres(widthM) }) : null;
  if (headingDeg === null || (thing !== 'bridge' && thing !== 'runway')) return null;
  return words.say(`objective.${thing}`, { length, heading: words.heading(headingDeg) });
}
