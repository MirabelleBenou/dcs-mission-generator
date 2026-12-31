/**
 * Draws one picture at a time, when it is asked to. What it draws is given by parts, and kept: the device may take the context away and
 * give it back.
 */
import { BOARD_M, GROWN_PX, MOST_GROWTH } from './camera.js';
import { openGpu } from './gpu.js';
import { AROUND_M, TABLE_M } from './ground.js';
import {
  buildingBox, buildingPlaces, farCrown, groundMesh, isInSight, pins, square, tableMesh, tableSides, things, treeCrown, treePlaces,
  UNIT_ATTRIBUTES, treesByParts, unitPlaces,
} from './meshes.js';
import {
  BOARD_FRAGMENT, BOARD_VERTEX, GROUND_FRAGMENT, GROUND_VERTEX, KINDS, NOTHING_FRAGMENT, PIN_FRAGMENT, PIN_PARTS, PIN_VERTEX, SKY_FRAGMENT,
  SKY_VERTEX, THING_FRAGMENT, THING_VERTEX,
} from './shaders.js';
import { add, clamp, looking, multiply, parallel, times, unit } from './vectors.js';

const HALF_M = TABLE_M / 2, BOARD_DEEP_M = TABLE_M * 0.014;
const SUN = unit([-0.52, 0.62, -0.46]), FROM_SUN = times(SUN, -1);
const HAZE = [0.8, 0.82, 0.8];
const SHADOW_PX = 2048, OUTDOOR_SHADOW_M = 220;
const SHADOW_STEP = 1.35;                      // the fine shadow map is made again when the view is that much closer or further
const SAMPLERS = ['uPicture', 'uNearShadow', 'uFarShadow'];
const SIMPLE_M = 1500;                         // from there, a tree is a few pixels
const FAINT = 0.38;                            // a pin behind a wall or a crest
const PIN_CORNERS = 6;
const TREE_M = 30;                             // no tree is wider or higher
const NOTHING = { draw() {}, free() {} };

