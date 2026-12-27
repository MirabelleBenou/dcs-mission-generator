/** The models of what flies. Each takes the brush and what unit_sizes.json and aircraft.json say. */
import { missile } from './models-ground.js';
import { GLASS, METAL, RUBBER, SIDE, SIDE_DARK, SIDE_LIGHT } from './shape.js';
import { RADIANS } from './vectors.js';

/** A plane; with engines under its wings, a transport. */
function plane(shape, { sizeM: [length, span, height], sweepDeg, fins, engines }) {
  const radius = length * 0.05, middle = engines ? radius * 1.6 : height * 0.4, sweep = Math.tan(sweepDeg * RADIANS);
  const wingUp = engines ? middle + radius * 0.8 : middle, back = (span / 2 - radius) * sweep;
  fuselage(shape, { length, radius, middle, engines });
  if (engines) pods(shape, { length, span, radius, wingUp, engines });
  else jets(shape, { length, span, radius, middle, back });
  shape.wings(SIDE, [[length * 0.12, radius * 0.5], [length * 0.12 - back, span / 2], [length * 0.05 - back, span / 2],
    [-length * (engines ? 0.06 : 0.2), radius * 0.5]], wingUp, 0.18);
  const tail = [[-length * 0.3, radius], [-length * 0.3 - span * 0.17 * sweep, span * 0.27],
    [-length * 0.36 - span * 0.17 * sweep, span * 0.27], [-length * 0.46, radius]];
  shape.wings(SIDE, engines ? tail.map(([ahead, right]) => [ahead - length * 0.06, right * 0.6]) : tail, wingUp, 0.14);
  for (const side of fins > 1 ? [1, -1] : [0]) {
    const right = side * radius * 1.5;
    shape.box(SIDE_LIGHT, [-length * 0.45, -length * 0.26], [middle + radius * 0.5, height], [right - 0.08, right + 0.08],
      { front: length * 0.15, back: -length * 0.05 });
  }
  shape.post(RUBBER, length * 0.26, 0, [0, middle], [0.16, 0.1], { sides: 6 });
  shape.bars(RUBBER, [-length * 0.1, 0, span * 0.12], [-length * 0.1, middle, span * 0.12], [0.16, 0.1], { sides: 6 });
}

function fuselage(shape, { length, radius, middle, engines }) {
  const nose = middle - radius * 0.15, thin = engines ? 0.62 : 0.42;
  shape.bar(SIDE, [length * 0.2, middle, 0], [-length * 0.44, middle + (engines ? radius * 0.5 : 0), 0],
    [radius, radius * (engines ? 0.4 : 0.9)]);
  shape.bar(SIDE, [length * 0.2, middle, 0], [length * 0.42, nose, 0], [radius, radius * thin]);
  shape.bar(SIDE_LIGHT, [length * 0.42, nose, 0], [length * 0.5, nose, 0], [radius * thin, 0.02]);
  if (engines) {
    shape.block(GLASS, [length * 0.33, length * 0.4], [middle + radius * 0.4, middle + radius * 0.9], radius * 0.5,
      { front: length * 0.02, back: length * 0.03, sides: radius * 0.18 });
  } else {
    shape.block(GLASS, [length * 0.1, length * 0.3], [middle + radius * 0.7, middle + radius * 1.5], radius * 0.5,
      { front: length * 0.1, back: length * 0.03, sides: radius * 0.18 });
  }
}

function pods(shape, { length, span, radius, wingUp, engines }) {
  for (let i = 1; i <= engines / 2; i++) {
    shape.bars(METAL, [length * 0.14, wingUp - radius * 0.2, span * 0.14 * i], [-0.02 * length, wingUp - radius * 0.2, span * 0.14 * i],
      [radius * 0.4, radius * 0.33]);
  }
}

function jets(shape, { length, span, radius, middle, back }) {
  shape.bar(RUBBER, [-length * 0.44, middle, 0], [-length * 0.48, middle, 0], [radius * 0.9, radius * 0.7]);
  shape.pair(SIDE_DARK, [-length * 0.3, length * 0.14], [middle - radius, middle + radius * 0.55], [radius * 0.7, radius * 1.65],
    { front: 0.4 });
  shape.raised(0, middle - 0.45, 0, () => {
    for (const side of [1, -1]) missile(shape, -length * 0.06 - back / 2, side * span * 0.28, 2.9, 0.18);
  });
}

