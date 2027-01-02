/** The scene of a stand: what stands around a parked aircraft, all of it in the box of the stand. */
import { offset } from '../../core/geo.js';
import { roundDeg, roundM } from '../geometry.js';
import { pick } from '../random.js';
import { FIGHTS, gearOf } from './things.js';

/** What is going on around an aircraft, the most usual several times; the sorts in the order in which they are put. */
const SCENES = {
  fights: [['ladder', 'extinguisher', 'cone'], ['ladder', 'extinguisher', 'cone', 'cone'], ['tug', 'cone', 'ladder'],
    ['light', 'tools', 'ladder', 'extinguisher'], ['tools', 'drums', 'extinguisher'], ['cone', 'cone', 'extinguisher'], ['cone', 'cone']],
  others: [['extinguisher', 'cone', 'cone'], ['fuelTruck', 'extinguisher', 'cone'], ['light', 'tools', 'extinguisher'],
    ['pallet', 'pallet', 'cone'], ['tug', 'cone', 'cone']],
};
const MOST_AROUND = 4;
/** What is kept between two things, and between a thing and the edge of the stand. */
const APART_M = 0.4, EDGE_M = 0.3;

/**
 * The length, its rotors turning, and the span of each aircraft that aircraft.json has wrong by more than a tenth: it has the length of
 * another one, or that of the body alone. Public figures, until each type is measured in DCS. The stands are chosen by aircraft.json, which
 * stays as it is.
 */
const SIZES_M = Object.fromEntries([
  [[9.83, 11.28], 'P-51D', 'P-51D-30-NA', 'TF-51D'], [[9.5, 11.25], 'SpitfireLFMkIX', 'SpitfireLFMkIXCW'], [[8.95, 9.97], 'Bf-109K-4'],
  [[9, 10.51], 'FW-190A8'], [[10.19, 10.51], 'FW-190D9'], [[10.97, 10.86], 'MB-339A', 'MB-339APAN'],
  [[19.1, 11.65], 'F-14A-95-GR', 'F-14A-135-GR', 'F-14A-135-GR-Early', 'F-14B', 'F-14BU'],
  [[17.32, 11.36], 'MiG-29A', 'MiG-29G', 'MiG-29S', 'MiG-29 Fulcrum'], [[41.53, 39.88], 'KC-135', 'KC135MPRS'],
  [[12.85, 10.67], 'OH58D', 'OH-58D'], [[21.16, 17.2], 'Mi-28N'],
].flatMap(([sizeM, ...types]) => types.map((type) => [type, sizeM])));

/**
 * Where the nose, the wing and the tail of an aircraft are, in halves of its length, ahead of its place. Our tables have its length and its
 * span alone, and in DCS its place is not the middle of its length: the nose of a fighter was seen at 1.16. So all of it is made larger.
 */
const SHAPES = {
  plane: { nose: 1.2, front: 0.44, back: -0.6, end: -1.2 },
  // wider than long: the engines and their propellers are far ahead of the wing, and most of the aircraft is behind its place
  propellers: { nose: 1.2, front: 0.65, back: -0.6, end: -1.4, fin: -0.98 },
  // the wing is the stub wing of a gunship; before it, what is under the rotor was seen on the ground
  helicopter: { nose: 1.2, front: 0.2, back: -0.6, end: -1.3 },
};

/**
 * What is under an aircraft, where nothing of a scene goes: DCS puts a static on the highest surface that there is above its place, and a
 * tool box that was meant under a wing stood on it. Three strips, `[front, back, aside]`, in metres from the place of the aircraft.
 */
function shadowOf([l, w], hasRotor) {
  const { nose, front, back, end, fin } = SHAPES[hasRotor ? 'helicopter' : w > l * 1.1 ? 'propellers' : 'plane'];
  const body = Math.max(1.2, w / (hasRotor ? 4.5 : 7.5)), tail = hasRotor ? w * 0.3 : Math.min(w, Math.max(5.2, w * 0.42));
  return { body: [nose * l, end * l, body], wing: [front * l, back * l, w], tail: [back * l, end * l, tail],
    // a ladder stands against the cockpit, or behind the wing where a propeller is in front of it: there, what is clear before the fin
    fin: fin && [fin * l, end * l, tail] };
}

const isUnder = ([ahead, right], r, [front, back, aside]) => ahead < front + r && ahead > back - r && Math.abs(right) < aside + r;

/**
 * Where a sort may go, `[ahead, right, heading]`, from the place of the aircraft and with it. `l`, `w`: half of its length and of its span;
 * `r`: how far the thing goes around its middle; `tip`, `rim`: how far ahead and aside that middle may go in the box of the stand. The
 * nearest that it may come: `fore`, before the wing; `beside`, to the body; `behind`, to the tail, aside; `bow`, `stern`, to both ends.
 * `climb`: where a ladder leads aboard. On one side, then on the other.
 */
