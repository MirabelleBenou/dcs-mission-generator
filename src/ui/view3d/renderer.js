/**
 * Draws one picture at a time, when it is asked to. What it draws is given by parts, and kept: the device may take the context away and
 * give it back.
 */
import { BOARD_M, GROWN_PX, MOST_GROWTH } from './camera.js';
import { openGpu } from './gpu.js';
import { AROUND_M, PIECE_M, TABLE_M, touches } from './ground.js';
import {
  UNIT_ATTRIBUTES, buildingBox, buildingPlaces, countryMesh, farCrown, isInSight, pieceMesh, pins, sideIndices, sideLists, sideNumbers,
  square, things, treeCrown, treePlaces, unitPlaces, pylonPlaces, pylonShape, wirePlaces, wireShape,
} from './meshes.js';
import { SHEET_M } from './picture.js';
import {
  BOARD_FRAGMENT, BOARD_VERTEX, CUT_GROUND_FRAGMENT, GROUND_FRAGMENT, GROUND_VERTEX, KINDS, NOTHING_FRAGMENT, PIN_FRAGMENT, PIN_PARTS,
  PIN_VERTEX, SKY_FRAGMENT, SKY_VERTEX, THING_FRAGMENT, THING_VERTEX,
} from './shaders.js';
import { add, clamp, looking, mix, multiply, parallel, times, unit } from './vectors.js';

const HALF_M = TABLE_M / 2, BOARD_DEEP_M = TABLE_M * 0.014;
const SUN = unit([-0.52, 0.62, -0.46]), FROM_SUN = times(SUN, -1);
const HAZE = [0.8, 0.82, 0.8];
const SHADOW_PX = 2048, OUTDOOR_SHADOW_M = 220;
const SHADOW_STEP = 1.35;                      // the fine shadow map is made again when the view is that much closer or further
const SAMPLERS = ['uPicture', 'uNearShadow', 'uFarShadow'];
const SIMPLE_M = 1500;                         // from there, a tree is a few pixels
const FAINT = 0.38;                            // a pin behind a wall or a crest
const PIN_CORNERS = 6;
const DEEPEST_M = 9000;                        // no height of the ground is further from that of the first table
const HIGH_M = 60;                             // no tree and no building goes that far over the ground of its piece, or beside it
const UNCUT_M = 1e7;                           // from a unit, there is no table: the ground goes on
const FAR_STEP_M = 250, FAR_HALF_M = HALF_M * 1.62;       // the wide shadow map follows the table in steps, and covers it between two
const RANGE_STEP_M = 50;
const FLOOR_M = 400;                           // over that much way, the board comes up again under the table
const NOTHING = { draw() {}, free() {}, rewrite() {} };

/**
 * @typedef {Object} Place   what does not move, but for its pieces
 * @property {import('./ground.js').Ground} ground
 * @property {number[]} country   the colour of the ground where there is no picture
 */

/** @param {HTMLCanvasElement} canvas @param {() => void} onReturn  the context is back: a picture is needed */
export function createRenderer(canvas, onReturn) {
  const gpu = openGpu(canvas);
  if (!gpu) return null;
  const renderer = new Renderer(gpu);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    renderer.lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (renderer.disposed) return;
    renderer.start();
    onReturn();
  });
  return renderer;
}

class Renderer {
  constructor(gpu) {
    Object.assign(this, { gpu, given: {}, lost: false, disposed: false });
    this.start();
  }

  /** Makes everything that the context holds, from what was given. */
  start() {
    const { gpu, given } = this;
    this.lost = false;
    this.parts = {};
    this.ahead = new WeakMap();
    this.programs = {
      sky: gpu.program(SKY_VERTEX, SKY_FRAGMENT),
      thing: gpu.program(THING_VERTEX, THING_FRAGMENT, SAMPLERS),
      ground: gpu.program(GROUND_VERTEX, GROUND_FRAGMENT, SAMPLERS),
      board: gpu.program(BOARD_VERTEX, BOARD_FRAGMENT, SAMPLERS),
      pin: gpu.program(PIN_VERTEX, PIN_FRAGMENT),
      thingDepth: gpu.program(THING_VERTEX, NOTHING_FRAGMENT),
      groundDepth: gpu.program(GROUND_VERTEX, NOTHING_FRAGMENT),
    };
    this.programs.cutGround = gpu.program(GROUND_VERTEX, CUT_GROUND_FRAGMENT, SAMPLERS);
    this.shadows = { near: gpu.depthMap(SHADOW_PX), still: gpu.depthMap(SHADOW_PX), far: gpu.depthMap(SHADOW_PX) };
    this.unitParts = new Map();
    this.pieces = new Map();
    this.floor = null;
    if (given.place) this.setPlace(given.place);
    for (const piece of given.pieces?.values() ?? []) this.addPiece(piece);
    if (given.country) this.setCountry(given.country);
    if (given.units) this.setUnits(given.units, given.colourOf);
    if (given.board) this.setBoard(given.board, given.colours);
  }

