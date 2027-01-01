/** The models of what stands on the ground: simple volumes at the size of the unit. Each takes the brush and what unit_sizes.json says. */
import { CONCRETE, GLASS, METAL, RUBBER, SAND, SIDE, SIDE_DARK, SIDE_LIGHT, WHITE } from './shape.js';
import { RADIANS } from './vectors.js';

const upTo = half => [-half, half];

// ---- the parts that several models have

function tracks(shape, length, width, height, slope = length * 0.14) {
  shape.pair(RUBBER, upTo(length * 0.4), [0, height * 0.62], [width * 0.32, width / 2], { front: -length * 0.08, back: -length * 0.08 });
  shape.block(SIDE_DARK, upTo(length * 0.42), [height * 0.3, height * 0.6], width * 0.33);
  shape.block(SIDE, upTo(length / 2), [height * 0.56, height], width / 2, { front: slope, back: 0.25, sides: 0.1 });
}

const AXLES = { 2: [0.31, -0.31], 3: [0.34, -0.16, -0.34], 4: [0.36, 0.13, -0.13, -0.36] };

function wheels(shape, length, width, axles, radius) {
  for (const place of AXLES[axles]) {
    shape.bars(RUBBER, [place * length, radius, width / 2 - 0.35], [place * length, radius, width / 2], [radius]);
  }
}

function cab(shape, length, width, height) {
  shape.block(SIDE, [length / 2 - 2.2, length / 2 - 0.05], [0.8, height * 0.84], width * 0.46, { front: 0.55, sides: 0.12 });
  shape.block(GLASS, [length / 2 - 0.95, length / 2 - 0.2], [height * 0.54, height * 0.8], width * 0.4, { front: 0.35, sides: 0.05 });
  shape.block(RUBBER, [-length / 2, length / 2 - 0.4], [0.7, 1.05], width * 0.36);
}

const WIDEST_M = 3.2, OUTRIGGERS_M = 3.8;

/** A vehicle is never wider than a road: what goes further is its antenna, or the legs that hold it still. Gives its width. */
function roadWidth(shape, width, antennaM = 0) {
  if (width < OUTRIGGERS_M) return width;
  if (antennaM < width * 0.8) for (const ahead of [1, -1]) shape.block(METAL, [ahead - 0.15, ahead + 0.15], [0.2, 0.5], width / 2);
  return WIDEST_M;
}

function twinGuns(shape, ahead, up) {
  shape.block(SIDE, [ahead - 0.7, ahead + 0.7], [up, up + 0.7], 0.6, { front: 0.2, back: 0.2, sides: 0.1 });
  for (const right of [0.22, -0.22]) shape.barrel(ahead, up + 0.8, right, 32, 2, 0.06);
}

function panel(shape, ahead, up, right, width, height, degrees) {
  shape.raised(ahead, up, degrees, () => shape.box(SIDE_LIGHT, [0, 0.3], [0, height], [right - width / 2, right + width / 2]));
}

function dish(shape, ahead, up, radius) {
  shape.raised(ahead, up, 8, () => {
    shape.bar(SIDE_LIGHT, [0, 0, 0], [radius * 0.42, 0, 0], [radius * 0.2, radius], { sides: 14, open: true });
    shape.bar(RUBBER, [-0.4, 0, 0], [radius * 0.95, 0, 0], [0.12, 0.05], { sides: 5 });
  });
}

export function missile(shape, ahead, right, length, diameter) {
  const radius = diameter / 2, reach = radius + diameter * 0.8;
  shape.bar(WHITE, [ahead, 0, right], [ahead + length * 0.8, 0, right], [radius], { sides: 8 });
  shape.bar(SIDE, [ahead + length * 0.8, 0, right], [ahead + length, 0, right], [radius, 0.02], { sides: 8 });
  for (const place of [0.04, 0.5]) {
    const fin = [ahead + length * place, ahead + length * (place + 0.14)];
    shape.box(SIDE, fin, [-0.03, 0.03], [right - reach, right + reach], { front: length * 0.12 });
    shape.box(SIDE, fin, [0, reach], [right - 0.03, right + 0.03], { front: length * 0.12 });
  }
}

// ---- vehicles