const SPOTS = {
  ladder: ({ climb, body }, side) => [[climb, side * (body + 0.5), -side * 90]],
  tools: ({ l, fore, beside }, side) => [[fore + l * 0.15, side * beside, side * 20]],
  extinguisher: ({ l, rim, beside, behind }, side) => [[l * 0.8, side * Math.min(rim, Math.max(3.4, beside)), side * 35],
    [-l * 0.8, side * Math.min(rim, behind), 0]],
  cone: ({ l, w, bow, stern }, side) => [[-l * 0.2, side * (w + 0.6), 0], [bow, 0, 0], [stern, 0, 0]],
  light: ({ l, tip, rim, fore }, side) => [[Math.max(l * 0.7, fore), side * rim, 180], [-tip, side * rim, 0]],
  drums: ({ r, tip, rim }, side) => [[-tip, side * rim, 0], [-tip, side * (rim - 2 * r - APART_M), 0]],
  pallet: ({ tip, rim }, side) => [[-tip, side * rim, 0], [tip, side * rim, 10]],
  tug: ({ l, tip, rim, fore, bow }, side) => [[Math.min(bow, tip), 0, 180], [Math.max(l * 0.75, fore), side * rim, 180]],
  fuelTruck: ({ w, r, tip, rim, bow }, side) => [[0, side * Math.min(w + r, rim), 0], [tip, side * rim, 90], [Math.min(bow, tip), 0, 90]],
};
/** For what has none of its places: along the edge of the stand. */
const ELSEWHERE = ({ tip, rim, fore }, side) => [[tip, side * rim, 0], [-tip, side * rim, 0], [fore, side * rim, 0], [0, side * rim, 0],
  [tip, side * rim / 2, 0], [-tip, side * rim / 2, 0]];

/**
 * @param {{ tables: object, year: number }} world
 * @param {{ x: number, y: number, lengthM: number, widthM: number }} stand @param {number} headingDeg that of the aircraft
 * @param {{ type: string, sizeM: number[], sort: string }} aircraft @param {string} country @param {number} most how many things, at most
 * @returns {{ type: string, pos: { x: number, y: number }, headingDeg: number, radiusM: number }[]}
 */
export function sceneAround({ tables, year }, random, { stand, headingDeg, aircraft, country, most }) {
  const wanted = pick(random, SCENES[FIGHTS.includes(aircraft.sort) ? 'fights' : 'others']), first = random() < 0.5 ? 1 : -1;
  const [l, w] = (SIZES_M[aircraft.type] ?? aircraft.sizeM).map((size) => size / 2), placed = [];
  const { body, wing, tail, fin } = shadowOf([l, w], aircraft.sort === 'helicopter');
  const put = (sort, { type, radiusM: r }) => {
    const tip = stand.lengthM / 2 - r - EDGE_M, rim = stand.widthM / 2 - r - EDGE_M, fore = wing[0] + r, isLadder = sort === 'ladder';
    const at = { l, w, r, tip, rim, fore, body: body[2], beside: body[2] + r + APART_M, behind: tail[2] + r + APART_M,
      bow: body[0] + r + APART_M, stern: body[1] - r - APART_M, climb: fin ? wing[1] - r : Math.max(l * 0.55, fore) };
    const spots = (isLadder ? [SPOTS.ladder] : [SPOTS[sort], ELSEWHERE])
      .flatMap((spotsOf) => [first, -first].flatMap((side) => spotsOf(at, side)));
    const isIn = ([ahead, right]) => Math.abs(ahead) <= tip + EDGE_M && Math.abs(right) <= rim + EDGE_M;
    const isApart = ([ahead, right]) => placed
      .every((other) => Math.hypot(other.ahead - ahead, other.right - right) >= other.r + r + APART_M);
    // a ladder leans on the body
    const over = isLadder ? [wing, fin ?? tail] : [body, wing, tail];
    const spot = spots.find((one) => isIn(one) && isApart(one) && !over.some((strip) => isUnder(one, r, strip)));
    if (spot) placed.push({ type, r, ahead: spot[0], right: spot[1], turn: spot[2] });
    return Boolean(spot);
  };
  for (const sort of wanted.slice(0, Math.min(most, MOST_AROUND))) {
    const types = gearOf(tables, sort, country, year);
    if (!types.length) continue;
    if (put(sort, pick(random, types)) || sort !== 'ladder') continue;
    // without another draw: what comes next in the mission stays the same
    const [drum] = gearOf(tables, 'drums', country, year);
    if (drum) put('drums', drum);
  }
  return placed.map(({ type, r, ahead, right, turn }) => {
    const { x, y } = offset(stand, headingDeg, ahead, right);
    return { type, pos: { x: roundM(x), y: roundM(y) }, headingDeg: roundDeg(headingDeg + turn), radiusM: r };
  });
}