  // ---- what there is to draw

  /** Puts something in the place of what had this name. */
  put(name, part) {
    this.parts[name]?.free();
    this.parts[name] = part;
  }

  /** Many things of one shape, or nothing at all. */
  many(vertices, places, attributes) {
    return places.length ? this.gpu.mesh(things(vertices, places, attributes)) : NOTHING;
  }

  /** @param {Place} place  without any piece yet */
  setPlace(place) {
    const { gpu, given } = this;
    Object.assign(given, { place, country: null });
    if (this.pieces.size) [...this.pieces.keys()].forEach(key => this.dropPiece({ key }));
    given.pieces ??= new Map();
    this.put('countryPicture', NOTHING);
    this.put('farBuildings', NOTHING);
    this.put('farLines', NOTHING);
    this.setAround();
    this.put('sides', gpu.mesh(sideLists(sideNumbers(place.ground)), { indices: sideIndices() }));
    this.floor = null;
    if (!this.parts.frame) this.put('frame', gpu.mesh(square(BOARD_M)));
  }

  /** The country around the table is another one. */
  setAround() {
    const { lists, indices, squares } = countryMesh(this.given.place.ground.around);
    this.put('around', this.gpu.mesh(lists, { indices }));
    this.squares = squares;
    this.given.country = null;
    this.put('countryPicture', NOTHING);
  }

  /** How each part of a piece is made. @param {import('./place.js').PieceOfPlace} piece */
  makersOf({ grid, picture, buildings, trees, lines }) {
    const { gpu } = this;
    return [
      ['picture', () => gpu.picture(picture)],
      ['ground', () => {
        const { lists, indices, ...about } = pieceMesh(grid);
        return Object.assign(gpu.mesh(lists, { indices }), about);
      }],
      ['buildings', () => this.many(buildingBox(), buildingPlaces(buildings))],
      ['trees', () => this.wood(trees, grid)],
      ['lines', () => this.strung(lines)],
    ];
  }

  /** Power lines, and the pylons that are known. @param {ReturnType<import('./wires.js').linesAround>} lines */
  strung({ wires, pylons }) {
    const meshes = [this.many(wireShape(), wirePlaces(wires)), this.many(pylonShape(), pylonPlaces(pylons))];
    return { draw: () => meshes.forEach(mesh => mesh.draw()), free: () => meshes.forEach(mesh => mesh.free()) };
  }

  /** The trees of a piece, with the simpler ones that are drawn from afar. */
  wood(trees, grid) {
    const places = treePlaces(trees, (x, z) => grid.at(x, z));
    const [close, far] = [treeCrown(), farCrown()].map(crown => this.many(crown, places));
    return { draw: simple => (simple ? far : close).draw(), free: () => [close, far].forEach(mesh => mesh.free()) };
  }

  /** Makes ahead what draws a piece, part by part: putting it there is then the matter of one picture. */
  async prepare(piece, breathe) {
    const parts = {}, { ahead } = this;
    for (const [name, make] of this.makersOf(piece)) {
      if (this.lost) return;                                     // the device took it back
      parts[name] = make();
      await breathe();
    }
    ahead.set(piece, parts);
  }

  /** @param {import('./place.js').PieceOfPlace} piece */
  addPiece(piece) {
    const { key, x, z } = piece, make = () => Object.fromEntries(this.makersOf(piece).map(([name, part]) => [name, part()]));
    const parts = this.ahead.get(piece) ?? make();
    const [west, east, low, high, north, south] = parts.ground.box;
    this.ahead.delete(piece);
    this.given.pieces.set(key, piece);
    this.pieces.set(key, { x, z, parts,
      box: [west - HIGH_M, east + HIGH_M, low - HIGH_M, high + HIGH_M, north - HIGH_M, south + HIGH_M] });
    this.forgetShadows(piece);
  }

  dropPiece({ key }) {
    Object.values(this.pieces.get(key)?.parts ?? {}).forEach(part => part.free());
    this.pieces.delete(key);
    this.given.pieces.delete(key);
  }

  /** A unit stands in a wood, or has left it. @param {import('./trees.js').Tree[]} trees */
  setTrees({ key }, trees) {
    const { given, pieces } = this, piece = { ...given.pieces.get(key), trees }, { parts } = pieces.get(key);
    given.pieces.set(key, piece);
    parts.trees.free();
    parts.trees = this.wood(trees, piece.grid);
    this.forgetShadows(piece);
  }