function tank(shape, { sizeM: [length, width, height], gunM, angular }) {
  const hull = height * 0.56;
  tracks(shape, length, width, hull, length * 0.2);
  if (angular) shape.block(SIDE, [-length * 0.24, length * 0.2], [hull, height], width * 0.38, { front: 0.8, back: 0.15, sides: 0.3 });
  else shape.post(SIDE, -0.1, 0, [hull, height * 0.94], [width * 0.42, width * 0.25]);
  shape.post(SIDE_DARK, -length * 0.08, width * 0.13, [height * 0.9, height + 0.12], [0.36, 0.33], { sides: 8 });
  shape.barrel(length * 0.15, hull + (height - hull) * 0.45, 0, 2, gunM, 0.15);
}

function carrier(shape, { sizeM: [length, width, height], axles, gunM }) {
  const hull = height * 0.74;
  if (axles) {
    wheels(shape, length, width, axles, 0.57);
    shape.block(SIDE, upTo(length / 2), [height * 0.24, height * 0.52], width * 0.44, { sides: -0.08 * width });
    shape.block(SIDE, upTo(length / 2), [height * 0.52, hull], width / 2,
      { front: length * 0.17, back: length * 0.06, sides: width * 0.13 });
  } else tracks(shape, length, width, hull, length * 0.26);
  if (gunM) {
    shape.post(SIDE_DARK, length * 0.05, 0, [hull, height], [width * 0.26, width * 0.17], { sides: 8 });
    shape.barrel(length * 0.05 + width * 0.18, hull + (height - hull) * 0.55, 0, 3, gunM, 0.08);
  } else shape.block(SIDE_DARK, [0, 0.9], [hull, height], 0.4, { front: 0.1, back: 0.1, sides: 0.1 });
}

function truck(shape, { sizeM: [length, width, height], body }) {
  const front = length / 2 - 2.45, back = -length / 2, bed = [back, front];
  wheels(shape, length, width, 3, 0.56);
  cab(shape, length, width, height);
  if (body === 'tank') {
    const middle = 1.05 + width * 0.4;
    shape.bar(SIDE_LIGHT, [back + 0.1, middle, 0], [front, middle, 0], [width * 0.42], { sides: 12 });
    shape.block(SIDE_DARK, [back + 0.1, front], [0.95, 1.25], width * 0.45);
  } else if (body === 'box') {
    shape.block(SIDE, bed, [1.05, height], width / 2, { front: 0.05, back: 0.05, sides: 0.1 });
    for (const share of [0.25, 0.6]) {
      const window = back + share * (front - back);
      shape.pair(GLASS, [window, window + 0.7], [height * 0.62, height * 0.8], [width / 2 - 0.05, width / 2 + 0.03]);
    }
  } else {
    shape.block(SIDE_DARK, bed, [1.05, 1.65], width / 2);
    if (body === 'guns') return twinGuns(shape, -length * 0.2, 1.65);
    shape.block(SIDE_LIGHT, bed, [1.65, height * 0.88], width * 0.48);
    shape.block(SIDE_LIGHT, bed, [height * 0.88, height], width * 0.48, { sides: width * 0.2 });
  }
}

function car(shape, { sizeM: [length, width, height] }) {
  wheels(shape, length, width, 2, 0.42);
  shape.block(SIDE, upTo(length / 2), [0.45, height * 0.58], width / 2, { front: 0.15, back: 0.05, sides: 0.05 });
  shape.block(SIDE, [-length * 0.42, length * 0.16], [height * 0.58, height], width * 0.46, { front: 0.45, back: 0.1, sides: 0.12 });
  shape.block(GLASS, [-length * 0.3, length * 0.13], [height * 0.64, height * 0.9], width * 0.47, { front: 0.35, back: 0.1, sides: 0.1 });
}

function howitzer(shape, { sizeM: [length, width, height], gunM }) {
  const hull = height * 0.56;
  tracks(shape, length, width, hull, length * 0.24);
  shape.block(SIDE, [-length * 0.42, length * 0.1], [hull, height], width * 0.42, { front: 0.5, back: 0.1, sides: 0.22 });
  shape.barrel(length * 0.06, hull + (height - hull) * 0.5, 0, 14, gunM, 0.16);
}

