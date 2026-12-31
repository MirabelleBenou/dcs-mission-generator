/**
 * A map for the briefing screen of DCS, drawn from the picture of the mission, which only has what the players of a side are told, and from
 * the drawings that this side sees on its F10 map. Nothing here reads the groups of the mission: what is not told cannot be on it.
 */
import { labelIn } from './systems.js';
import { offset } from '../core/geo.js';
import { markAt, withLetter } from '../core/letters.js';
import { mainFlightOf } from '../core/team.js';
import { membersText, withFewFlights } from './briefing.js';
import { drawingsOf, drawnItems } from './f10.js';
import { together } from './legs.js';
import { hasProjection, toLatLon } from './projection.js';
import { pictureOf } from './picture.js';
import { supportItem } from './support.js';
import { placesAtStart, placesOnRoute } from './way_names.js';
import { wellFormed, wordsOf } from './words.js';

export const SIZE_PX = 900;
/** The map is between two bands: the title above, the scale below. */
const TOP = 50,
  BOTTOM = SIZE_PX - 44;
const MARGIN = 0.1;
const LEAST_M = 24000;
/** The cover shows so many times more of the map, and at least this much. */
const WIDER = 3;
const LEAST_WIDE_M = 250000;
const WATER_CELL_PX = 3;
const COLOURS = {
  ...{ paper: '#f0e8d6', ink: '#1a1a1a', water: '#b9d3e2', road: '#b39b78', town: '#5d5647' },
  ...{ enemy: '#b3261e', ours: '#1f5fa8' },
};
const SCALES_KM = [2, 5, 10, 20, 50, 100, 200];
const FONT = "font-family=\"'DejaVu Sans Condensed','Roboto Condensed','Arial Narrow',Arial,sans-serif\"";
/** How wide a letter is, for a letter of one pixel high. */
const LETTER = 0.56;
const MOST_LETTERS = 46; // of a title
const GAP = 3; // between two words of a line
/** Where the words may go around a place, the best first: to the right and to the left of it, above, below. */
const AROUND = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]];
/** How much farther those that matter may go when there is no room there. */
const FARTHER = [0, 20, 40];
const MOST_TOWNS = 14;

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** One line for a picture: it does not open at all with a sign that XML has no place for. */
const escaped = (text) =>
  wellFormed(text)
    .replace(/[\u0000-\u001f\ufffe\uffff]+/g, ' ')
    .replace(/[&<>"]/g, (sign) => ESCAPES[sign]);
const px = (value) => String(Math.round(value * 10) / 10);

/** @returns {string | null}  the picture of `mapOf` alone */
export const mapPicture = (state, options) => mapOf(state, options)?.svg ?? null;

/**
 * @param {import('../core/state.js').State} state
 * @param {{ lang?: 'fr' | 'en' } & import('./picture.js').PictureOptions} options
 * @returns {{ svg: string, outside: string[] } | null}  an SVG of SIZE_PX on each side, and the names of the drawings of this side that are
 *   too far away to be on it; null when there is neither an objective nor a route to show
 */
export function mapOf(state, { lang = 'fr', ...options }) {
  const { picture: whole } = pictureOf(state, options),
    picture = withFewFlights(whole, state.meta.briefing),
    // counted on what the players are told: a letter that lacks would say that there is a flight that they know nothing of
    letters = new Map(whole.flights.map(({ id }, place) => [id, markAt(place)])),
    words = wordsOf(lang),
    frame = frameOf(picture);
  if (!frame) return null;
  const ours = drawnItems(state).filter(({ to, made }) => made.length && (to === picture.side || to === 'all')),
    isOutside = ({ made }) => !made.some((drawing) => isInSight(drawing, frame)),
    page = { frame, words, letters, labels: createLabels() };
  for (const { place, half } of marksOf(picture)) page.labels.keepFree(frame.at(place), half);
  // the words that matter most take their place first
  const objective = objectiveMarks(picture, page),
    threats = threatMarks(picture, page),
    routes = routeMarks(picture, page),
    drawings = drawingMarks([...circuitsOf(picture), ...ours.flatMap(({ made }) => made)], page),
    places = placeMarks(picture, page);
  const land = [ground(options.terrain, frame), roads(options.terrain, frame)],
    marks = [...land, places, threats, drawings, objective, routes, page.labels.marks(), border(picture, page)];
  return { svg: drawn(marks), outside: ours.filter(isOutside).map(({ name }) => name) };
}

/**
 * The part of the theatre where the mission takes place, for the cover of a briefing: the box is what `mapOf` shows. Nothing of the enemy
 * is there, but the place of the objective, as it is told.
 * @param {import('../core/state.js').State} state
 * @param {{ lang?: 'fr' | 'en' } & import('./picture.js').PictureOptions} options
 * @returns {string | null}  an SVG like that of `mapOf`, null when it has none
 */
export function theatreMap(state, { lang = 'fr', ...options }) {
  const { picture } = pictureOf(state, options),
    near = frameOf(picture);
  if (!near) return null;
  const words = wordsOf(lang),
    frame = frameAround(near.middle, Math.max(near.metres * WIDER, LEAST_WIDE_M)),
    page = { frame, words, labels: createLabels() };
  const ends = picture.flights.flatMap(({ base, landsAt, route }) => [
      { ...route[0], name: base?.name },
      { ...route.at(-1), name: landsAt?.name },
    ]),
    bases = [...new Map(ends.filter(({ name }) => name).map((end) => [end.name, end])).values()];
  const [x, y] = frame.at({ x: near.middle.x + near.metres / 2, y: near.middle.y - near.metres / 2 }).map(px),
    side = px(near.metres * frame.perM),
    box = `<rect x="${x}" y="${y}" width="${side}" height="${side}" fill="none" stroke="${COLOURS.ink}" stroke-width="2"/>`;
  const objective = objectiveMarks(picture, page),
    places = placeMarks({ ...picture, bases, friends: [] }, page),
    title = words.text('theatres', picture.theatre) ?? picture.theatre;
  const land = [ground(options.terrain, frame), roads(options.terrain, frame)];
  return drawn([...land, box, places, objective, page.labels.marks(), border({ ...picture, title }, page)]);
}

const drawn = (marks) => {
  const size = `width="${SIZE_PX}" height="${SIZE_PX}" viewBox="0 0 ${SIZE_PX} ${SIZE_PX}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" ${size}>${marks.flat().join('')}</svg>`;
};

/** The circuits of our radar aircraft and tankers, drawn as Mission Plan has them. */
const circuitsOf = ({ theatre, side, support }) => (hasProjection(theatre) ? support : [])
  .flatMap((one) => drawingsOf(theatre, supportItem(one, side, (place) => toLatLon(theatre, place))));

/** What no word may cover. */
const marksOf = ({ objective, threats, friends, bases }) => [
  ...(objective ? [{ place: objective.place, half: 14 }] : []),
  ...threats.flatMap(({ places }) => places.map((place) => ({ place, half: 9 }))),
  ...friends.map(({ place }) => ({ place, half: 8 })),
  ...bases.map((place) => ({ place, half: 8 })),
];

/** The square of the map that holds the objective, the routes and the threats around them. */
function frameOf({ objective, flights, threats }) {
  const ways = flights.flatMap(({ route }) => route),
    around = objective ? [0, 90, 180, 270].map((deg) => offset(objective.place, deg, Math.max(objective.radiusM, 1000))) : [],
    places = [...ways, ...around, ...(objective ? [objective.place] : []), ...threats.flatMap((threat) => threat.places)];
  if (!ways.length && !objective) return null;
  const range = (axis) => [Math.min(...places.map((p) => p[axis])), Math.max(...places.map((p) => p[axis]))],
    [south, north] = range('x'),
    [west, east] = range('y');
  const tallPx = BOTTOM - TOP,
    metres = Math.max(LEAST_M, (north - south) * (1 + 2 * MARGIN) * (SIZE_PX / tallPx), (east - west) * (1 + 2 * MARGIN));
  return frameAround({ x: (north + south) / 2, y: (west + east) / 2 }, metres);
}

function frameAround(middle, metres) {
  const tallPx = BOTTOM - TOP,
    perM = SIZE_PX / metres;
  const at = ({ x, y }) => [SIZE_PX / 2 + (y - middle.y) * perM, TOP + tallPx / 2 - (x - middle.x) * perM],
    placeOf = (right, down) => ({ x: middle.x - (down - TOP - tallPx / 2) / perM, y: middle.y + (right - SIZE_PX / 2) / perM });
  return { metres, perM, middle, at, placeOf };
}

const isInside = ([x, y], room = 0) => x >= room && y >= TOP + room && x <= SIZE_PX - room && y <= BOTTOM - room;

/** Is some of it on the map? By the box around it: a shape may go all around the map. */
function isInSight({ points, pos, radiusM = 0 }, { at, perM }) {
  const spots = (points ?? [pos]).map(at),
    room = radiusM * perM,
    range = (axis) => [Math.min(...spots.map((spot) => spot[axis])) - room, Math.max(...spots.map((spot) => spot[axis])) + room],
    [left, right] = range(0),
    [top, bottom] = range(1);
  return right >= 0 && left <= SIZE_PX && bottom >= TOP && top <= BOTTOM;
}

const pathOf = (points, closed) => `M${points.map((p) => p.map(px).join(' ')).join('L')}${closed ? 'Z' : ''}`;

// ---------------------------------------------------------------- the ground

function ground(terrain, { placeOf }) {
  const paper = `<rect width="${SIZE_PX}" height="${SIZE_PX}" fill="${COLOURS.paper}"/>`;
  if (!terrain?.ground || terrain.isBare) return [paper];
  const isWater = (right, down) => right < SIZE_PX && terrain.ground(placeOf(right, down)) === 'water';
  let bars = '';
  for (let down = TOP + WATER_CELL_PX / 2; down < BOTTOM; down += WATER_CELL_PX) {
    for (let right = WATER_CELL_PX / 2; right < SIZE_PX; right += WATER_CELL_PX) {
      const from = right;
      while (isWater(right, down)) right += WATER_CELL_PX;
      if (right > from) bars += `M${px(from - WATER_CELL_PX / 2)} ${px(down)}H${px(right - WATER_CELL_PX / 2)}`;
    }
  }
  return [paper, bars && `<path d="${bars}" stroke="${COLOURS.water}" stroke-width="${px(WATER_CELL_PX + 0.4)}" fill="none"/>`];
}

/** The main roads, without the bends that no eye would see. */
function roads(terrain, { at, middle, metres }) {
  if (!terrain?.roads) return [];
  const thin = (points) => {
    const kept = [points[0]],
      isFar = ([x, y], [x0, y0]) => Math.hypot(x - x0, y - y0) > 2;
    for (const point of points.slice(1, -1)) if (isFar(point, kept.at(-1))) kept.push(point);
    return [...kept, points.at(-1)];
  };
  const main = terrain.roads.near(middle, metres * Math.SQRT1_2).filter((road) => road.main),
    lines = main.map(({ points }) => thin(points.map(at))).filter((points) => points.some((p) => isInside(p)));
  const path = lines.map((points) => pathOf(points)).join('');
  return path ? [`<path d="${path}" stroke="${COLOURS.road}" stroke-width="1.6" fill="none" stroke-linejoin="round"/>`] : [];
}

/** The towns that there is room for, the bases of the side, and its troops near the objective. */
function placeMarks({ landmarks, bases, friends }, { frame, words, labels }) {
  const marks = [];
  for (const base of bases) {
    const p = frame.at(base);
    if (!isInside(p, 12)) continue;
    marks.push(`<circle cx="${px(p[0])}" cy="${px(p[1])}" r="7" fill="${COLOURS.paper}" stroke="${COLOURS.ours}" stroke-width="3"/>`);
    labels.add(p, base.name, { size: 17, colour: COLOURS.ours, room: 11 });
  }
  for (const { place, counts, models } of friends) {
    const p = frame.at(place);
    if (!isInside(p, 12)) continue;
    marks.push(`<rect x="${px(p[0] - 8)}" y="${px(p[1] - 6)}" width="16" height="12" fill="${COLOURS.ours}"/>`);
    labels.add(p, words.typeset(membersText(words, { counts, models })), { size: 15, colour: COLOURS.ours, room: 12 });
  }
  let towns = 0;
  for (const town of landmarks) {
    const p = frame.at(town);
    if (towns === MOST_TOWNS || !isInside(p, 20)) continue;
    const name = (words.lang === 'fr' && town.nameFr) || town.name;
    if (!labels.add(p, name, { size: 16, colour: COLOURS.town, room: 6 })) continue;
    marks.push(`<circle cx="${px(p[0])}" cy="${px(p[1])}" r="3" fill="${COLOURS.town}"/>`);
    towns += 1;
  }
  return marks;
}

// ---------------------------------------------------------------- what the players are told

function threatMarks({ threats, side }, { frame, words, labels }) {
  const ink = side === 'red' ? COLOURS.ours : COLOURS.enemy,
    // where there is no room for all their names, those that matter most
    byReach = threats.toSorted((a, b) => (b.system.fireM ?? 0) - (a.system.fireM ?? 0));
  return byReach.flatMap(({ system, places }) => places.map((place) => {
    const [x, y] = frame.at(place).map(px),
      reach = system.kind === 'radar' ? system.detectM : system.fireM;
    const label = labelIn(system, words.lang), name = system.kind === 'radar' ? label : `${label} · ${words.distance(reach)}`;
    if (isInside(frame.at(place))) labels.add(frame.at(place), name, { size: 17, colour: ink, room: 12, isFar: true });
    const look = `fill="${ink}" fill-opacity="0.07" stroke="${ink}" stroke-width="2"`,
      ring = `<circle cx="${x}" cy="${y}" r="${px(reach * frame.perM)}" ${look}/>`,
      mark = `<path d="M${x} ${px(y - 9)}l9 9l-9 9l-9 -9Z" fill="${ink}" stroke="${COLOURS.paper}" stroke-width="1.5"/>`;
    return system.kind === 'radar' ? mark : ring + mark;
  }));
}

function objectiveMarks({ objective, side }, { frame, words, labels }) {
  if (!objective) return [];
  const p = frame.at(objective.place),
    [x, y] = p.map(px),
    ink = objective.ours === (side === 'blue') ? COLOURS.ours : COLOURS.enemy,
    within = objective.radiusM * frame.perM;
  const look = { size: 21, colour: ink, bold: true };
  labels.add(p, words.text('lines', 'work.marker'), { ...look, room: Math.max(20, Math.min(within + 5, 60)), isNeeded: true });
  const ring = `<circle cx="${x}" cy="${y}" r="${px(within)}" fill="none" stroke="${ink}" stroke-width="3" stroke-dasharray="12 7"/>`;
  // in a circle of five kilometres, a mark in the middle would tell a place that is not the one
  if (objective.radiusM > 1000) return [ring];
  const mark = `<circle cx="${x}" cy="${y}" r="12"/><path d="M${x} ${px(p[1] - 18)}v36M${px(p[0] - 18)} ${y}h36"/>`,
    drawn = (colour, width) => `<g stroke="${colour}" stroke-width="${width}" fill="none">${mark}</g>`;
  return [drawn(COLOURS.paper, 7) + drawn(ink, 3.5)];
}

const MOST_NAMES = 2;
const listOf = (names) => {
  const left = names.length - MOST_NAMES;
  return [names.slice(0, MOST_NAMES).join(', '), left > 0 && `+${left}`].filter(Boolean).join(' ');
};

/** The patterns are made for a line of 2.5 pixels. */
const dashOf = ({ dash }) => dash.split(' ').map((long) => px(long * 1.4)).join(' ');

/** The flights that go the same way are one line, with their names, and the pattern of the first one. */
function routeMarks({ flights, team }, { frame, labels, letters }) {
  const main = mainFlightOf(team, flights),
    ways = together(flights).map((group) => ({ group, points: group[0].route.map(frame.at) }));
  const drawn = ways.filter(({ points }) => points.length > 1).sort((a, b) => b.group.includes(main) - a.group.includes(main));
  nameWays(drawn, labels, letters);
  return drawn.map(({ group, points }) => {
    const pattern = `stroke-dasharray="${dashOf(letters.get(group[0].id))}"`,
      path = pathOf(points),
      dots = points.slice(1).map(([x, y]) => `<circle cx="${px(x)}" cy="${px(y)}" r="4.5"/>`).join('');
    return [
      `<path d="${path}" stroke="${COLOURS.paper}" stroke-width="8" fill="none" stroke-linejoin="round"/>`,
      `<path d="${path}" stroke="${COLOURS.ink}" stroke-width="3.5" fill="none" stroke-linejoin="round" ${pattern}/>`,
      `<g fill="${COLOURS.ink}" stroke="${COLOURS.paper}" stroke-width="1.5">${dots}</g>`,
    ];
  }).flat();
}

/**
 * One way alone has its names at its start. Of several, each has its own once, on its way, or its letter where there is no room for all the
 * names, and its letter at its start; and the first one, that of the first flight over the objective, says its points for all of them.
 */
function nameWays(ways, labels, letters) {
  if (!ways.length) return;
  const look = { size: 18, colour: COLOURS.ink, bold: true },
    lettersIn = ({ group }) => group.map(({ id }) => letters.get(id).letter).join(', '),
    namesIn = ({ group }) => listOf(group.map(({ id, name }) => withLetter(letters.get(id), name))),
    atStart = (way) => labels.add(way.points[0], namesIn(way), { ...look, room: 12, isNeeded: true });
  if (ways.length === 1) atStart(ways[0]);
  else {
    const spotsOf = ({ points }) => points.map(([x, y]) => ({ x, y }));
    const named = (isShort) => ways.map((way) => {
      const others = ways.filter((other) => other !== way).map(spotsOf);
      const along = placesOnRoute(spotsOf(way), others, isShort);
      return isShort ? { text: lettersIn(way), places: [...placesAtStart(spotsOf(way)), ...along] } : { text: namesIn(way), places: along };
    });
    const [whole, short] = [false, true].map((isShort) => labels.fit(named(isShort), look));
    const found = short.filter(Boolean).length > whole.filter(Boolean).length ? short : whole;
    found.forEach((put, i) => (put ? put() : atStart(ways[i])));
    const atStarts = ways.map((way) => ({ text: lettersIn(way), places: placesAtStart(spotsOf(way)) })),
      starts = found === short ? [] : labels.fit(atStarts, look);
    starts.forEach((put, i) => found[i] && put?.()); // whoever has no room on his way has his name at his start
  }
  const [{ group, points }] = ways;
  group[0].route.forEach((point, i) => i > 0 && point.baseId === null && !point.isTarget
    && labels.add(points[i], point.name, { size: 15, colour: COLOURS.ink, room: 8 }));
}

const DASHES = { dot: '3 7', dash: '14 8' };

/** What was drawn by hand, as on the F10 map. */
function drawingMarks(drawings, { frame, labels }) {
  return drawings.flatMap(({ kind, colour, opacity = 1, fill, style, thicknessPx = 8, points, pos, radiusM, text }) => {
    if (kind === 'text') {
      if (isInside(frame.at(pos))) labels.add(frame.at(pos), text.replace(/\s+/g, ' '), { size: 17, colour, room: 0, isNeeded: true });
      return [];
    }
    const look = [
      `stroke="${colour}" stroke-opacity="${opacity}" stroke-width="${px(thicknessPx / 3)}"`,
      fill ? `fill="${fill.colour}" fill-opacity="${fill.opacity}"` : 'fill="none"',
      DASHES[style] ? `stroke-dasharray="${DASHES[style]}"` : '',
    ].join(' ');
    if (kind !== 'circle') return [`<path d="${pathOf(points.map(frame.at), kind === 'area')}" ${look}/>`];
    const [x, y] = frame.at(pos).map(px);
    return [`<circle cx="${x}" cy="${y}" r="${px(radiusM * frame.perM)}" ${look}/>`];
  });
}

// ---------------------------------------------------------------- the frame and the words

/** The title, the day, how precise the places are, the scale and the north. */
function border({ title, date, intel, objective }, { frame, words }) {
  const km = SCALES_KM.findLast((n) => n * 1000 * frame.perM < SIZE_PX / 4) ?? SCALES_KM[0],
    long = km * 1000 * frame.perM,
    band = (y, height) => `<rect y="${y}" width="${SIZE_PX}" height="${height}" fill="${COLOURS.paper}"/>`;
  const say = (x, y, text, size, more = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" ${FONT} fill="${COLOURS.ink}" ${more}>${escaped(text)}</text>`;
  const precision = objective?.ours ? null : { known: 'picture.known', none: 'picture.none' }[intel];
  return [
    band(0, TOP),
    band(BOTTOM, SIZE_PX - BOTTOM),
    `<path d="M0 ${TOP}H${SIZE_PX}M0 ${BOTTOM}H${SIZE_PX}" stroke="${COLOURS.ink}" stroke-width="1"/>`,
    say(16, 34, shortened(title || words.text('untitled')), 26, 'font-weight="bold"'),
    say(SIZE_PX - 16, 33, words.date(date), 18, 'text-anchor="end"'),
    `<path d="M16 ${SIZE_PX - 20}v8h${px(long)}v-8" stroke="${COLOURS.ink}" stroke-width="3" fill="none"/>`,
    say(px(26 + long), SIZE_PX - 13, `${km} km`, 18),
    precision ? say(SIZE_PX - 50, SIZE_PX - 15, words.say(precision), 17, 'text-anchor="end"') : '',
    `<path d="M${SIZE_PX - 24} ${SIZE_PX - 38}l9 30l-9 -7l-9 7Z" fill="${COLOURS.ink}"/>`,
    `<rect x="1" y="1" width="${SIZE_PX - 2}" height="${SIZE_PX - 2}" fill="none" stroke="${COLOURS.ink}" stroke-width="2"/>`,
  ];
}

/** A title that leaves room for the day. */
const shortened = (title) => {
  const letters = [...title];
  return letters.length > MOST_LETTERS ? `${letters.slice(0, MOST_LETTERS - 1).join('').trimEnd()}…` : title;
};

/**
 * Words that never cover each other: each goes to the first free side of its place, some a little farther (`isFar`), and is left out when
 * there is none. One that is needed is written all the same.
 */
function createLabels() {
  const taken = [],
    texts = [];
  const isOnMap = ([left, top, right, bottom]) => left > 4 && right < SIZE_PX - 4 && top > TOP + 2 && bottom < BOTTOM - 2,
    isApart = ([left, top, right, bottom], other) =>
      right + GAP <= other[0] || left - GAP >= other[2] || bottom <= other[1] || top >= other[3],
    isFree = (box, held = []) => isOnMap(box) && [...taken, ...held].every((other) => isApart(box, other));
  const wideOf = (text, { size, bold }) => text.length * size * LETTER * (bold ? 1.08 : 1),
    around = ([x, y], text, look) => [x - wideOf(text, look) / 2, y - look.size / 2, x + wideOf(text, look) / 2, y + look.size / 2];

  function write(box, text, { size, colour, bold }, isTag) {
    taken.push(box);
    const [left, top, right, bottom] = box,
      place = `x="${px((left + right) / 2)}" y="${px(bottom - size * 0.18)}" text-anchor="middle"`,
      letters = `font-size="${size}" ${FONT} fill="${colour}"${bold ? ' font-weight="bold"' : ''}`,
      edge = `stroke="${COLOURS.paper}" stroke-width="4" paint-order="stroke" stroke-linejoin="round"`;
    // on a line, a name reads on a piece of paper
    const frame = `x="${px(left)}" y="${px(top - 1)}" width="${px(right - left)}" height="${px(bottom - top + 2)}"`,
      tag = `<rect ${frame} rx="3" fill="${COLOURS.paper}"/>`;
    texts.push(`${isTag ? tag : ''}<text ${place} ${letters} ${edge}>${escaped(text)}</text>`);
  }

  return {
    keepFree: ([x, y], half) => taken.push([x - half, y - half, x + half, y + half]),
    /** @returns {boolean} was there room? */
    add([x, y], text, { size, colour, room, bold = false, isNeeded = false, isFar = isNeeded }) {
      const look = { size, colour, bold },
        wide = wideOf(text, look),
        sides = room ? AROUND : [[0, 0], ...AROUND];
      const boxes = (isFar ? FARTHER : [0]).flatMap((more) => sides.map(([right, down]) =>
        around([x + right * (room + more + wide / 2), y + down * (room + more + size / 2)], text, look)));
      const box = boxes.find((one) => isFree(one)) ?? (isNeeded ? boxes.find(isOnMap) : undefined);
      if (box) write(box, text, look, false);
      return Boolean(box);
    },
    /**
     * Tries these names together, each at the first of its places that is free, and writes nothing yet.
     * @param {{ text: string, places: { x: number, y: number }[] }[]} names
     * @returns {((() => void) | null)[]}  what writes each; null for one that has no room
     */
    fit(names, look) {
      const held = [];
      return names.map(({ text, places }) => {
        const box = places.map(({ x, y }) => around([x, y], text, look)).find((one) => isFree(one, held));
        if (!box) return null;
        held.push(box);
        return () => write(box, text, look, true);
      });
    },
    marks: () => texts,
  };
}