  /** The shadow maps that show a piece are made again. */
  forgetShadows(piece) {
    for (const map of [this.shadows.still, this.shadows.far]) if (map.over && touches(piece, map.over, map.over.halfM)) map.shown = null;
  }

  /** The country around the table, for whoever looks from a unit: its map, and its buildings. */
  setCountry(country) {
    this.given.country = country;
    this.put('countryPicture', country.picture ? this.gpu.picture(country.picture) : NOTHING);
    this.put('farBuildings', this.many(buildingBox(), buildingPlaces(country.buildings)));
    this.put('farLines', this.strung(country.lines));
  }

  /** Only those that are not the same as before are given to the card. @param {import('./units.js').ViewUnit[]} units
   *  @param {(side: string) => number[]} colourOf */
  setUnits(units, colourOf) {
    const { gpu, given } = this, { ground } = given.place;
    Object.assign(given, { units, colourOf });
    const before = this.unitParts, now = new Map();
    for (const shape of new Set(units.map(one => one.shape))) {
      const mine = units.filter(one => one.shape === shape), old = before.get(shape);
      const isSame = old?.ground === ground && old.units.length === mine.length && old.units.every((one, i) => one === mine[i]);
      now.set(shape, isSame ? old : { units: mine, ground,
        part: this.many(shape.vertices, unitPlaces(mine, ground, colourOf), UNIT_ATTRIBUTES) });
    }
    for (const [shape, old] of before) if (now.get(shape) !== old) old.part.free();
    this.unitParts = now;
    this.shadows.near.shown = null;
    this.put('pins', units.length ? gpu.mesh(pins(units, colourOf), { corners: PIN_CORNERS }) : NOTHING);
  }

  /** The frame around the table, and the colours of the theme. @param {{ surface: number[], accent: number[] }} colours */
  setBoard(canvas, colours) {
    Object.assign(this.given, { board: canvas, colours });
    this.put('board', this.gpu.picture(canvas));
  }

  // ---- a picture

  /**
   * @param {import('./camera.js').Frame} frame
   * @param {{ chosen: number, ring: number[], range: number[], rangeColour: number[], size: number[], pixel: number,
   *   quick: boolean }} marks  `chosen`: the place of the
   *   chosen unit in the list, or -1; `ring`, `range`: x, z, radius, and 0 for none; `size`: of the corner of the canvas that is drawn;
   *   `pixel`: how many of its pixels make one of the page;
   *   `quick`: less detail, for a slow device where something moves
   */
  draw(frame, marks) {
    if (this.lost) return;
    const { gpu, parts, programs, shadows, given } = this, { gl } = gpu, [width, height] = marks.size, { outdoors } = frame;
    gl.enable(gl.DEPTH_TEST);
    this.drawShadows(frame);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.drawSky(frame);
    const uTable = outdoors > 0 ? [0, 0, UNCUT_M] : [...frame.table, HALF_M], simple = outdoors === 0 && frame.distanceM > SIMPLE_M;
    const seen = [...this.pieces.values()].filter(piece => isOnTable(piece, uTable) && isInSight(piece.box, frame.matrix, frame.stretch));
    seen.forEach(({ parts: { picture } }) => picture.sharpen(!marks.quick));          // first: it takes the place of a texture
    gpu.bind([null, shadows.near.texture, shadows.far.texture]);
    const light = { uView: frame.matrix, uStretch: frame.stretch, uNearSun: shadows.near.sun, uFarSun: shadows.far.sun, uSun: SUN,
      uEye: frame.eye, uHaze: HAZE, uOutdoors: outdoors, uHazeM: frame.hazeM, uQuick: marks.quick ? 1 : 0, uTable };
    this.drawThings(programs.thing, { ...light, ...growthOf(frame) }, seen, { far: outdoors > 0, simple });
    this.drawUnits(programs.thing);
    this.drawGround(frame, { ...light, uChosen: marks.ring, uRange: marks.range, uRangeColour: marks.rangeColour,
      uAccent: given.colours.accent, uCountry: given.place.country }, seen, simple);
    if (outdoors < 0.98) this.drawBoard(frame, light);
    this.drawPins(frame, marks, uTable);
    gl.bindVertexArray(null);
  }