function rockets(shape, { sizeM: [length, width, height], tubesM: [long, wide], on }) {
  if (on === 'tracks') tracks(shape, length, width, height * 0.6);
  else {
    wheels(shape, length, width, 3, 0.56);
    cab(shape, length, width, height * 0.92);
  }
  shape.raised(-length * 0.42, height * 0.62, 18, () => {
    shape.block(SIDE_LIGHT, [0, long], [0, wide * 0.42], wide / 2);
    shape.block(RUBBER, [long, long + 0.02], [0.08, wide * 0.42 - 0.08], wide / 2 - 0.08);
  });
}

// ---- air defence

/** What a launcher stands on. Gives the place where its rail starts. */
const CARRIAGES = {
  ground(shape, { missileM: [long], sizeM }) {
    shape.block(SIDE_DARK, upTo(long * 0.32), [0, 0.35], 0.4);
    shape.block(SIDE_DARK, upTo(0.4), [0, 0.35], sizeM ? sizeM[1] / 2 : long * 0.28);
    shape.post(SIDE_DARK, 0, 0, [0.2, 1.3], [0.95, 0.6], { sides: 8 });
    return [0, 1.3];
  },
  tracks(shape, { sizeM: [length, width] }) {
    tracks(shape, length, width, 1.75, length * 0.2);
    shape.post(SIDE_DARK, -0.4, 0, [1.7, 2.2], [width * 0.38, width * 0.34]);
    return [-0.4, 2.2];
  },
  wheels(shape, { sizeM: [length, width] }) {
    carrier(shape, { sizeM: [length, width, 2.1], axles: length > 10 ? 4 : 2 });
    shape.post(SIDE_DARK, -0.4, 0, [1.5, 2.3], [0.5, 0.3], { sides: 8 });
    return [-0.4, 2.3];
  },
  car(shape, { sizeM: [length, width] }) {
    car(shape, { sizeM: [length, width, 1.6] });
    shape.block(SIDE_DARK, [-1.4, -0.2], [1.3, 2.2], 0.5);
    return [-0.8, 2.2];
  },
  trailer(shape, { sizeM: [length, all] }) {
    const width = roadWidth(shape, all);
    wheels(shape, length, width, 2, 0.5);
    shape.block(SIDE_DARK, upTo(length / 2), [0.55, 1], width / 2);
    shape.post(SIDE_DARK, 0, 0, [1, 1.7], [0.7, 0.5], { sides: 8 });
    return [0, 1.7];
  },
};

function launcher(shape, size) {
  const { missiles, missileM: [long, thick], elevationDeg, on } = size, [ahead, up] = CARRIAGES[on](shape, size), back = -long * 0.3;
  shape.raised(ahead, up + (long > 3 ? thick * 0.5 + 0.2 : 0.1), elevationDeg, () => {
    for (let i = 0; i < missiles; i++) {
      if (long < 3) {                                                 // short ones, in tubes on both sides
        const right = (i % 2 ? 1 : -1) * (0.65 + 0.3 * (i >> 1));
        shape.bar(WHITE, [back, 0.2, right], [back + long, 0.2, right], [thick * 0.9], { sides: 8 });
        continue;
      }
      const boxed = thick > 0.6 && missiles > 1, right = (i - (missiles - 1) / 2) * thick * (thick > 0.6 ? 1.35 : 2.4);
      if (boxed) shape.bar(SIDE_LIGHT, [back, thick * 0.6, right], [back + long, thick * 0.6, right], [thick * 0.8], { sides: 4 });
      else {
        shape.bar(SIDE, [back + long * 0.1, -thick * 0.3, right], [back + long * 0.7, -thick * 0.3, right], [0.16, 0.12], { sides: 6 });
        missile(shape, back, right, long, thick);
      }
    }
  });
}