function helicopter(shape, { sizeM: [, rotor, height], bodyM: length, stubWings, blades }) {
  const half = length * 0.066, hub = length * 0.06;
  const [floor, middle, roof, top] = [0.17, 0.36, 0.62, 0.93].map(share => share * height);
  shape.block(SIDE, [-hub, length * 0.3], [floor, roof], half, { front: length * 0.04, back: length * 0.05, sides: half * 0.35 });
  shape.block(SIDE, [length * 0.28, length * 0.42], [floor, roof * 0.78], half * 0.8, { front: length * 0.07, sides: half * 0.3 });
  shape.block(GLASS, [length * 0.25, length * 0.4], [middle, roof * 0.96], half * 0.72, { front: length * 0.075, sides: half * 0.25 });
  shape.block(SIDE_DARK, [-length * 0.07, length * 0.17], [roof * 0.92, height * 0.84], half * 0.6,
    { front: length * 0.05, back: length * 0.03, sides: half * 0.2 });
  tailBoom(shape, { length, height, half });
  if (stubWings) {
    const tip = half * 3.4;
    shape.wings(SIDE, [[length * 0.1, half], [length * 0.05, tip], [-length * 0.02, tip], [-length * 0.03, half]], middle, 0.14);
    shape.bars(METAL, [length * 0.11, middle - 0.3, half * 2.4], [-length * 0.05, middle - 0.3, half * 2.4], [0.26], { sides: 8 });
  }
  if (blades > 3) landingGear(shape, { length, floor, half });
  else skids(shape, { length, floor, half });
  shape.post(RUBBER, hub, 0, [height * 0.8, top + 0.1], [0.22, 0.18], { sides: 8 });
  for (let i = 0; i < blades; i++) {
    const angle = i / blades * 2 * Math.PI + 0.35;
    const tip = [hub + Math.cos(angle) * rotor / 2, top - 0.18, Math.sin(angle) * rotor / 2];
    shape.bar(RUBBER, [hub, top, 0], tip, [0.22, 0.18], { sides: 4 });
  }
}

function tailBoom(shape, { length, height, half }) {
  shape.bar(SIDE, [-length * 0.04, height * 0.46, 0], [-length * 0.5, height * 0.6, 0], [half * 0.72, half * 0.24], { sides: 8 });
  shape.block(SIDE, [-length * 0.52, -length * 0.42], [height * 0.55, height], 0.1, { front: length * 0.08, back: -length * 0.05 });
  shape.block(SIDE, [-length * 0.45, -length * 0.38], [height * 0.56, height * 0.6], half * 1.7);
  for (const side of [1, -1]) {
    shape.raised(-length * 0.545, height * 0.97, side * 45 + 20,
      () => shape.bar(RUBBER, [-length * 0.105, 0, 0.3], [length * 0.105, 0, 0.3], [0.09], { sides: 4 }));
  }
}

function landingGear(shape, { length, floor, half }) {
  shape.bars(RUBBER, [-0.4, 0.38, half * 1.2], [-0.4, 0.38, half * 1.5], [0.38], { sides: 8 });
  shape.bars(METAL, [-0.4, 0.4, half * 1.3], [-0.4, floor + 0.3, half * 0.7], [0.08], { sides: 4 });
  shape.post(RUBBER, length * 0.26, 0, [0, floor + 0.2], [0.3, 0.1], { sides: 6 });
}

function skids(shape, { length, floor, half }) {
  shape.bars(RUBBER, [-length * 0.05, 0.08, half * 1.2], [length * 0.28, 0.08, half * 1.2], [0.08], { sides: 5 });
  for (const place of [0.04, 0.2]) {
    shape.bars(RUBBER, [length * place, 0.08, half * 1.2], [length * place, floor + 0.2, half * 0.7], [0.05], { sides: 4 });
  }
}

export const AIR_MODELS = { plane, helicopter };