  /** The pieces, and the country where none has come: only what the edge of the table goes through is cut. */
  drawGround({ matrix, stretch }, uniforms, seen, simple) {
    const { gpu, parts, programs, given } = this, { uTable } = uniforms, { ground } = given.place, half = PIECE_M / 2;
    const isWhole = one => touches(one, tableOf(uTable), uTable[2] - half + 1e-3);
    const boxOf = ({ x, z }) => [x - half, x + half, -DEEPEST_M, DEEPEST_M, z - half, z + half];
    const bare = this.squares.filter(one => !ground.pieceAt(one.x, one.z) && isOnTable(one, uTable)
      && isInSight(boxOf(one), matrix, stretch));
    for (const [program, isMine] of [[programs.ground, isWhole], [programs.cutGround, one => !isWhole(one)]]) {
      const mine = seen.filter(isMine), rest = bare.filter(isMine);
      if (!mine.length && !rest.length) continue;
      program.use(uniforms, { uHalf: SHEET_M / 2, uPictured: 1 });
      for (const { x, z, parts: { picture, ground: mesh } } of mine) {
        gpu.bind([picture.texture]);
        program.set({ uMiddle: [x, z] });
        mesh.draw(...(simple ? mesh.far : mesh.close));
      }
      if (!rest.length) continue;
      if (given.country?.picture) gpu.bind([parts.countryPicture.texture]);
      program.set({ uMiddle: [ground.around.x, ground.around.z], uHalf: AROUND_M / 2, uPictured: given.country?.picture ? 1 : 0 });
      for (const { from, count } of runsOf(rest)) parts.around.draw(from, count);
    }
  }

  drawSky(frame) {
    const { gl } = this.gpu, [x, y, z] = frame.direction;
    gl.disable(gl.DEPTH_TEST);
    this.programs.sky.use({ uSurface: this.given.colours.surface, uHaze: HAZE, uOutdoors: frame.outdoors, uTangent: frame.tangent,
      uHorizon: -y / Math.hypot(x, z, 0.01) / frame.tangent });
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
  }

  /** The buildings and the trees: what is closed shows its outside only. @param {{ far: boolean, simple: boolean }} how */
  drawThings(program, uniforms, pieces, { far, simple }) {
    const { parts, gpu: { gl } } = this;
    program.use(uniforms, { uKind: KINDS.building });
    gl.enable(gl.CULL_FACE);
    pieces.forEach(({ parts: { buildings, lines } }) => [buildings, lines].forEach(part => part.draw()));
    if (far) [parts.farBuildings, parts.farLines].forEach(part => part.draw());
    program.set({ uKind: KINDS.tree });
    pieces.forEach(piece => piece.parts.trees.draw(simple));
    gl.disable(gl.CULL_FACE);
  }

  drawUnits(program) {
    program.set({ uKind: KINDS.unit });
    for (const { part } of this.unitParts.values()) part.draw();
  }

  /** The board follows the lowest point of the table down at once, and comes up again little by little: nothing jumps. */
  drawBoard({ table, stretch }, light) {
    const { parts, programs, given: { place: { ground } } } = this, { floor } = this, [low] = ground.range, shown = table.join();
    if (floor?.table !== shown || floor.low !== low) {
      const gone = floor ? Math.hypot(table[0] - floor.x, table[1] - floor.z) : Infinity;
      const y = Math.min(low, floor ? mix(low, floor.y, Math.exp(-gone / FLOOR_M)) : low);
      this.floor = { table: shown, low, x: table[0], z: table[1], y };
      this.sides = sideNumbers(ground, this.sides);
      parts.sides.rewrite(this.sides);
    }
    programs.board.use(light, { uTable: [...table, HALF_M], uFloor: this.floor.y * stretch - BOARD_DEEP_M, uFrame: 0, uHalf: BOARD_M });
    parts.sides.draw();
    this.gpu.bind([parts.board.texture]);
    programs.board.set({ uFrame: 1 });
    parts.frame.draw();
  }