/** A vehicle with its weapons and its radar on one turret. */
function turret(shape, { sizeM: [length, width, height], axles, parts }) {
  const hull = height * 0.42, has = part => parts.includes(part);
  if (axles) {
    wheels(shape, length, width, axles, 0.62);
    shape.block(SIDE, upTo(length / 2), [0.7, hull], width * 0.48, { front: length * 0.1, back: 0.3, sides: 0.12 });
  } else tracks(shape, length, width, hull, length * 0.17);
  shape.block(SIDE_LIGHT, [-length * 0.26, length * 0.1], [hull, height * 0.72], width * 0.34, { front: 0.3, back: 0.2, sides: 0.15 });
  if (has('missiles')) shape.pair(WHITE, [-length * 0.26, length * 0.12], [height * 0.5, height * 0.7], [width * 0.36, width * 0.54]);
  if (has('quad')) for (const place of [-0.24, -0.09, 0.09, 0.24]) shape.barrel(length * 0.08, height * 0.56, place * width, 22, 2.2, 0.06);
  if (has('cannons')) for (const side of [1, -1]) shape.barrel(length * 0.02, height * 0.56, side * width * 0.44, 22, 3.4, 0.1);
  if (has('dish')) return dish(shape, -length * 0.16, height * 0.86, height * 0.17);
  shape.post(METAL, -length * 0.12, 0, [height * 0.72, height * 0.84], [0.18], { sides: 6 });
  panel(shape, -length * 0.12, height * 0.8, 0, width * 0.62, height * 0.2, 12);
}

/** Four missiles in their tubes at the back of a heavy truck: standing, or lying on it when the box of DCS is that of the road. */
function tubes(shape, { sizeM: [length, , height] }) {
  const back = -length / 2, lie = height < 6;
  wheels(shape, length, 3, 4, 0.62);
  cab(shape, length, 3, 2.9);
  shape.block(SIDE_DARK, [back, length / 2 - 0.3], [0.8, 1.3], 1.4);
  for (const place of [0.5, 1.65]) {
    const foot = lie ? [back, 1.4 + place, 0.68] : [back + place, 1, 0.68], top = lie ? [back + 7.8, foot[1], 0.68] : [foot[0], 8.8, 0.68];
    shape.bars(SIDE_LIGHT, foot, top, [0.5], { sides: 12 });
  }
  shape.block(SIDE_DARK, [back, back + 2.2], [1.3, 2.2], 1.45);
}

const ANTENNAS = {
  dish: (shape, ahead, up, wide) => dish(shape, ahead, up + wide * 0.75, wide),
  pair(shape, ahead, up, wide, high) {
    dish(shape, ahead, up + high * 0.55, high * 0.55);
    panel(shape, ahead + 0.3, up + high * 1.15, 0, wide, high * 0.62, 10);
  },
  panel(shape, ahead, up, wide, high) {
    shape.block(METAL, [ahead - 0.5, ahead], [up, up + high * 0.5], 0.5);
    panel(shape, ahead + 0.1, up + 0.15, 0, wide, high, 14);
  },
  beams(shape, ahead, up, wide) {
    panel(shape, ahead + 1.5, up + 0.3, 0, wide, 0.9, 14);
    panel(shape, ahead + 1.5, up + 0.2, -wide * 0.4, 0.9, wide * 0.72, 8);
  },
  array(shape, ahead, up, wide, high) {
    for (let i = 0; i < 6; i++) panel(shape, ahead, up + i * high / 6, 0, wide, high * 0.103, 3);
    shape.post(METAL, ahead - 0.3, 0, [up - 0.4, up + high], [0.15], { sides: 5 });
  },
};

function radar(shape, { antenna, antennaM: [wide, high], mastM, on, sizeM }) {
  const [length, all] = sizeM ?? (on === 'truck' ? [8, 2.6] : [4.8, 2.3]), width = roadWidth(shape, all, wide);
  let up = 0.9, ahead = -0.2;
  if (on === 'tracks') {
    tracks(shape, length, width, 1.8, length * 0.18);
    shape.block(SIDE, [-length * 0.25, length * 0.12], [1.8, 2.7], width * 0.36, { front: 0.2, back: 0.2, sides: 0.15 });
    up = 2.7;
  } else if (on === 'truck') {
    wheels(shape, length, width, 3, 0.56);
    cab(shape, length, width, 2.8);
    [up, ahead] = [1.05, -length * 0.2];
  } else if (on === 'trailer') {
    wheels(shape, length, width, 2, 0.5);
    shape.block(SIDE_DARK, upTo(length / 2), [0.55, 1], width / 2);
    shape.block(SIDE, [-length * 0.36, length * 0.3], [1, 2.5], width * 0.45, { front: 0.1, back: 0.1, sides: 0.1 });
    up = 2.5;
  } else shape.block(SIDE_DARK, upTo(1.6), [0, up], 1.6, { front: 0.3, back: 0.3, sides: 0.3 });
  if (mastM) {
    const tall = mastM > 9;
    shape.post(METAL, ahead, 0, [up, up + mastM], tall ? [0.8, 0.55] : [0.3, 0.22], { sides: tall ? 4 : 8 });
  }
  ANTENNAS[antenna](shape, ahead, up + mastM, wide, high);
}