/**
 * @typedef {Object} Place   what does not move
 * @property {import('./ground.js').Ground} ground
 * @property {import('./buildings.js').Building[]} buildings
 * @property {HTMLCanvasElement} picture
 * @property {number[]} country   the colour of the ground around the table, until its picture comes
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
    this.ahead = null;
    this.programs = {
      sky: gpu.program(SKY_VERTEX, SKY_FRAGMENT),
      thing: gpu.program(THING_VERTEX, THING_FRAGMENT, SAMPLERS),
      ground: gpu.program(GROUND_VERTEX, GROUND_FRAGMENT, SAMPLERS),
      board: gpu.program(BOARD_VERTEX, BOARD_FRAGMENT, SAMPLERS),
      pin: gpu.program(PIN_VERTEX, PIN_FRAGMENT),
      thingDepth: gpu.program(THING_VERTEX, NOTHING_FRAGMENT),
      groundDepth: gpu.program(GROUND_VERTEX, NOTHING_FRAGMENT),
    };
    this.shadows = { near: gpu.depthMap(SHADOW_PX), still: gpu.depthMap(SHADOW_PX), far: gpu.depthMap(SHADOW_PX) };
    this.unitParts = new Map();
    if (given.place) this.setPlace(given.place);
    if (given.country) this.setCountry(given.country);
    if (given.trees) this.setTrees(given.trees);
    if (given.units) this.setUnits(given.units, given.colourOf);
    if (given.board) this.setBoard(given.board, given.colours);
  }

  // ---- what there is to draw

  /** Puts something in the place of what had this name; the shadow maps that show it are to be made again. */
  put(name, part, shadows = []) {
    [this.parts[name] ?? []].flat().forEach(old => old.free());
    this.parts[name] = part;
    for (const map of shadows) this.shadows[map].shown = null;
  }

  /** Many things of one shape, or nothing at all. */
  many(vertices, places, attributes) {
    return places.length ? this.gpu.mesh(things(vertices, places, attributes)) : NOTHING;
  }

  /** What draws a place: a name, how it is made, and the shadow maps that show it. @param {Place} place */
  partsOf({ ground, buildings, picture }) {
    const { gpu } = this, mesh = (grid, hidden) => {
      const { lists, indices } = groundMesh(grid, hidden);
      return gpu.mesh(lists, { indices });
    };
    const standing = onTable => this.many(buildingBox(), buildingPlaces(buildings.filter(building => building.onTable === onTable)));
    return [
      ['picture', () => gpu.picture(picture)],
      ['table', () => this.table(ground.table), ['still', 'far']],
      ['around', () => mesh(ground.around, (x, z) => ground.table.holds(x, z))],
      ['sides', () => gpu.mesh(tableSides(ground.table))],
      ['buildings', () => standing(true)],
      ['farBuildings', () => standing(false)],
    ];
  }

  /** The table: from close, what is in sight of it; from afar, all of it in less detail. */
  table(grid) {
    const { lists, indices, parts, far } = tableMesh(grid), whole = this.gpu.mesh(lists, { indices });
    return {
      parts,
      draw: (view, stretch, simple) => (simple ? whole.draw(...far)
        : parts.filter(({ box }) => isInSight(box, view, stretch)).forEach(({ from, count }) => whole.draw(from, count))),
      free: whole.free,
    };
  }

  /** The trees, by the parts of the table, with the simpler ones that are drawn from afar. */
  wood(trees) {
    const { ground } = this.given.place, all = this.many(farCrown(), treePlaces(trees, ground));
    const parts = treesByParts(trees, TABLE_M).map((some, i) => {
      const [west, east, low, high, north, south] = this.parts.table.parts[i].box;
      return { box: [west - TREE_M, east + TREE_M, low, high + TREE_M, north - TREE_M, south + TREE_M],
        mesh: this.many(treeCrown(), treePlaces(some, ground)) };
    });
    return {
      draw: (view, stretch, simple) => (simple ? all.draw()
        : parts.filter(({ box }) => isInSight(box, view, stretch)).forEach(({ mesh }) => mesh.draw())),
      free: () => [all, ...parts.map(({ mesh }) => mesh)].forEach(mesh => mesh.free()),
    };
  }

  /** Makes ahead what draws a place, piece by piece: putting it there is then the matter of one picture. */
  async prepare(place, breathe) {
    const ahead = { place, parts: {} };
    this.ahead = ahead;
    for (const [name, make] of this.partsOf(place)) {
      await breathe();
      if (this.lost || this.ahead !== ahead) return;             // the device took it back, or another place comes
      ahead.parts[name] = make();
    }
  }

  /** @param {Place} place */
  setPlace(place) {
    const { given, ahead } = this, made = ahead?.place === place ? ahead.parts : {};
    this.ahead = null;
    given.place = place;
    given.country = null;
    this.put('countryPicture', NOTHING);
    for (const [name, make, shadows] of this.partsOf(place)) this.put(name, made[name] ?? make(), shadows);
    if (!this.parts.frame) this.put('frame', this.gpu.mesh(square(BOARD_M)));
  }

  /** The map of the country around the table. @param {HTMLCanvasElement} picture */
  setCountry(picture) {
    this.given.country = picture;
    this.put('countryPicture', this.gpu.picture(picture));
  }

  setTrees(trees) {
    this.given.trees = trees;
    this.put('trees', this.wood(trees), ['still', 'far']);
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
   * @param {{ chosen: number, ring: number[], range: number[], rangeColour: number[], pixel: number,
   *   quick: boolean }} marks  `chosen`: the place of the
   *   chosen unit in the list, or -1; `ring`, `range`: x, z, radius, and 0 for none; `pixel`: how many of the canvas make one of the page;
   *   `quick`: less detail, for a slow device where something moves
   */
  draw(frame, marks) {
    if (this.lost) return;
    const { gpu, parts, programs, shadows, given } = this, { gl } = gpu, { width, height } = gl.canvas, { outdoors } = frame;
    gl.enable(gl.DEPTH_TEST);
    this.drawShadows(frame);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.drawSky(frame);
    parts.picture.sharpen(!marks.quick);                        // first: it takes the place of a texture
    gpu.bind([parts.picture.texture, shadows.near.texture, shadows.far.texture]);
    const light = { uView: frame.matrix, uStretch: frame.stretch, uNearSun: shadows.near.sun, uFarSun: shadows.far.sun, uSun: SUN,
      uEye: frame.eye, uHaze: HAZE, uOutdoors: outdoors, uHazeM: frame.hazeM, uQuick: marks.quick ? 1 : 0 };
    const simple = outdoors === 0 && frame.distanceM > SIMPLE_M;
    this.drawThings(programs.thing, { ...light, ...growthOf(frame) }, { far: outdoors > 0, simple });
    this.drawUnits(programs.thing);
    programs.ground.use(light, { uHalf: HALF_M, uPictured: 1, uChosen: marks.ring, uRange: marks.range, uRangeColour: marks.rangeColour,
      uAccent: given.colours.accent, uCountry: given.place.country });
    parts.table.draw(frame.matrix, frame.stretch, simple);
    if (outdoors > 0) {
      if (given.country) gpu.bind([parts.countryPicture.texture]);
      programs.ground.set({ uHalf: AROUND_M / 2, uPictured: given.country ? 1 : 0 });
      parts.around.draw();
    }
    if (outdoors < 0.98) this.drawBoard(light);
    this.drawPins(frame, marks);
    gl.bindVertexArray(null);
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
  drawThings(program, uniforms, { far, simple }) {
    const { parts, gpu: { gl } } = this;
    program.use(uniforms, { uKind: KINDS.building });
    gl.enable(gl.CULL_FACE);
    parts.buildings.draw();
    if (far) parts.farBuildings.draw();
    program.set({ uKind: KINDS.tree });
    parts.trees.draw(uniforms.uView, uniforms.uStretch, simple);
    gl.disable(gl.CULL_FACE);
  }

  drawUnits(program) {
    program.set({ uKind: KINDS.unit });
    for (const { part } of this.unitParts.values()) part.draw();
  }

  drawBoard(light) {
    const { parts, programs } = this;
    programs.board.use(light, { uDeep: BOARD_DEEP_M, uFrame: 0, uHalf: BOARD_M });
    parts.sides.draw();
    this.gpu.bind([parts.board.texture]);
    programs.board.set({ uFrame: 1 });
    parts.frame.draw();
  }

  /** A pin that something hides is drawn too, fainter. */
  drawPins(frame, { chosen, pixel }) {
    const { parts, programs, given, gpu: { gl } } = this;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    programs.pin.use(growthOf(frame), { uView: frame.matrix, uStretch: frame.stretch, uScreen: [gl.canvas.width, gl.canvas.height],
      uPixel: pixel, uChosenPin: chosen, uAccent: given.colours.accent });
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
    const relief = this.given.place.ground.reliefM * stretch, wide = Math.max(1, width / height * 0.8);
    const wanted = outside ? OUTDOOR_SHADOW_M : clamp(distanceM * 0.62 * wide, 60, HALF_M * 1.5);
    const half = SHADOW_STEP ** Math.ceil(Math.log(wanted) / Math.log(SHADOW_STEP)), grid = half * 0.2;
    // from a unit, the target is a direction: the shadows are for what is in front of it
    const middle = outside && distanceM < 101 ? add(eye, times([direction[0], 0, direction[2]], OUTDOOR_SHADOW_M * 0.77)) : target;
    const growthStep = outside ? 0 : Math.round(Math.log(distanceM) * 7), { still, near, far } = this.shadows;
    const around = { middle: middle.map(value => Math.round(value / grid) * grid), half, deep: half + relief + 300 };
    const simple = !outside && distanceM > SIMPLE_M;
    if (this.takeShadow(still, stretch, around, simple)) near.shown = null;
    this.addUnits(still, near, frame, growthStep);
    this.takeShadow(far, stretch, { middle: [0, relief / 2, 0], half: HALF_M * 1.5 + relief * 0.3, deep: HALF_M * 2 + relief + 300 }, true);
  }

  /** The shadows of what does not move. @returns {boolean}  were they made again? */
  takeShadow(map, stretch, { middle, half, deep }, simple) {
    const { programs, parts, gpu: { gl } } = this, now = [...middle, half, stretch].join();
    if (map.shown === now) return false;
    map.shown = now;
    const view = looking(middle, FROM_SUN), step = half / (SHADOW_PX / 2);
    for (const i of [12, 13]) view[i] = Math.round(view[i] / step) * step;      // the edges of the shadows do not tremble
    map.sun = multiply(parallel(half, deep), view);
    this.intoShadow(map, () => {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.drawThings(programs.thingDepth, { uView: map.sun, uStretch: stretch }, { far: false, simple });
      programs.groundDepth.use({ uView: map.sun, uStretch: stretch });
      parts.table.draw(map.sun, stretch, simple);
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
      programs.thingDepth.use({ uView: near.sun, uStretch: frame.stretch, ...growthOf(frame) });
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

const growthOf = frame => ({ uGrowthEye: frame.eye, uFocal: frame.focalPx, uGrown: GROWN_PX,
  uMostGrowth: frame.outdoors > 0.5 ? 1 : MOST_GROWTH });
