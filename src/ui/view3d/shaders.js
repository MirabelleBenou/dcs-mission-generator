/** What the graphics card runs. Lengths are metres, colours are squared for the light and drawn back at the end. */

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
`;

// the sun comes from the north-west, as on a map; two shadow maps: a fine one where one looks, a wide one for the table
const LIGHT = `
uniform sampler2DShadow uNearShadow, uFarShadow;
uniform mat4 uNearSun, uFarSun;
uniform vec3 uSun, uEye, uHaze;
uniform float uOutdoors, uHazeM, uQuick;     // uQuick: on a slow device, while something moves

float lookUp(sampler2DShadow map, vec3 at) {
  if (uQuick > .5) return texture(map, at);
  float light = 0.;
  for (int i = 0; i < 4; i++) light += texture(map, vec3(at.xy + vec2(float(i & 1) - .5, float(i >> 1) - .5) * 7e-4, at.z));
  return light * .25;
}
bool covers(vec3 at) { return all(greaterThan(at.xy, vec2(.01))) && all(lessThan(at.xy, vec2(.99))); }
float sunOn(vec3 spot, vec3 normal) {
  if (dot(normal, uSun) <= 0.) return 0.;                         // turned away from the sun: no need to look for a shadow
  vec3 at = (uNearSun * vec4(spot + normal * .12, 1.)).xyz * .5 + .5;
  if (covers(at)) return lookUp(uNearShadow, at);
  at = (uFarSun * vec4(spot + normal * 1.5, 1.)).xyz * .5 + .5;
  return covers(at) ? lookUp(uFarShadow, at) : 1.;
}
vec3 lit(vec3 colour, vec3 normal, float sun) {
  vec3 sky = mix(vec3(.34, .31, .29), vec3(.46, .5, .57), normal.y * .5 + .5);
  vec3 back = vec3(.17, .15, .13) * max(dot(normal, vec3(.5, 0., .866)), 0.);
  return colour * colour * (sky + vec3(1., .95, .86) * max(dot(normal, uSun), 0.) * sun * .8 + back);
}
vec4 seen(vec3 light, vec3 spot) {
  float far = distance(spot, uEye) / uHazeM;
  return vec4(mix(sqrt(light), uHaze, uOutdoors * (1. - exp(-far * far))), 1.);
}
`;

// the table is a square of the ground, that goes with the eye: x and z of its middle, half its side; nothing is cut from a unit
const TABLE = `
uniform vec3 uTable;
bool isOff(vec2 at) { return max(abs(at.x - uTable.x), abs(at.y - uTable.y)) > uTable.z; }
`;

// a unit is drawn larger from afar, up to a limit
const GROWTH = `
uniform mat4 uView;
uniform vec3 uGrowthEye;
uniform float uStretch, uFocal, uGrown, uMostGrowth;
float growth(vec3 spot, float size) {
  return clamp(uGrown / (size * uFocal / max(distance(uGrowthEye, spot), 1.)), 1., uMostGrowth);
}
`;

// ---- boxes, units and trees, many at a time

export const KINDS = { building: 0, unit: 1, tree: 2 };

export const THING_VERTEX = `${HEAD}${GROWTH}${TABLE}
layout(location = 0) in vec3 aPoint;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aFace;    // across and up the face, kind of paint, shade
layout(location = 3) in vec4 iPlace;   // x, y, z, heading
layout(location = 4) in vec4 iSize;    // width, height, length; its longest side
layout(location = 5) in vec3 iColour;
layout(location = 6) in vec2 iSlope;   // of the ground, to the east and to the south
layout(location = 7) in float iDeck;   // of its height, what is that of a deck: it is not stretched
uniform float uKind;
out vec3 vSpot, vNormal, vColour;
out vec4 vFace;
out float vDown;
void main() {
  if (isOff(iPlace.xz)) {
    gl_Position = vec4(2.);
    return;
  }
  vec3 spot = vec3(iPlace.x, iPlace.y * uStretch - iDeck * (uStretch - 1.), iPlace.z), size = iSize.xyz;
  if (uKind == 1.) size *= growth(spot, iSize.w);
  if (uKind == 0. && aPoint.y < 0.) size.y = 9. * uStretch;       // walls go down into a sloping ground
  vec3 point = aPoint * size, normal = aNormal / iSize.xyz;
  vec3 up = normalize(vec3(-iSlope.x * uStretch, 1., -iSlope.y * uStretch));
  vec3 right = vec3(cos(iPlace.w), 0., sin(iPlace.w));
  right = normalize(right - up * dot(right, up));
  vec3 ahead = cross(up, right);
  vSpot = spot + right * point.x + up * point.y - ahead * point.z;
  vNormal = right * normal.x + up * normal.y - ahead * normal.z;
  vColour = iColour;
  vFace = aFace;
  vDown = iSize.y - point.y;
  gl_Position = uView * vec4(vSpot, 1.);
}`;

// a line of one pixel along the edges; on a building, a thin one at each floor
export const THING_FRAGMENT = `${HEAD}${LIGHT}
in vec3 vSpot, vNormal, vColour;
in vec4 vFace;
in float vDown;
uniform float uKind;
out vec4 oColour;
void main() {
  vec3 normal = normalize(vNormal);
  vec3 colour = vFace.z > 1.5 ? vec3(.8, .68, .47) * vFace.w : mix(vColour * vFace.w, vec3(vFace.w), vFace.z);
  if (uKind == 2.) normal = normalize(normal + vec3(0., .35, 0.));
  else if (dot(normal, uEye - vSpot) < 0.) normal = -normal;
  vec3 light = lit(colour, normal, sunOn(vSpot, normal));
  if (uKind < 2.) {
    vec2 pixel = max(fwidth(vFace.xy), 1e-5), edge = min(vFace.xy, 1. - vFace.xy) / pixel;
    float line = (1. - smoothstep(.5, 1.5, min(edge.x, edge.y))) * (1. - smoothstep(.05, .22, max(pixel.x, pixel.y)));
    if (uKind == 0. && normal.y < .5) {
      float width = fwidth(vDown), floors = vDown / 3.2;
      float thin = (1. - smoothstep(.5, 1.3, abs(fract(floors - .5) - .5) * 3.2 / width)) * (1. - smoothstep(.35, .9, width));
      line = max(line, .34 * thin * step(.5, floors));
    }
    light *= mix(1., .26, line);
  } else light *= .72 + .4 * vFace.y;
  oColour = seen(light, vSpot);
}`;

// ---- the ground: the table with its map, and the country around it

export const GROUND_VERTEX = `${HEAD}
layout(location = 0) in vec3 aPoint;
layout(location = 1) in vec2 aSlope;
uniform mat4 uView;
uniform float uStretch;
out vec3 vSpot, vNormal;
void main() {
  vSpot = vec3(aPoint.x, aPoint.y * uStretch, aPoint.z);
  vNormal = vec3(-aSlope.x * uStretch, 1., -aSlope.y * uStretch);
  gl_Position = uView * vec4(vSpot, 1.);
}`;

const groundFragment = (more, cut) => `${HEAD}${LIGHT}${more}
in vec3 vSpot, vNormal;
uniform sampler2D uPicture;
uniform vec2 uMiddle;                    // of the picture
uniform float uHalf, uPictured;          // the side of the picture; 0 when the country has none yet
uniform vec4 uChosen, uRange;          // x, z, radius; how many dashes, 0 for no circle
uniform vec3 uAccent, uRangeColour, uCountry;
out vec4 oColour;
float grain(vec2 at) {
  at = fract(at * vec2(.1031, .103));
  at += dot(at, at.yx + 33.33);
  return fract((at.x + at.y) * at.x);
}
float noise(vec2 at) {
  vec2 cell = floor(at), in_ = fract(at), one = vec2(1, 0);
  in_ = in_ * in_ * (3. - 2. * in_);
  return mix(mix(grain(cell), grain(cell + one), in_.x), mix(grain(cell + one.yx), grain(cell + 1.), in_.x), in_.y) - .5;
}
float ring(float away, float pixels) { return 1. - smoothstep(pixels - .5, pixels + .5, abs(away) / max(fwidth(away), 1e-4)); }
void main() {
  vec3 normal = normalize(vNormal);
  vec2 at = vSpot.xz;${cut}
  vec3 colour = uPictured > .5 ? texture(uPicture, (at - uMiddle) / (2. * uHalf) + .5).rgb : uCountry;
  float width = max(length(fwidth(at)), 1e-3);
  if (width < .5) colour *= 1. + .24 * noise(at / .45) * (1. - smoothstep(.1, .5, width));
  if (width < 2.6) colour *= 1. + .13 * noise(at / 2.7) * (1. - smoothstep(.5, 2.6, width));
  else if (uPictured < .5) colour *= 1. + .1 * noise(at / 90.);
  vec3 light = lit(colour, normal, sunOn(vSpot, normal));
  if (uRange.w > 0.) {
    vec2 away = at - uRange.xy;
    float far = length(away), dash = step(.36, fract(atan(away.y, away.x) * uRange.w));
    light = mix(light, uRangeColour * uRangeColour, max(.9 * ring(far - uRange.z, 1.4) * dash, .05 * step(far, uRange.z)));
  }
  if (uChosen.w > 0.) light = mix(light, uAccent * uAccent * 1.1, ring(length(at - uChosen.xy) - uChosen.z, 1.8));
  oColour = seen(light, vSpot);
}`;

export const GROUND_FRAGMENT = groundFragment('', '');
/** For what the edge of the table cuts: the rest does without the question, that costs a device of the size of a hand a lot. */
export const CUT_GROUND_FRAGMENT = groundFragment(TABLE, '\n  if (isOff(at)) discard;');

// ---- the board: the sides of the table, and the frame it lies on: both go with it

export const BOARD_VERTEX = `${HEAD}
layout(location = 0) in vec3 aPoint;
layout(location = 1) in vec2 aEdge;    // 1 at the foot of a side, 0 at its top
uniform mat4 uView;
uniform vec3 uTable;
uniform float uStretch, uFloor, uFrame;
out vec3 vSpot;
out float vDown;
void main() {
  float top = aPoint.y * uStretch, y = uFrame > .5 || aEdge.x > .5 ? uFloor : top;
  vSpot = vec3(aPoint.x, y, aPoint.z);
  if (uFrame > .5) vSpot.xz += uTable.xy;
  vDown = top - y;
  gl_Position = uView * vec4(vSpot, 1.);
}`;

export const BOARD_FRAGMENT = `${HEAD}${LIGHT}
in vec3 vSpot;
in float vDown;
uniform sampler2D uPicture;
uniform vec3 uTable;
uniform float uFrame, uHalf;
out vec4 oColour;
void main() {
  vec3 colour;
  if (uFrame > .5) {
    colour = texture(uPicture, (vSpot.xz - uTable.xy) / (2. * uHalf) + .5).rgb * (.62 + .38 * sunOn(vSpot, vec3(0., 1., 0.)));
  } else {
    vec3 normal = normalize(cross(dFdx(vSpot), dFdy(vSpot)));
    if (dot(normal, uEye - vSpot) < 0.) normal = -normal;
    float rim = 1. - smoothstep(1.2, 2.2, vDown / max(fwidth(vDown), 1e-3));
    colour = sqrt(lit(mix(vec3(.52, .43, .33), vec3(.93, .88, .78), rim), normal, 1.));
  }
  oColour = vec4(mix(colour, uHaze, uOutdoors), 1.);
}`;

// ---- what is behind: the colour of the page around the table, the sky outdoors

export const SKY_VERTEX = `${HEAD}
out vec2 vAt;
void main() {
  vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.;
  gl_Position = vec4(vAt, 1., 1.);
}`;

export const SKY_FRAGMENT = `${HEAD}
in vec2 vAt;
uniform vec3 uSurface, uHaze;
uniform float uOutdoors, uHorizon, uTangent;
out vec4 oColour;
void main() {
  vec3 indoors = mix(mix(uSurface, vec3(1.), .16), uSurface * .91, smoothstep(.2, 1.5, length(vAt + vec2(0., .15))));
  vec3 sky = mix(uHaze, vec3(.5, .62, .74), smoothstep(0., .55, (vAt.y - uHorizon) * uTangent));
  oColour = vec4(mix(indoors, sky, uOutdoors), 1.);
}`;

// ---- the pins: a stem and a head of the same size at any distance, and the plumb line of what flies

export const PIN_PARTS = { stem: 0, head: 1, plumb: 2 };

export const PIN_VERTEX = `${HEAD}${GROWTH}${TABLE}
layout(location = 0) in vec4 iPlace;   // x, y, z, the height of the unit
layout(location = 1) in vec4 iLook;    // colour, longest side
layout(location = 2) in float iGround;
layout(location = 3) in float iDeck;   // of its height, what is that of a deck
uniform vec2 uScreen;
uniform float uPixel, uPart, uChosenPin;
out vec2 vAt;
out vec4 vColour;
flat out float vChosen;
void main() {
  if (isOff(iPlace.xz)) {
    gl_Position = vec4(2.);
    return;
  }
  int corner = gl_VertexID;
  vAt = vec2(corner == 0 || corner == 3 || corner == 5 ? -1 : 1, corner == 2 || corner > 3 ? 1 : 0);
  vec3 spot = vec3(iPlace.x, iPlace.y * uStretch - iDeck * (uStretch - 1.), iPlace.z);
  if (uPart > 1.5) {
    vec4 end = uView * vec4(spot.x, mix(iGround * uStretch, spot.y, vAt.y), spot.z, 1.);
    end.x += vAt.x * uPixel * 3. / uScreen.x * end.w;
    vChosen = 0.;
    vColour = vec4(iLook.rgb, .8);
    gl_Position = iPlace.y - iDeck - iGround < 1. ? vec4(2.) : end;    // what stands on a deck does not fly
    return;
  }
  float grown = growth(spot, iLook.w), pixels = iLook.w * grown * uFocal / max(distance(uGrowthEye, spot), 1.), tall = 22., radius = 4.6;
  vChosen = 0.;
  if (gl_InstanceID == int(uChosenPin)) {
    vChosen = 1.;
    tall = 34.;
    radius = 8.;
  }
  spot.y += iPlace.w * grown;
  vec4 place = uView * vec4(spot, 1.);
  vec2 shift = vec2(vAt.x * 1.8, vAt.y * tall + 1.);
  if (uPart > .5) {
    vAt.y = vAt.y * 2. - 1.;
    shift = vAt * radius + vec2(0., tall);
  }
  vColour = vec4(iLook.rgb, max(vChosen, 1. - smoothstep(30., 56., pixels)));     // from close, the unit is enough
  place.xy += shift * uPixel * 2. / uScreen * place.w;
  gl_Position = vColour.a < .02 ? vec4(2.) : place;
}`;

export const PIN_FRAGMENT = `${HEAD}
in vec2 vAt;
in vec4 vColour;
flat in float vChosen;
uniform float uPart, uFaint;
uniform vec3 uAccent;
out vec4 oColour;
void main() {
  vec3 paper = vec3(1., .98, .93), colour;
  float inside = step(abs(vAt.x), .5), far = length(vAt), width = fwidth(far);
  if (uPart < .5 || uPart > 1.5) {
    colour = mix(paper, vColour.rgb * .8, inside);
    inside = mix(.55, 1., inside);
  } else {
    inside = 1. - smoothstep(1. - width, 1., far);
    colour = mix(paper, vColour.rgb, 1. - smoothstep(.66 - width, .66 + width, far));
    if (vChosen > .5) colour = mix(uAccent, colour, 1. - smoothstep(.78 - width, .78, far));
  }
  oColour = vec4(colour, inside * vColour.a * uFaint);
}`;

/** For the shadows, only the depth counts. */
export const NOTHING_FRAGMENT = `${HEAD}
void main() {}`;