// ---- guns and men

function gun(shape, { barrels, gunM, sandbags, elevationDeg = 32 }) {
  const bag = k => [Math.cos(k * 30 * RADIANS) * 3, 0.45, Math.sin(k * 30 * RADIANS) * 3];
  for (let k = 7; sandbags && k < 17; k++) shape.bar(SAND, bag(k), bag(k + 1), [0.6], { sides: 6 });
  const heavy = gunM > 3, radius = heavy ? 0.55 : 0.35;
  shape.bars(RUBBER, [-0.3, radius, 1.05], [-0.3, radius, 0.85], [radius]);
  shape.block(SIDE_DARK, [-gunM * 0.5, gunM * 0.4], [0.25, 0.5], 0.25);
  shape.block(SIDE, [-0.9, 0.7], [0.5, 1.35], 0.75, { front: 0.3, back: 0.2, sides: 0.1 });
  if (heavy) {
    shape.block(SIDE_DARK, upTo(0.2), [0.25, 0.5], 2);
    panel(shape, 0.75, 0.7, 0, 2, 1.15, 12);
  }
  for (let i = 0; i < barrels; i++) shape.barrel(0.1, 1.35, (i - (barrels - 1) / 2) * 0.42, elevationDeg, gunM, heavy ? 0.12 : 0.07);
}

/** A mortar, or what a crew serves on a tripod. */
function tube(shape) {
  shape.post(SIDE_DARK, 0, 0, [0, 0.12], [0.6, 0.55]);
  shape.barrel(0, 0.15, 0, 62, 1.8, 0.09);
  shape.bars(METAL, [0.75, 0, 0.4], [0.55, 1.05, 0], [0.04], { sides: 4 });
}

function soldier(shape, { launcher: carries }) {
  shape.pair(SIDE_DARK, [-0.1, 0.12], [0, 0.86], [0.06, 0.23]);
  shape.block(SIDE, upTo(0.17), [0.82, 1.5], 0.26, { front: 0.03, back: 0.03 });
  shape.pair(SIDE, [-0.05, 0.38], [1, 1.4], [0.27, 0.39], { front: 0.15 });
  shape.post(SAND, 0, 0, [1.5, 1.68], [0.1, 0.11], { sides: 7 });
  shape.post(SIDE_DARK, 0, 0, [1.64, 1.83], [0.15, 0.09], { sides: 8 });
  if (carries) shape.bar(RUBBER, [-0.7, 1.42, 0.24], [0.8, 1.72, 0.24], [0.07], { sides: 7 });
  else shape.box(RUBBER, [-0.1, 0.75], [1.12, 1.22], [0.1, 0.17]);
}

// ---- buildings and things

function building(shape, { sizeM: [length, width, height] }) {
  shape.block(SIDE, upTo(length / 2), [0, height], width / 2);
  shape.block(SIDE_LIGHT, upTo(length / 2 - 0.3), [height, height + 0.3], width / 2 - 0.3);
}

/** A factory: its chimney, or its mast, makes the height that DCS gives; that of its roof is supposed. */
function works(shape, { sizeM: [length, width, height] }) {
  const roof = Math.min(height * 0.4, 12), half = Math.min(length, width) * 0.06;
  shape.block(SIDE, upTo(length / 2), [0, roof], width / 2);
  shape.block(SIDE_LIGHT, [-length / 2 + 0.3, length * 0.1], [roof, roof * 1.15], width / 2 - 0.3,
    { front: 1, back: 1, sides: width * 0.2 });
  shape.post(CONCRETE, length * 0.3, width * 0.25, [0, height], [half, half * 0.6]);
}

function container(shape, { sizeM: [length, width, height] }) {
  shape.block(SIDE, upTo(length / 2), [0.1, height], width / 2);
}