  /** A pin that something hides is drawn too, fainter. */
  drawPins(frame, { chosen, pixel, size }, uTable) {
    const { parts, programs, given, gpu: { gl } } = this;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    programs.pin.use(growthOf(frame), { uView: frame.matrix, uStretch: frame.stretch, uScreen: size,
      uPixel: pixel, uChosenPin: chosen, uAccent: given.colours.accent, uTable });
    for (const [order, uFaint] of [[gl.GREATER, FAINT], [gl.LEQUAL, 1]]) {
      gl.depthFunc(order);
      for (const uPart of [PIN_PARTS.plumb, PIN_PARTS.stem, PIN_PARTS.head]) {
        programs.pin.set({ uPart, uFaint });
        parts.pins.draw();
      }
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // ---- shadows

  /** One map follows the eye, the other holds the table. Each is made again only when what it shows changes. */
  drawShadows(frame) {
    const { outdoors, stretch, eye, direction, target, distanceM, width, height } = frame, outside = outdoors > 0.5;
    const wide = Math.max(1, width / height * 0.8), [low, high] = this.given.place.ground.range;
    const [under, over] = [Math.floor(low / RANGE_STEP_M), Math.ceil(high / RANGE_STEP_M)].map(steps => steps * RANGE_STEP_M * stretch);
    const relief = over - under;
    const wanted = outside ? OUTDOOR_SHADOW_M : clamp(distanceM * 0.62 * wide, 60, HALF_M * 1.5);
    const half = SHADOW_STEP ** Math.ceil(Math.log(wanted) / Math.log(SHADOW_STEP)), grid = half * 0.2;
    // from a unit, the target is a direction: the shadows are for what is in front of it
    const middle = outside && distanceM < 101 ? add(eye, times([direction[0], 0, direction[2]], OUTDOOR_SHADOW_M * 0.77)) : target;
    const growthStep = outside ? 0 : Math.round(Math.log(distanceM) * 7), { still, near, far } = this.shadows;
    const around = { middle: middle.map(value => Math.round(value / grid) * grid), half, deep: half + relief + 300 };
    const simple = !outside && distanceM > SIMPLE_M;
    if (this.takeShadow(still, stretch, around, simple)) near.shown = null;
    this.addUnits(still, near, frame, growthStep);
    const [x, z] = frame.table.map(value => Math.round(value / FAR_STEP_M) * FAR_STEP_M);
    const whole = { middle: [x, (under + over) / 2, z], half: FAR_HALF_M + relief * 0.3, deep: HALF_M * 2 + relief + 300 };
    this.takeShadow(far, stretch, whole, true);
  }

  /** The shadows of what does not move. @returns {boolean}  were they made again? */
  takeShadow(map, stretch, { middle, half, deep }, simple) {
    const { programs, gpu: { gl } } = this, now = [...middle, half, stretch].join();
    if (map.shown === now) return false;
    Object.assign(map, { shown: now, over: { x: middle[0], z: middle[2], halfM: half * 1.5 + PIECE_M / 2 } });
    const view = looking(middle, FROM_SUN), step = half / (SHADOW_PX / 2);
    for (const i of [12, 13]) view[i] = Math.round(view[i] / step) * step;      // the edges of the shadows do not tremble
    map.sun = multiply(parallel(half, deep), view);
    this.intoShadow(map, () => {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const seen = [...this.pieces.values()].filter(({ box }) => isInSight(box, map.sun, stretch));
      this.drawThings(programs.thingDepth, { uView: map.sun, uStretch: stretch, uTable: [0, 0, UNCUT_M] }, seen, { far: false, simple });
      programs.groundDepth.use({ uView: map.sun, uStretch: stretch });
      for (const { parts: { ground } } of seen) ground.draw(...(simple ? ground.far : ground.close));
    });
    return true;
  }

  /** The units over it, in a map of their own: while one of them moves, the rest is copied and not made again. */
  addUnits(still, near, frame, growthStep) {
    if (near.shown === growthStep) return;
    const { programs, gpu: { gl } } = this, corners = [0, 0, SHADOW_PX, SHADOW_PX];
    Object.assign(near, { shown: growthStep, sun: still.sun });
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, still.frame);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, near.frame);
    gl.blitFramebuffer(...corners, ...corners, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    this.intoShadow(near, () => {
      programs.thingDepth.use({ uView: near.sun, uStretch: frame.stretch, uTable: [0, 0, UNCUT_M], ...growthOf(frame) });
      this.drawUnits(programs.thingDepth);
    });
  }

  intoShadow({ frame }, draw) {
    const { gl } = this.gpu;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, SHADOW_PX, SHADOW_PX);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 5);
    draw();
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  dispose() {
    this.lost = this.disposed = true;
    this.gpu.dispose();
    this.given = this.parts = {};
  }
}

const tableOf = ([x, z]) => ({ x, z });
const isOnTable = (one, uTable) => touches(one, tableOf(uTable), uTable[2] + PIECE_M / 2 - 1e-3);

/** Squares that follow one another are drawn together. */
function runsOf(squares) {
  const runs = [];
  for (const { from, count } of squares) {
    const last = runs.at(-1);
    if (last && last.from + last.count === from) last.count += count;
    else runs.push({ from, count });
  }
  return runs;
}

const growthOf = frame => ({ uGrowthEye: frame.eye, uFocal: frame.focalPx, uGrown: GROWN_PX,
  uMostGrowth: frame.outdoors > 0.5 ? 1 : MOST_GROWTH });
