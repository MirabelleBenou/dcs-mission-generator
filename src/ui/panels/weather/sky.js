/**
 * The drawing of a sky, cut from the ground to 12 800 m: each layer at its height and as closed as it is, the shade of its clouds under
 * them, the rain to the ground. Few clouds leave the sun, broken ones shafts of light, an overcast nothing. The heights are those of the
 * preset; how thick a cloud is, nobody says: it is ours.
 */
import { diceOf } from '../../../export/dice.js';
import { shape } from '../../dom.js';

const WIDTH = 200, HEIGHT = 103;
const GROUND = 96, SKY = 84, TOP_M = 12800;
/** Low layers are the ones that one flies under: they take more of the picture than their share. */
const heightOf = metres => GROUND - SKY * Math.sqrt(Math.min(metres, TOP_M) / TOP_M);
/** From here up, a layer is made of ice: streaks, no heaps. */
const ICE_M = 7700;

const COVERS = ['few', 'scattered', 'broken', 'overcast'];
/** The heaps of a layer: how many, how wide, how high. An overcast is one from edge to edge. */
const HEAPS = { few: [2, 32, 13], scattered: [4, 33, 13], broken: [3, 53, 18] };
const STREAKS = { few: 4, scattered: 8, broken: 16, overcast: 26 };
/** How dark it is under a cloud of a layer. */
const SHADE = { few: 0, scattered: 0, broken: 0.28, overcast: 0.5 };
const SLANT = 0.4;
const DECK = 10;
const RAIN = { light: { drops: 22, long: 7 }, heavy: { drops: 60, long: 12 } };

const isLess = (a, b) => COVERS.indexOf(a) < COVERS.indexOf(b);
const one = number => number.toFixed(1);

/**
 * @param {string} name  what makes the drawing always the same
 * @param {{ cover: string, rain: boolean, label: string, layers: [string, number][] } | null} preset  null for a clear sky
 * @returns {SVGElement}
 */
export function skyPicture(name, preset) {
  const { cover = 'few', rain = false, label = '', layers = [] } = preset ?? {}, dice = diceOf(name);
  // DCS calls « scattered » some skies with a broken layer: no layer is more closed than the sky it is in, or the picture would lie
  const drawn = layers.map(([own, baseM]) => layerOf(isLess(own, cover) ? own : cover, baseM, dice)).sort((a, b) => a.y - b.y);
  const isOpen = !rain && isLess(cover, 'broken'), amount = label.startsWith('Light') ? RAIN.light : RAIN.heavy;
  return shape('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'mg-sky-picture', 'aria-hidden': 'true', 'data-cover': cover,
    ...(rain && { 'data-rain': '' }) },
  isOpen && shape('circle', { class: 'mg-sky-sun', cx: 172, cy: 24, r: 9 }),
  ...drawn.flatMap((layer, i) => (layer.places ? [shade(layer, drawn.slice(i + 1)), heaps(layer, dice)] : [ice(layer, dice)])),
  rain && drops(drawn.at(-1), amount, dice),
  shape('path', { class: 'mg-sky-ground', d: `M0 ${HEIGHT}V${GROUND - 1}q30 -5 62 -1t66 0t72 -2V${HEIGHT}z` }));
}

/** A layer: how high it is in the picture, and where its clouds are, from the left, and how wide; ice has none. */
function layerOf(cover, baseM, dice) {
  const far = 1 - 0.35 * baseM / TOP_M, layer = { cover, y: heightOf(baseM), far };        // a high cloud is further, so it looks smaller
  if (cover === 'overcast') return { ...layer, places: [[0, WIDTH]] };
  return baseM < ICE_M ? { ...layer, places: spread(HEAPS[cover], far, dice) } : layer;
}

/** The heaps share the width out, each somewhere in its part. */
function spread([count, usual], far, dice) {
  const part = WIDTH / count;
  return Array.from({ length: count }, (_, i) => {
    const wide = usual * (count > 3 ? far : 1) * (0.9 + 0.2 * dice()), room = Math.max(0, part - wide);
    return [part * i + room * dice(), wide];
  });
}

/** The shade of a layer, down to the next one that is as closed. The sun is on the right: what gets through is slanted. */
function shade({ cover, places, y }, lower) {
  const end = lower.find(layer => !isLess(layer.cover, cover))?.y ?? HEIGHT;
  const aside = cover === 'overcast' ? 0 : -SLANT * (end - y);
  const under = ([left, wide]) => `M${one(left)} ${one(y)}h${one(wide)}l${one(aside)} ${one(end - y)}h${one(-wide)}z`;
  return SHADE[cover] > 0 && shape('path', { class: 'mg-sky-shade', d: places.map(under).join(''), opacity: SHADE[cover] });
}

/** Half of an ellipse that stands on a line; with a width under 0, it hangs from it. All turn the same way, so that they fill as one. */
const bump = (middle, y, wide, high) =>
  `M${one(middle - wide)} ${one(y)}a${one(Math.abs(wide))} ${one(high)} 0 0 1 ${one(2 * wide)} 0z`;

/** A cloud with a flat base: bumps that overlap, the highest in the middle. */
function heap(left, y, wide, high, dice) {
  const count = Math.max(3, Math.round(wide / 11)), step = wide / count;
  return Array.from({ length: count }, (_, i) => {
    const tall = high * (0.45 + 0.55 * Math.sin(Math.PI * (i + 0.5) / count)) * (0.85 + 0.3 * dice());
    return bump(left + step * (i + 0.5), y, step * 0.85, tall);
  }).join('');
}

/** The clouds of a layer: a dark shape, and the same one in the light, a little above. */
function heaps({ cover, y, places, far }, dice) {
  const isDeck = cover === 'overcast', [, , high] = HEAPS[cover] ?? [];
  const d = isDeck ? deck(y, far, dice) : places.map(([left, wide]) => heap(left, y, wide, high * far, dice)).join('');
  return shape('g', { class: 'mg-sky-cloud' }, shape('path', { class: 'mg-sky-under', d }),
    shape('path', { d, transform: `translate(0 ${isDeck ? -4 : -2.5})` }));
}

function deck(y, far, dice) {
  const thick = DECK * far, bumps = Array.from({ length: 12 }, (_, i) => WIDTH * (i + 0.5) / 12);
  return [`M0 ${one(y - thick)}H${WIDTH}V${one(y)}H0z`, ...bumps.map(x => bump(x, y - thick + 0.2, 13, (4 + 4 * dice()) * far)),
    ...bumps.map(x => bump(x, y - 0.2, -12, 1 + 2 * dice()))].join('');
}

function ice({ cover, y }, dice) {
  const streak = () => `M${one(dice() * WIDTH - 15)} ${one(y - 5 * dice())}q${one(12 + 8 * dice())} -3 ${one(26 + 16 * dice())} -1`;
  return shape('path', { class: 'mg-sky-ice', d: Array.from({ length: STREAKS[cover] }, streak).join('') });
}

/** The rain falls from the lowest clouds, and nowhere else. */
function drops({ y: from, places }, { drops: count, long }, dice) {
  const drop = () => {
    const [left, wide] = places[Math.floor(dice() * places.length)], y = from + 3 + dice() * Math.max(0, GROUND - from - long - 3);
    return `M${one(left + dice() * wide - SLANT * (y - from))} ${one(y)}l${one(-SLANT * long)} ${long}`;
  };
  return shape('path', { class: 'mg-sky-rain', d: Array.from({ length: count }, drop).join('') });
}