function tent(shape, { sizeM: [length, width, height] }) {
  shape.block(SIDE, upTo(length / 2), [0, height * 0.5], width / 2);
  shape.block(SIDE_LIGHT, upTo(length / 2 + 0.2), [height * 0.5, height], width / 2 + 0.2, { sides: width * 0.42 });
}

function cone(shape, { sizeM: [length, , height] }) {
  shape.block(RUBBER, upTo(length / 2), [0, 0.05], length / 2);
  shape.post(SAND, 0, 0, [0.05, height], [length * 0.36, length * 0.08], { sides: 8 });
  shape.post(WHITE, 0, 0, [height * 0.45, height * 0.62], [length * 0.27, length * 0.22], { sides: 8, open: true });
}

/** Steps on two wheels, that lean on an aircraft. */
function ladder(shape, { sizeM: [length, width, height] }) {
  for (const side of [width / 2, -width / 2]) {
    shape.bars(SAND, [-length / 2, 0, side], [length / 2, height, side], [0.05], { sides: 4 });
    shape.bars(SAND, [length * 0.4, 0, side], [length * 0.4, height * 0.9, side], [0.04], { sides: 4 });
  }
  for (const at of [0.2, 0.45, 0.7, 0.95]) {
    shape.block(METAL, upTo(0.14).map((value) => value + length * (at - 0.5)), [height * at - 0.05, height * at], width / 2);
  }
}

/** A cart with its motor and a mast that holds two lamps. */
function lamp(shape, { sizeM: [length, width, height] }) {
  shape.block(SAND, upTo(length * 0.4), [0.45, height * 0.5], width * 0.42);
  for (const ahead of [0.25, -0.25]) {
    shape.bars(RUBBER, [ahead * length, 0.28, width / 2 - 0.2], [ahead * length, 0.28, width / 2], [0.28], { sides: 8 });
  }
  shape.post(METAL, -length * 0.3, 0, [height * 0.5, height], [0.05, 0.05], { sides: 4 });
  shape.block(WHITE, upTo(0.1).map((value) => value - length * 0.3), [height * 0.92, height], width * 0.4);
}

function sock(shape, { sizeM: [length, , height] }) {
  shape.post(WHITE, 0, 0, [0, height], [0.09, 0.06], { sides: 6 });
  shape.bar(SAND, [0, height - 0.3, 0], [-length, height - 0.9, 0], [0.45, 0.2], { sides: 8, open: true });
}

function bunker(shape, { sizeM: [length, width, height] }) {
  shape.block(SAND, upTo(length / 2), [0, height], width / 2, { front: 0.5, back: 0.5, sides: 0.5 });
  shape.block(SIDE, upTo(length * 0.32), [height, height + 0.35], width * 0.32, { front: 0.2, back: 0.2, sides: 0.2 });
  shape.block(RUBBER, [length / 2 - 0.45, length / 2 - 0.1], [height * 0.5, height * 0.75], width * 0.3);
}

function reservoir(shape, { sizeM: [length, , height] }) {
  const radius = length / 2;
  shape.post(WHITE, 0, 0, [0, height], [radius], { sides: 18 });
  shape.post(SIDE, 0, 0, [height * 0.62, height * 0.8], [radius + 0.05], { sides: 18, open: true });
  shape.post(METAL, 0, 0, [height, height + 0.7], [radius, 0.2], { sides: 18 });
}

/** Things behind a bank of earth; what is taller than the bank is a mast. */
function dump(shape, { sizeM: [length, width, height] }) {
  const end = length / 2 - 0.6;
  shape.pair(SAND, upTo(length / 2), [0, 1.5], [width / 2 - 1.2, width / 2], { front: 0.4, back: 0.4, sides: 0.35 });
  for (const at of [end, -end]) shape.block(SAND, [at - 0.6, at + 0.6], [0, 1.5], width / 2, { front: 0.3, back: 0.3, sides: 0.4 });
  shape.block(SIDE, upTo(length * 0.33), [0, 1.5], width * 0.25);
  shape.block(SIDE_LIGHT, upTo(length * 0.34), [1.5, 1.7], width * 0.28);
  if (height > 3) shape.post(METAL, 0, 0, [1.7, height], [0.15, 0.08], { sides: 5 });
}

