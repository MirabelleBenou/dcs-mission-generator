/**
 * Draws one picture at a time, when it is asked to. What it draws is given by parts, and kept: the device may take the context away and
 * give it back.
 */
import { BOARD_M, GROWN_PX, MOST_GROWTH } from './camera.js';
import { openGpu } from './gpu.js';
import { AROUND_M, TABLE_M } from './ground.js';
import {
  buildingBox, buildingPlaces, groundMesh, pins, square, tableSides, things, treeCrown, treePlaces, unitPlaces,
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
const FAINT = 0.38;                            // a pin behind a wall or a crest
const PIN_CORNERS = 6;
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
    this.programs = {
      sky: gpu.program(SKY_VERTEX, SKY_FRAGMENT),
      thing: gpu.program(THING_VERTEX, THING_FRAGMENT, SAMPLERS),
      ground: gpu.program(GROUND_VERTEX, GROUND_FRAGMENT, SAMPLERS),
      board: gpu.program(BOARD_VERTEX, BOARD_FRAGMENT, SAMPLERS),
      pin: gpu.program(PIN_VERTEX, PIN_FRAGMENT),
      thingDepth: gpu.program(THING_VERTEX, NOTHING_FRAGMENT),
      groundDepth: gpu.program(GROUND_VERTEX, NOTHING_FRAGMENT),
    };
    this.shadows = { near: gpu.depthMap(SHADOW_PX), far: gpu.depthMap(SHADOW_PX) };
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
  many(vertices, places) {
    return places.length ? this.gpu.mesh(things(vertices, places)) : NOTHING;
  }

  /** @param {Place} place */
  setPlace(place) {
    const { gpu, given } = this, { ground, buildings, picture } = place;
    given.place = place;
    given.country = null;
    this.put('countryPicture', NOTHING);
    const table = groundMesh(ground.table), around = groundMesh(ground.around, (x, z) => ground.table.holds(x, z));
    this.put('table', gpu.mesh(table.lists, table), ['near', 'far']);
    this.put('around', gpu.mesh(around.lists, around));
    this.put('sides', gpu.mesh(tableSides(ground.table)));
    this.put('frame', gpu.mesh(square(BOARD_M)));
    this.put('picture', gpu.picture(picture));
    for (const [name, onTable] of [['buildings', true], ['farBuildings', false]]) {
      const some = buildings.filter(building => building.onTable === onTable);
      this.put(name, this.many(buildingBox(), buildingPlaces(some)));
    }
  }

  /** The map of the country around the table. @param {HTMLCanvasElement} picture */
  setCountry(picture) {
    this.given.country = picture;
    this.put('countryPicture', this.gpu.picture(picture));
  }

  setTrees(trees) {
    this.given.trees = trees;
    this.put('trees', this.many(treeCrown(), treePlaces(trees, this.given.place.ground)), ['near', 'far']);
  }

  /** @param {import('./units.js').ViewUnit[]} units @param {(side: string) => number[]} colourOf */
  setUnits(units, colourOf) {
    const { gpu, given } = this, { ground } = given.place;
    Object.assign(given, { units, colourOf });
    this.put('units', [...new Set(units.map(({ shape }) => shape))].map(shape => this.many(shape.vertices,
      unitPlaces(units.filter(one => one.shape === shape), ground, colourOf))), ['near']);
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
   * @param {{ chosen: number, ring: number[], range: number[], rangeColour: number[], pixel: number }} marks  `chosen`: the place of the
   *   chosen unit in the list, or -1; `ring`, `range`: x, z, radius, and 0 for none; `pixel`: how many of the canvas make one of the page
   */
  draw(frame, marks) {
    if (this.lost) return;
    const { gpu, parts, programs, shadows, given } = this, { gl } = gpu, { width, height } = gl.canvas, { outdoors } = frame;
    gl.enable(gl.DEPTH_TEST);
    this.drawShadows(frame);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.drawSky(frame);
    gpu.bind([parts.picture.texture, shadows.near.texture, shadows.far.texture]);
    const light = { uView: frame.matrix, uStretch: frame.stretch, uNearSun: shadows.near.sun, uFarSun: shadows.far.sun, uSun: SUN,
      uEye: frame.eye, uHaze: HAZE, uOutdoors: outdoors, uHazeM: frame.hazeM };
    this.drawThings(programs.thing, { ...light, ...growthOf(frame) }, { units: true, far: outdoors > 0 });
    programs.ground.use(light, { uHalf: HALF_M, uPictured: 1, uChosen: marks.ring, uRange: marks.range, uRangeColour: marks.rangeColour,
      uAccent: given.colours.accent, uCountry: given.place.country });
    parts.table.draw();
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

  /** The buildings, the trees, the units: what is closed shows its outside only. */
  drawThings(program, uniforms, { units, far }) {
    const { parts, gpu: { gl } } = this;
    program.use(uniforms, { uKind: KINDS.building });
    gl.enable(gl.CULL_FACE);
    parts.buildings.draw();
    if (far) parts.farBuildings.draw();
    program.set({ uKind: KINDS.tree });
    parts.trees.draw();
    gl.disable(gl.CULL_FACE);
    if (!units) return;
    program.set({ uKind: KINDS.unit });
    for (const some of parts.units) some.draw();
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

  /** Two maps: one follows the eye, the other holds the table. Each is made again only when what it shows changes. */
  drawShadows(frame) {
    const { outdoors, stretch, eye, direction, target, distanceM, width, height } = frame, outside = outdoors > 0.5;
    const relief = this.given.place.ground.reliefM * stretch, wide = Math.max(1, width / height * 0.8);
    const wanted = outside ? OUTDOOR_SHADOW_M : clamp(distanceM * 0.62 * wide, 60, HALF_M * 1.5);
    const half = SHADOW_STEP ** Math.ceil(Math.log(wanted) / Math.log(SHADOW_STEP)), grid = half * 0.2;
    // from a unit, the target is a direction: the shadows are for what is in front of it
    const middle = outside && distanceM < 101 ? add(eye, times([direction[0], 0, direction[2]], OUTDOOR_SHADOW_M * 0.77)) : target;
    const growthStep = outside ? 0 : Math.round(Math.log(distanceM) * 7);
    this.drawShadow('near', frame, { middle: middle.map(value => Math.round(value / grid) * grid), half, deep: half + relief + 300,
      key: growthStep });
    this.drawShadow('far', frame, { middle: [0, relief / 2, 0], half: HALF_M * 1.5 + relief * 0.3, deep: HALF_M * 2 + relief + 300,
      key: 0 });
  }

  drawShadow(name, frame, { middle, half, deep, key }) {
    const { gpu, programs, parts, shadows } = this, { gl } = gpu, map = shadows[name], { stretch } = frame;
    const now = [...middle, half, stretch, key].join();
    if (map.shown === now) return;
    map.shown = now;
    const view = looking(middle, FROM_SUN), step = half / (SHADOW_PX / 2);
    for (const i of [12, 13]) view[i] = Math.round(view[i] / step) * step;      // the edges of the shadows do not tremble
    map.sun = multiply(parallel(half, deep), view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, map.frame);
    gl.viewport(0, 0, SHADOW_PX, SHADOW_PX);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 5);
    this.drawThings(programs.thingDepth, { uView: map.sun, uStretch: stretch, ...growthOf(frame) }, { units: name === 'near', far: false });
    programs.groundDepth.use({ uView: map.sun, uStretch: stretch });
    parts.table.draw();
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