function pad(shape, { sizeM: [length, width] }) {
  shape.block(CONCRETE, upTo(length / 2), [0, 0.12], width / 2);
  shape.pair(WHITE, upTo(length * 0.2), [0.12, 0.16], [length * 0.16, length * 0.2]);
  shape.block(WHITE, upTo(length * 0.02), [0.12, 0.16], length * 0.16);
}

/** A tower of four legs: a relay, a water tower. */
function mast(shape, { sizeM: [length, width, height] }) {
  const foot = Math.min(length, width, height * 0.25) / 2;
  for (const ahead of [foot, -foot]) {
    shape.bars(METAL, [ahead, 0, foot], [ahead * 0.3, height * 0.82, foot * 0.3], [0.22, 0.14], { sides: 4 });
  }
  shape.block(SIDE, upTo(foot), [height * 0.82, height * 0.92], foot, { front: foot * 0.2, back: foot * 0.2, sides: foot * 0.2 });
  shape.post(METAL, 0, 0, [height * 0.92, height], [0.12, 0.06], { sides: 5 });
}

function ship(shape, { sizeM: [length, width, height] }) {
  const deck = height * 0.32, half = width / 2;
  shape.solid(SIDE_DARK, [[-length / 2, 0, -half], [length * 0.3, 0, -half], [length * 0.3, 0, half], [-length / 2, 0, half]],
    [[-length / 2, deck, -half], [length * 0.34, deck, -half], [length * 0.34, deck, half], [-length / 2, deck, half]]);
  shape.solid(SIDE_DARK, [[length * 0.3, 0, -half], [length * 0.46, 0, -0.2], [length * 0.46, 0, 0.2], [length * 0.3, 0, half]],
    [[length * 0.34, deck, -half], [length / 2, deck, -0.2], [length / 2, deck, 0.2], [length * 0.34, deck, half]]);
  shape.block(SIDE, [-length * 0.2, length * 0.15], [deck, height * 0.6], half * 0.7,
    { front: length * 0.03, back: length * 0.03, sides: 0.5 });
  shape.block(SIDE_LIGHT, [0, length * 0.1], [height * 0.6, height * 0.78], half * 0.5, { front: 1, back: 1, sides: 0.5 });
  shape.post(METAL, length * 0.03, 0, [height * 0.78, height], [0.4, 0.15], { sides: 6 });
}

/** A carrier: a deck wider than its hull from one end to the other, and an island on its right. */
function flatTop(shape, { sizeM: [length, width, height] }) {
  const deck = height * 0.34, half = width / 2, hull = half * 0.52, ahead = length / 2;
  shape.solid(SIDE_DARK, [[-ahead * 0.94, 0, -hull], [ahead * 0.7, 0, -hull], [ahead * 0.7, 0, hull], [-ahead * 0.94, 0, hull]],
    [[-ahead, deck, -hull], [ahead * 0.86, deck, -hull], [ahead * 0.86, deck, hull], [-ahead, deck, hull]]);
  shape.block(SIDE_DARK, [-ahead * 0.96, ahead * 0.35], [deck, deck * 1.08], half, { front: 0, back: 0, sides: 0 });
  shape.block(SIDE_DARK, [ahead * 0.3, ahead], [deck, deck * 1.08], hull * 1.15, { front: 0, back: 0, sides: 0 });
  shape.solid(SIDE, [[-length * 0.14, deck, half * 0.62], [length * 0.02, deck, half * 0.62], [length * 0.02, deck, half * 0.94],
    [-length * 0.14, deck, half * 0.94]], [[-length * 0.13, height * 0.74, half * 0.66], [0, height * 0.74, half * 0.66],
    [0, height * 0.74, half * 0.92], [-length * 0.13, height * 0.74, half * 0.92]]);
  shape.post(METAL, -length * 0.06, half * 0.78, [height * 0.74, height], [0.8, 0.3], { sides: 6 });
}

export const GROUND_MODELS = { tank, carrier, truck, car, howitzer, rockets, launcher, turret, tubes, radar, gun, tube, soldier, building,
  works, container, tent, cone, ladder, lamp, sock, bunker, reservoir, dump, pad, mast, ship, flatTop };
