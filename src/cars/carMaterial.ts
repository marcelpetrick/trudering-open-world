// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The material of the traffic and parked cars (REQ-077). One program draws a level of detail. The
 * points of each body type are in a float texture, which the vertex shader reads by the number of the
 * vertex and the type of the instance. Wheels, springs and lamps move by instance attributes. The fragment shader
 * draws what is too fine for triangles: door gaps, the inside of the lamps, plates, slats, creases.
 */
import {
  CustomBlending,
  DataTexture,
  DoubleSide,
  FloatType,
  FrontSide,
  MeshPhysicalMaterial,
  NearestFilter,
  OneFactor,
  RGBAFormat,
  Vector2,
  Vector4,
  ZeroFactor,
} from "three";
import { COAT, createReflectionMap } from "../car/reflections";
import { CAR_DESIGNS, type CarDesign } from "./carDesigns";
import { carForm } from "./carForms";
import { FINISH, PIECE, type Finish } from "./carMold";
import { hubOf } from "./carParts";
import { FIRST_LETTERS, LETTERS, LETTER_BOX, SECOND_LETTERS, letterTexture } from "./carPlates";
import { BOX_VAN, CAR_SHAPES, POLICE_VARIANT, TINY_CAR, type CarShape } from "./carShapes";
import { BUMPER_ROW } from "./carShell";
import { createSkin } from "./carSkin";

/** Linear RGB, roughness, metalness and clear coat of each finish. */
const LOOKS: Readonly<Record<Finish, readonly [number, number, number, number, number, number]>> = {
  [FINISH.paint]: [1, 1, 1, 0.4, 0.45, 0.8],
  [FINISH.glass]: [0.014, 0.019, 0.022, 0.06, 0, 1],
  [FINISH.trim]: [0.016, 0.017, 0.019, 0.6, 0, 0],
  [FINISH.tyre]: [0.014, 0.014, 0.015, 0.9, 0, 0],
  [FINISH.alloy]: [0.42, 0.44, 0.47, 0.32, 0.85, 0],
  [FINISH.chrome]: [0.62, 0.64, 0.67, 0.15, 1, 0],
  [FINISH.headlamp]: [0.05, 0.055, 0.06, 0.12, 0, 1],
  [FINISH.taillamp]: [0.3, 0.006, 0.008, 0.15, 0, 1],
  [FINISH.plate]: [0.78, 0.79, 0.78, 0.45, 0, 0],
  [FINISH.grille]: [0.01, 0.01, 0.011, 0.75, 0, 0],
  [FINISH.cabin]: [0.02, 0.021, 0.023, 0.85, 0, 0],
  [FINISH.cloth]: [0.05, 0.052, 0.057, 0.95, 0, 0],
  [FINISH.skin]: [0.52, 0.29, 0.18, 0.7, 0, 0],
  [FINISH.hair]: [0.03, 0.02, 0.014, 0.8, 0, 0],
  [FINISH.shirt]: [0.06, 0.11, 0.19, 0.9, 0, 0],
  [FINISH.under]: [0.018, 0.018, 0.018, 0.95, 0, 0],
  [FINISH.shade]: [0.004, 0.004, 0.005, 1, 0, 0],
  [FINISH.sign]: [0.85, 0.62, 0.06, 0.5, 0, 0],
  [FINISH.stoplamp]: [0.16, 0.004, 0.005, 0.3, 0, 0.5],
  [FINISH.wheel]: [0.42, 0.44, 0.47, 0.35, 0.8, 0],
};
const FINISHES = Object.values(LOOKS);

/** Points of the form texture in a row; each vertex takes two of them. */
const ROW = 2048;

/**
 * The road is not flat where the dark ground is. In depth the ground counts as this much (m) nearer
 * to the camera, so that a slope does not cut it off.
 */
export const GROUND_LIFT = 0.25;
/** So much for the lamps, the plates and the grille of a dented car: a dent may cross them. */
const FACE_LIFT = 0.08;

/** The points of the types at one level: place and finish, normal and light. */
interface Points {
  readonly texture: DataTexture;
  readonly data: Float32Array;
  /** Vertices of each type. */
  readonly count: number;
  /** The types that are in the texture already. */
  readonly shown: Set<number>;
}
const pointsOf = new Map<number, Points>();

function pointsAt(level: number): Points {
  const known = pointsOf.get(level);
  if (known) return known;
  const count = carForm(0, level).finishes.length;
  const height = Math.ceil((2 * count * CAR_SHAPES.length) / ROW);
  const data = new Float32Array(4 * ROW * height);
  const texture = new DataTexture(data, ROW, height, RGBAFormat, FloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  const points = { texture, data, count, shown: new Set<number>() };
  pointsOf.set(level, points);
  prepare(level, 0);
  return points;
}

/** Builds one type after the other, each in a task of its own, so that the game never waits long. */
function prepare(level: number, variant: number): void {
  showType(level, variant);
  if (variant + 1 < CAR_SHAPES.length)
    setTimeout(() => {
      prepare(level, variant + 1);
    });
}

/** Makes sure that the shader has the points of a type: call it before a car of this type is drawn. */
export function showType(level: number, variant: number): void {
  const { texture, data, count, shown } = pointsAt(level);
  if (shown.has(variant)) return;
  shown.add(variant);
  const { positions, normals, finishes, lights } = carForm(variant, level);
  for (let i = 0; i < count; i++) {
    const at = 8 * (variant * count + i);
    for (let k = 0; k < 3; k++) {
      data[at + k] = positions[3 * i + k] as number;
      data[at + 4 + k] = normals[3 * i + k] as number;
    }
    data[at + 3] = finishes[i] as number;
    data[at + 7] = lights[i] as number;
  }
  texture.needsUpdate = true;
}

/** The numbers of each type that the shader needs, in vectors of four. */
function typeTables() {
  const table = (
    values: (shape: CarShape, design: CarDesign) => [number, number, number, number],
  ) => CAR_SHAPES.map((shape, i) => new Vector4(...values(shape, CAR_DESIGNS[i] as CarDesign)));
  const row = (shape: CarShape, design: CarDesign, u: number) =>
    design.sill + BUMPER_ROW * (createSkin(shape, design).top(u) - design.sill);
  return {
    carHubs: table((shape, { front, rear, wheel }) => [front, rear, wheel, hubOf(shape)]),
    carDoors: table((_, { doors, arch }) => [...doors, arch]),
    carEdges: table((_, { cowl, base, sill, cladding }) => [cowl, base, sill, cladding]),
    carEnds: table((shape, design) => [
      ...([shape.width / 2, shape.length / 2] as const),
      ...([row(shape, design, 1.5), row(shape, design, 3.5)] as const),
    ]),
    carBelts: table((shape, design) => {
      const { shoulder } = createSkin(shape, design);
      const [front, , rear] = design.doors;
      return [shoulder(front), shoulder(rear), shoulder(design.rear), design.closed.back ? 1 : 0];
    }),
  };
}

/** A word as a list of its letters in the picture, for an array in the shader. */
const lettersOf = (word: string) =>
  Array.from(word, (letter) => LETTERS.indexOf(letter)).join(", ");
/** The word on the police car, with the round O of the digits. */
const WORD = lettersOf("P0LIZEI");
const TYPES = CAR_SHAPES.length;
const TABLES = ["carHubs", "carDoors", "carEdges", "carEnds", "carBelts"];
const tables = TABLES.map((name) => `uniform vec4 ${name}[${TYPES}];`).join("\n");
const is = (finish: Finish) => `finish == ${finish}`;

/** REQ-103: the box of a box van is behind this z and over this height (m). */
const boxOf = ({ box, shoulder }: CarDesign) =>
  `carP.z < ${((box as NonNullable<typeof box>).front + 0.01).toFixed(3)} && carP.y > ${((shoulder[0] as readonly [number, number])[1] + 0.03).toFixed(3)}`;

/** REQ-026: the tiny car is dark over this height (m): its pillars and its roof. */
const twoTone = ({ shoulder }: CarDesign) =>
  (Math.max(...shoulder.map(([, y]) => y)) + 0.012).toFixed(3);

/** What the vertex shader hands to the fragment shader. */
const VARYINGS = `
varying vec3 vCarPlace;
varying vec3 vCarFacing;
varying vec3 vCarSpot;
flat varying ivec2 vCarKind;
flat varying vec3 vCarPaint;
flat varying vec4 vCarLamps;
flat varying float vCarPlate;
#ifdef CAR_OWN
varying float vWear;
#endif
`;

const VERTEX_HEADER = `
uniform highp sampler2D carPoints;
uniform int carCount;
${tables}
attribute float piece;
attribute float instanceVariant;
attribute vec3 instancePaint;
attribute vec4 instancePose;
attribute vec4 instanceLamps;
attribute float instancePlate;
#ifdef CAR_OWN
attribute float wear;
#endif
${VARYINGS}vec4 carPoint(int part) {
  int at = 2 * (int(instanceVariant + 0.5) * carCount + gl_VertexID) + part;
  return texelFetch(carPoints, ivec2(at % ${ROW}, at / ${ROW}), 0);
}
vec2 carTurn(vec2 p, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
#define TURN(axes, angle) carBody.axes = carTurn(carBody.axes, angle); objectNormal.axes = carTurn(objectNormal.axes, angle)
`;

/** The point and its normal, moved with the wheel or on the springs. */
const VERTEX_FORM = `
vec4 carPlace = carPoint(0);
vec4 carFacing = carPoint(1);
vCarPlace = carPlace.xyz;
vCarFacing = carFacing.xyz;
vCarKind = ivec2(int(carPlace.w + 0.5), int(instanceVariant + 0.5));
float carTens = floor(carFacing.w);
vCarSpot = vec3(carTens / 1000.0, (carFacing.w - carTens) / 0.998, carFacing.w);
vCarPaint = instancePaint;
vCarLamps = instanceLamps;
vCarPlate = instancePlate;
#ifdef CAR_OWN
vWear = wear;
vec3 carBody = position;
vec3 objectNormal = normal;
#else
vec3 carBody = carPlace.xyz;
vec3 objectNormal = carFacing.xyz;
#endif
if (piece > ${PIECE.wheel - 0.5} && piece < ${PIECE.wheel + 3.5}) {
  vec4 hubs = carHubs[vCarKind.y];
  bool ahead = piece < ${PIECE.wheel + 1.5};
  bool left = piece < ${PIECE.wheel + 0.5} || (piece > ${PIECE.wheel + 1.5} && piece < ${PIECE.wheel + 2.5});
  vec3 hub = vec3(left ? hubs.w : -hubs.w, hubs.z, ahead ? hubs.x : hubs.y);
  carBody -= hub;
  TURN(yz, instancePose.x);
  if (ahead) { TURN(zx, instancePose.y); }
  carBody += hub;
} else if (piece < ${PIECE.ground - 0.5} || piece > ${PIECE.ground + 0.5}) {
  carBody.y -= 0.45;
  TURN(yz, instancePose.z);
  TURN(xy, instancePose.w);
  carBody.y += 0.45;
}
if (piece > ${PIECE.driver - 0.5} && piece < ${PIECE.driver + 0.5} && instanceLamps.w < 0.5)
  carBody = vec3(0.0, 0.5, 0.0);
`;

const VERTEX_DEPTH = `
float carLift = piece > ${PIECE.ground - 0.5} && piece < ${PIECE.ground + 0.5} ? ${GROUND_LIFT} : 0.0;
#ifdef CAR_OWN
if (${[FINISH.headlamp, FINISH.taillamp, FINISH.plate, FINISH.grille].map((finish) => `vCarKind.x == ${finish}`).join(" || ")})
  carLift = ${FACE_LIFT};
#endif
if (carLift > 0.0) {
  vec4 lifted = projectionMatrix * vec4(mvPosition.xyz - normalize(mvPosition.xyz) * carLift, 1.0);
  gl_Position.z = lifted.z / lifted.w * gl_Position.w;
}
`;

const FRAGMENT_HEADER = `
${tables}
uniform vec4 carTints[${FINISHES.length}];
uniform vec2 carGloss[${FINISHES.length}];
uniform sampler2D carLetters;
#ifdef CAR_OWN
${"" /* REQ-075: 0 while the front of the car that the player drives is broken, for the night only. */}
uniform float carHeadlamps;
#endif
${VARYINGS}#define TINT(colour, share) carTint.rgb = mix(carTint.rgb, colour, share)
${"" /* 1 up to this place, and then 0; the way between is "soft" long. */}
float carCut(float at, float place, float soft) {
  return 1.0 - smoothstep(place, place + soft, at);
}
${"" /* A rounded rectangle: the distance to its edge, below 0 inside. */}
float carBox(vec2 p, vec2 low, vec2 high, float round) {
  vec2 q = abs(p - 0.5 * (low + high)) - 0.5 * (high - low) + round;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - round;
}
${"" /* A dark line of this half width along the edge; it fades where it is thinner than a pixel. */}
float carLine(float edge, float width, float pixel) {
  float line = carCut(abs(edge), width, pixel);
  return line * clamp(2.5 * width / pixel, 0.0, 1.0);
}
#ifdef CAR_OWN
${"" /* True where the bonnet or the boot lid is gone (REQ-082). */}
bool carOpen = false;
float carHash(vec3 p) {
  p = 17.0 * fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
${"" /* Smooth noise from 0 to 1, about one hill in each metre: no pattern comes back in it. */}
float carNoise(vec3 p) {
  vec3 cell = floor(p);
  vec3 t = p - cell;
  t = t * t * (3.0 - 2.0 * t);
  vec2 k = vec2(0.0, 1.0);
  vec4 low = vec4(carHash(cell), carHash(cell + k.yxx), carHash(cell + k.xyx), carHash(cell + k.yyx));
  vec4 high = vec4(carHash(cell + k.xxy), carHash(cell + k.yxy), carHash(cell + k.xyy), carHash(cell + k.yyy));
  vec4 plane = mix(low, high, t.z);
  vec2 line = mix(plane.xz, plane.yw, t.x);
  return mix(line.x, line.y, t.y);
}
#endif
float carInk(int letter, vec2 at) {
  if (abs(at.x) > 0.5 || abs(at.y) > 0.5) return 0.0;
  float ink = texture2D(carLetters, vec2((float(letter) + 0.5 + at.x) / ${LETTERS.length}.0, 0.5 + at.y)).r;
  float soft = clamp(fwidth(ink), 0.02, 0.4);
  return smoothstep(0.5 - soft, 0.5 + soft, ink);
}
${"" /* Where a look through the point hits a surface so far (m) behind it, on the same spot scale. */}
vec2 carBehind(vec2 spot, vec3 facing, float depth, out vec2 size) {
  vec3 across = dFdx(-vViewPosition);
  vec3 up = dFdy(-vViewPosition);
  vec2 a = dFdx(spot);
  vec2 b = dFdy(spot);
  float area = a.x * b.y - a.y * b.x;
  area = abs(area) < 1e-9 ? 1e-9 : area;
  vec3 du = (across * b.y - up * a.y) / area;
  vec3 dv = (up * a.x - across * b.x) / area;
  size = vec2(length(du), length(dv));
  vec3 view = normalize(vViewPosition);
  vec3 shift = -view * depth / max(0.25, abs(dot(view, facing)));
  return spot + vec2(dot(shift, du), dot(shift, dv)) / max(size * size, 1e-6);
}
${"" /* Police: a blue band with the word in white along both sides and across the bonnet. */}
vec3 carLivery(vec3 p, vec3 facing, vec3 paint, float pixel) {
  bool flank = abs(facing.x) > 0.45;
  if (!flank && (facing.y < 0.35 || p.z < carEdges[${POLICE_VARIANT}].x)) return paint;
  vec2 at = flank ? vec2(p.x > 0.0 ? -p.z : p.z, p.y - 0.6) : vec2(p.x, 1.35 - p.z);
  vec2 size = flank ? vec2(1.7, 0.15) : vec2(0.62, 0.24);
  float band = 1.0 - smoothstep(-pixel, 0.0, carBox(at, -size, size, 0.02));
  vec2 cell = flank ? vec2(0.21, 0.28) : vec2(0.165, 0.42);
  int letters[7] = int[7](${WORD});
  float place = at.x / cell.x + 3.5;
  int letter = int(floor(clamp(place, 0.0, 6.99)));
  float ink = carInk(letters[letter], vec2(place - float(letter) - 0.5, at.y / cell.y));
  return mix(paint, mix(vec3(0.003, 0.08, 0.39), vec3(0.85), ink), band);
}
${"" /* The gaps between the panels of the body. */}
#define SEAM(edge, width, share) seam = max(seam, share * carLine(edge, width, pixel))
float carSeams(int type, vec3 p, vec3 facing, float pixel) {
  vec4 hubs = carHubs[type];
  vec4 doors = carDoors[type];
  vec4 edges = carEdges[type];
  vec4 ends = carEnds[type];
  vec4 belts = carBelts[type];
  float seam = 0.0;
  vec3 n = abs(facing);
  if (n.x > 0.45 && p.y < mix(belts.y, belts.x, clamp((p.z - doors.z) / (doors.x - doors.z), 0.0, 1.0)) - 0.01) {
    float bend = 0.05 * (p.y - 0.5) * (p.y - 0.5);
    float front = carBox(vec2(p.z + bend, p.y), vec2(doors.y, edges.z + 0.09), vec2(doors.x, 3.0), 0.05);
    SEAM(front, 0.0026, 1.0);
    if (doors.y - doors.z > 0.1) {
      float back = carBox(p.zy, vec2(doors.z, edges.z + 0.09), vec2(doors.y, 3.0), 0.05);
      back = max(back, doors.w + 0.055 - length(vec2(p.z - hubs.y, p.y - hubs.z)));
      SEAM(back, 0.0026, 1.0);
    }
    ${"" /* The flap over the fuel cap, on the right. */}
    float high = 0.5 * (hubs.z + doors.w + belts.z) - 0.01;
    if (p.x < 0.0) SEAM(carBox(p.zy, vec2(hubs.y - 0.07, high - 0.06), vec2(hubs.y + 0.07, high + 0.06), 0.045), 0.0022, 0.8);
  }
  ${"" /* The bumpers. */}
  float bow = max(0.0, abs(p.z) - (p.z > 0.0 ? hubs.x : -hubs.y) - doors.w);
  float height = p.z > 0.0 ? ends.z : ends.w;
  if (abs(p.z) > ends.y - 0.62 && bow > 0.0) SEAM(p.y - height, 0.0025, 0.8);
  ${"" /* The bonnet, and the boot or the tailgate. */}
  float across = abs(p.x);
  if (p.z > edges.x - 0.05 && facing.y > 0.35) {
    float lid = across - ends.x * (0.86 - 0.1 * (p.z - edges.x));
    float lip = p.z - ends.y + 0.29 + 0.16 * across * across;
    float slope = max(0.2, facing.y);
    SEAM(lid, 0.0025, step(lip, 0.0));
    SEAM(lip / slope, 0.0025, step(lid, 0.0));
    ${"" /* The lid is gone: a look into the dark. */}
    #ifdef CAR_OWN
    if (vWear > 0.97 && lid < 0.0 && lip < 0.0) carOpen = true;
    #endif
  }
  if (p.z < edges.y - 0.02) {
    float lid = across - ends.x * (0.8 - 0.06 * clamp((p.y - 0.6) * 3.0, 0.0, 1.0));
    float low = height + 0.02;
    SEAM(lid, 0.003, step(low, p.y));
    SEAM(p.y - low, 0.003, step(lid, 0.0) * step(0.4, n.z));
    SEAM(p.x, 0.003, belts.w * step(low, p.y) * step(0.4, n.z));
    #ifdef CAR_OWN
    if (vWear > 0.97 && lid < 0.0 && p.y > low) carOpen = true;
    #endif
  }
  return seam;
}
${"" /* Plate: M, two seals, two letters, a number that starts with 0. */}
vec3 carPlate(vec2 spot, float number, float pixel) {
  vec2 at = spot * vec2(0.52, 0.11);
  vec3 colour = carTints[${FINISH.plate}].rgb;
  if (at.x < 0.042) {
    float country = carInk(${LETTERS.indexOf("D")}, (at - vec2(0.021, 0.026)) / (0.0036 * vec2(${LETTER_BOX.join(", ")})));
    float stars = carLine(length(at - vec2(0.021, 0.075)) - 0.011, 0.0015, pixel);
    return mix(vec3(0.004, 0.035, 0.32), vec3(0.8, 0.75, 0.3), max(stars, country));
  }
  float hash = floor(number * 1048576.0);
  float ink = 0.0;
  for (int i = 0; i < 7; i++) {
    float middle = i == 0 ? 0.073 : i < 3 ? 0.13 + 0.049 * float(i) : 0.168 + 0.0435 * float(i) + 0.014;
    int letter = i == 0 ? ${LETTERS.indexOf("M")} : 0;
    if (i == 1) letter = ${FIRST_LETTERS.from} + int(mod(hash, ${FIRST_LETTERS.count}.0));
    if (i == 2) letter = ${SECOND_LETTERS.from} + int(mod(floor(hash / 8.0), ${SECOND_LETTERS.count}.0));
    if (i > 3) letter = int(mod(floor(hash / (i == 4 ? 48.0 : i == 5 ? 480.0 : 4800.0)), 10.0));
    ink = max(ink, carInk(letter, (at - vec2(middle, 0.055)) / (vec2(0.0082, 0.0122) * vec2(${LETTER_BOX.join(", ")}))));
  }
  float seal = min(length(at - vec2(0.124, 0.075)), length(at - vec2(0.124, 0.034))) - 0.012;
  colour = mix(colour, vec3(0.25, 0.3, 0.24), carCut(seal, 0.0, pixel));
  float border = min(min(at.y, 0.11 - at.y), 0.52 - at.x);
  ink = max(ink, carLine(border - 0.004, 0.0014, pixel));
  ${"" /* Too small to read: the grey of white and black. */}
  return colour * mix(1.0 - 0.97 * ink, 0.72, smoothstep(0.012, 0.03, pixel));
}
`;

/** The surface at this point: colour, gloss, glow. */
const FRAGMENT_FORM = `
int finish = vCarKind.x;
int carType = vCarKind.y;
vec3 carP = vCarPlace;
vec3 carN = normalize(vNormal);
float carPixel = max(length(dFdx(carP)), length(dFdy(carP))) + 1e-5;
vec4 carTint = carTints[finish];
vec2 carShine = carGloss[finish];
float carLight = vCarSpot.z;
vec3 carGlow = vec3(0.0);
float carSide = carP.x > 0.0 ? vCarLamps.y : vCarLamps.z;
${"" /* REQ-075: 0 by day. At night the lamps of a parked car are dark. */}
bool carNight = lampLight[0].x > 0.0;
float carDriven = step(0.5, vCarLamps.w);
float carBrake = carNight ? carDriven * vCarLamps.x : vCarLamps.x;
if (${is(FINISH.paint)}) {
  vec3 paint = vCarPaint;
  if (carType == ${BOX_VAN} && ${boxOf(CAR_DESIGNS[BOX_VAN] as CarDesign)}) paint = vec3(0.82);
  if (carType == ${TINY_CAR} && carP.y > ${twoTone(CAR_DESIGNS[TINY_CAR] as CarDesign)}) paint = vec3(0.018);
  carTint.rgb = paint;
  ${"" /* White and other light paints are not metallic. */}
  carShine.x *= 1.0 - smoothstep(0.55, 0.7, min(paint.r, paint.g));
  vec4 edges = carEdges[carType];
  vec4 hubs = carHubs[carType];
  float arch = min(length(vec2(carP.z - hubs.x, carP.y - hubs.z)), length(vec2(carP.z - hubs.y, carP.y - hubs.z))) - carDoors[carType].w;
  float wide = edges.w;
  bool dark = carP.y < edges.z + 0.03 + 1.7 * wide;
  if (wide > 0.0 && abs(vCarFacing.x) > 0.4 && arch < wide) dark = true;
  if (dark) {
    carTint = carTints[${FINISH.trim}];
    carShine = carGloss[${FINISH.trim}];
  } else {
    if (carType == ${POLICE_VARIANT}) carTint.rgb = carLivery(carP, vCarFacing, vCarPaint, carPixel);
    float seam = carSeams(carType, carP, vCarFacing, carPixel);
    carTint.rgb *= 1.0 - 0.94 * seam;
    carShine *= 1.0 - seam;
    carLight *= 1.0 - 0.8 * seam;
  }
} else if (${is(FINISH.headlamp)} || ${is(FINISH.taillamp)}) {
  vec2 size;
  vec2 spot = vCarSpot.xy;
  vec2 deep = carBehind(spot, carN, 0.035, size);
  vec2 metres = deep * size;
  float edge = min(min(spot.x * size.x, (1.0 - spot.x) * size.x), min(spot.y * size.y, (1.0 - spot.y) * size.y));
  float rim = carCut(edge, 0.004, carPixel);
  carLight = 1.0;
  if (${is(FINISH.headlamp)}) {
    float bulbs = 9.0;
    for (int i = 0; i < 2; i++) {
      vec2 at = (deep - vec2(i == 0 ? 0.24 : 0.52, 0.56)) * size;
      bulbs = min(bulbs, length(at));
    }
    float big = 0.3 * size.y;
    float lens = carCut(bulbs, big, carPixel);
    float ring = carLine(bulbs - big * 1.15, 0.0035, carPixel);
    carTint.rgb = mix(vec3(0.045, 0.05, 0.055) * (0.6 + 0.8 * deep.y), vec3(0.42, 0.45, 0.5) * (0.4 + 0.6 * smoothstep(big, 0.0, bulbs)), lens);
    TINT(vec3(0.5), ring);
    float strip = carCut(abs(spot.y - 0.2), 0.13, carPixel / size.y) * step(0.05, spot.x) * step(spot.x, 0.8);
    TINT(vec3(0.75, 0.8, 0.85), strip);
    carGlow += vec3(0.8, 0.88, 1.0) * strip * 0.55;
    carGlow += vec3(2.4, 2.3, 2.0) * lens * max(0.0, vCarLamps.w - 1.0);
    float carBeam = carDriven;
    #ifdef CAR_OWN
    carBeam *= carHeadlamps;
    #endif
    if (carNight) carGlow += vec3(0.8, 0.88, 1.0) * strip * 0.55 * (2.2 * carBeam - 1.0) + vec3(2.4, 2.2, 1.8) * lens * 0.5 * carBeam;
    float amber = smoothstep(0.82, 0.84, spot.x);
    TINT(vec3(0.5, 0.2, 0.03), amber * 0.75);
    carGlow += vec3(2.0, 0.5, 0.01) * max(amber, 0.6 * strip) * carSide;
    carGlow *= 1.0 - rim;
  } else {
    float ribs = 0.75 + 0.25 * cos(metres.x * 420.0) * clamp(0.004 / carPixel, 0.0, 1.0);
    float band = carCut(abs(edge - 0.02) - 0.0055, 0.0, carPixel);
    carTint.rgb = mix(vec3(0.16, 0.003, 0.005) * ribs, vec3(0.55, 0.012, 0.016), band);
    float turn = carCut(spot.y, 0.3, carPixel / size.y) * step(spot.x, 0.55);
    float back = carCut(spot.y, 0.3, carPixel / size.y) * step(0.6, spot.x);
    TINT(vec3(0.5, 0.16, 0.03), turn * 0.8);
    TINT(vec3(0.5, 0.48, 0.46) * ribs, back);
    carGlow += vec3(0.25, 0.004, 0.006) * band;
    if (carNight) carGlow += vec3(0.25, 0.004, 0.006) * band * (3.2 * carDriven - 1.0);
    carGlow += vec3(1.0, 0.004, 0.006) * carBrake * (1.0 - turn) * (1.0 - back) * (0.55 + 0.45 * band);
    carGlow += vec3(2.0, 0.5, 0.01) * turn * carSide;
    carGlow *= 1.0 - rim;
  }
  TINT(vec3(0.012), rim);
} else if (${is(FINISH.stoplamp)}) {
  carGlow = vec3(1.1, 0.004, 0.006) * carBrake;
} else if (${is(FINISH.plate)}) {
  carTint.rgb = carPlate(vCarSpot.xy, vCarPlate, carPixel);
  carLight = 1.0;
} else if (${is(FINISH.sign)}) {
  carLight = 1.0;
  float ink = 0.0;
  int letters[4] = int[4](${lettersOf("TAXI")});
  if (vCarSpot.z > 0.0)
    for (int i = 0; i < 4; i++) {
      ink = max(ink, carInk(letters[i], (vec2(1.0 - vCarSpot.x, vCarSpot.y) * vec2(0.46, 0.12) - vec2(0.085 + 0.096 * float(i), 0.06)) / (0.0125 * vec2(${LETTER_BOX.join(", ")}))));
    }
  carTint.rgb *= 1.0 - 0.97 * ink;
} else if (${is(FINISH.grille)}) {
  vec2 size;
  vec2 deep = carBehind(vCarSpot.xy, carN, 0.02, size);
  float slats = vCarSpot.y * size.y / 0.026;
  float slat = smoothstep(0.55, 0.7, abs(fract(slats) - 0.5) * 2.0);
  float fine = clamp(0.012 / carPixel, 0.0, 1.0);
  carLight = 1.0;
  float shaft = fract(deep.x * size.x / 0.06);
  carTint.rgb = mix(vec3(0.012), mix(vec3(0.004), vec3(0.05), slat), fine) + 0.006 * step(0.9, shaft) * fine;
  float edge = min((1.0 - vCarSpot.x) * size.x, min(vCarSpot.y, 1.0 - vCarSpot.y) * size.y);
  float frame = carCut(edge, 0.006, carPixel);
  TINT(vec3(0.09), frame);
} else if (${is(FINISH.wheel)}) {
  ${"" /* Five pairs of spokes on a dark disc, as the near wheel has them. */}
  vec4 hubs = carHubs[carType];
  vec2 at = vec2(carP.y - hubs.z, carP.z - (carP.z > 0.0 ? hubs.x : hubs.y));
  float far = length(at) / (0.71 * hubs.z);
  float turn = abs(mod(atan(at.y, at.x) + 0.6283, 1.25664) - 0.6283) * length(at);
  float spoke = step(abs(turn - mix(0.026, 0.058, far)), 0.022);
  float metal = max(spoke, max(step(0.9, far), step(far, 0.24)));
  carTint.rgb = mix(vec3(0.02), carTint.rgb, mix(metal, 0.5, smoothstep(0.02, 0.05, carPixel)));
  carShine.x *= metal;
  if (far > 1.0) {
    carTint = carTints[${FINISH.tyre}];
    carShine = vec2(0.0);
  }
}
${"" /* How far the ground under the car lies inside its outline: 0 at the outer edge, 1 in the middle. */}
vec2 carHalf = carEnds[carType].xy;
float carUnder = 1.0 - smoothstep(-0.42, 0.1, carBox(carP.xz, -carHalf, carHalf, 0.4));
if (${is(FINISH.shade)}) {
  #ifndef CAR_NEAR
  ${"" /* No soft edge from afar: it ends sharp, just inside the outline of the car. */}
  if (carUnder < 0.5) discard;
  #endif
  carLight = 1.0;
}
#ifdef CAR_NEAR
${"" /* Glass is seen from outside only. */}
if (${is(FINISH.glass)} && !gl_FrontFacing) discard;
#endif
if (${is(FINISH.glass)}) {
  carLight = 1.0;
  #ifndef CAR_NEAR
  ${"" /* From near the glass covers half of the samples, so it mirrors half as much of the sky. */}
  carShine.y = 0.0;
  #endif
}
if (!gl_FrontFacing) {
  carTint = carTints[${FINISH.cabin}];
  carShine = vec2(0.0);
  carGlow = vec3(0.0);
  carLight = 0.7;
}
#ifdef CAR_OWN
${"" /* A broken lamp is dark, cracked glass is bright along its cracks, and a dent has scratches. */}
if (vWear > 0.97 && ${is(FINISH.paint)} && abs(vCarFacing.x) > 0.45) {
  ${"" /* The front door is gone: a look into the car. */}
  vec4 doors = carDoors[carType];
  vec4 belts = carBelts[carType];
  float belt = mix(belts.y, belts.x, clamp((carP.z - doors.z) / (doors.x - doors.z), 0.0, 1.0));
  if (carBox(carP.zy, vec2(doors.y, carEdges[carType].z + 0.09), vec2(doors.x, belt + 0.1), 0.05) < 0.0) discard;
}
if (vWear > 0.0) {
  if (${is(FINISH.glass)}) carTint.rgb = vec3(0.03, 0.04, 0.05) + vWear * vec3(1.0, 1.15, 1.25);
  else if (${is(FINISH.paint)} && !carOpen) {
    ${"" /* Scratches run along the car, on its sides and on its bonnet and roof. */}
    vec3 across = abs(vCarFacing.y) > 0.7 ? vec3(55.0, 2.0, 2.5) : vec3(2.5, 55.0, 2.5);
    float streaks = 0.6 * carNoise(carP * across) + 0.4 * carNoise(carP * 5.0 + carP.zxy * 3.1 + 9.0);
    float bare = 0.55 * smoothstep(0.62, 0.78, streaks + 0.12 * vWear) * smoothstep(0.15, 0.5, vWear) * clamp(0.02 / carPixel, 0.0, 1.0);
    carTint = mix(carTint, vec4(0.16, 0.16, 0.165, 0.6), bare);
    carShine *= 1.0 - bare;
    carLight *= 1.0 - 0.35 * vWear;
  } else {
    carTint = vec4(0.02, 0.02, 0.022, carOpen ? 1.0 : carTint.w);
    carGlow = vec3(0.0);
    carShine = vec2(0.0);
  }
}
#endif
diffuseColor.rgb = carTint.rgb * carLight;
#ifdef CAR_NEAR
${"" /* How many samples of a pixel the glass and the soft ground cover. */}
if (${is(FINISH.glass)}) {
  float carEdge = 1.0 - abs(dot(normalize(vViewPosition), carN));
  diffuseColor.a = mix(0.5, 0.95, carEdge * carEdge * carEdge);
  #ifdef CAR_OWN
  diffuseColor.a = max(diffuseColor.a, min(0.9, vWear * 2.0));
  #endif
} else if (${is(FINISH.shade)}) {
  ${"" /* The noise hides the steps between the shares of samples. */}
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  diffuseColor.a = clamp(0.9 * carUnder + 0.24 * (grain - 0.5) * step(0.01, carUnder), 0.0, 1.0);
}
#endif
`;

/** The ground under a car mirrors nothing, else it shines brown on the dark road. */
const LIGHT_SURFACE = `
material.clearcoat = carShine.y;
material.clearcoatF0 = vec3( ${COAT} );
if (${is(FINISH.shade)}) {
  material.specularColorBlended = vec3(0.0);
  material.specularF90 = 0.0;
}
`;

/** The sheet of a dent has creases (m), from the height of its folds in the picture. */
const CREASE = 0.07;
const FOLDS = `
#ifdef CAR_OWN
if (${is(FINISH.paint)} && vWear > 0.0) {
  ${"" /* Creases where the noise turns, round enough to be wider than a pixel at a few metres. */}
  ${"" /* Turned against the car, so that the cells of the noise do not lie along it. */}
  vec3 turned = carP * mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
  vec2 folds = 2.0 * vec2(carNoise(turned * 3.7), carNoise(turned.zxy * 7.3 + 5.0)) - 1.0;
  folds = sqrt(folds * folds + 0.03);
  float high = ${CREASE} * vWear * (folds.x + 0.3 * folds.y);
  vec3 across = dFdx(-vViewPosition);
  vec3 up = dFdy(-vViewPosition);
  vec3 one = cross(up, normal);
  vec3 two = cross(normal, across);
  float area = dot(across, one);
  vec3 slope = sign(area) * (dFdx(high) * one + dFdy(high) * two);
  normal = nonPerturbedNormal = normalize(abs(area) * normal - slope);
}
#endif
`;

/** Puts code into a shader after one of the chunks of three.js. */
export function after(source: string, chunk: string, code: string): string {
  const line = `#include <${chunk}>`;
  if (!source.includes(line)) throw new Error(`The shader of three.js has no ${chunk}.`);
  return source.replace(line, () => `${line}\n${code}`);
}

let shared: Record<string, { value: unknown }> | undefined;

function uniformsOf() {
  shared ??= {
    ...Object.fromEntries(Object.entries(typeTables()).map(([name, value]) => [name, { value }])),
    carTints: { value: FINISHES.map((look) => new Vector4(...(look.slice(0, 4) as Quad))) },
    carGloss: { value: FINISHES.map((look) => new Vector2(look[4], look[5])) },
    carLetters: { value: letterTexture() },
  };
  return shared;
}
type Quad = [number, number, number, number];

/** The colour replaces what is there; the alpha of the picture itself stays 1. */
export const REPLACE = {
  blending: CustomBlending,
  ...{ blendSrc: OneFactor, blendDst: ZeroFactor },
  ...{ blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor },
} as const;

/** All materials in use: the parked cars, the traffic and the hit cars share the textures. */
const users = new Set<MeshPhysicalMaterial>();

/** The graphics card gives the textures back with the last car; three.js uploads them again. */
function release(material: MeshPhysicalMaterial) {
  if (!users.delete(material) || users.size > 0) return;
  for (const { texture } of pointsOf.values()) texture.dispose();
  letterTexture().dispose();
}

/**
 * The material for one level of detail. A near car has clear glass: it covers a share of the samples
 * of each pixel, so body and glass are one draw call and nothing must be sorted. A car of its own
 * (`own`) has its points in its geometry, because it has dents, and broken glass and lamps.
 */
export function createCarMaterial(level: number, own = false): MeshPhysicalMaterial {
  const { texture, count } = pointsAt(level);
  const near = level === 0;
  const material = new MeshPhysicalMaterial({
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMap: createReflectionMap(),
    envMapIntensity: 0.6,
    side: near ? DoubleSide : FrontSide,
    alphaToCoverage: near,
    ...(near && REPLACE),
  });
  material.defines = {
    ...material.defines,
    ...(near && { CAR_NEAR: "" }),
    ...(own && { CAR_OWN: "" }),
  };
  // REQ-075: the night writes into it (src/night/vehicles.ts); the shader reads this very object.
  const headlamps = own ? { value: 1 } : undefined;
  if (headlamps) material.userData.headlamps = headlamps;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniformsOf(), {
      carPoints: { value: texture },
      carCount: { value: count },
      ...(headlamps && { carHeadlamps: headlamps }),
    });
    let { vertexShader: vertex, fragmentShader: fragment } = shader;
    vertex = after(vertex, "common", VERTEX_HEADER);
    vertex = vertex.replace("#include <beginnormal_vertex>", () => VERTEX_FORM);
    vertex = vertex.replace("#include <begin_vertex>", "vec3 transformed = carBody;");
    vertex = after(vertex, "project_vertex", VERTEX_DEPTH);
    fragment = after(fragment, "common", FRAGMENT_HEADER);
    fragment = after(fragment, "color_fragment", FRAGMENT_FORM);
    fragment = after(fragment, "roughnessmap_fragment", "roughnessFactor = carTint.w;");
    fragment = after(fragment, "metalnessmap_fragment", "metalnessFactor = carShine.x;");
    fragment = after(fragment, "normal_fragment_begin", FOLDS);
    fragment = after(fragment, "emissivemap_fragment", "totalEmissiveRadiance += carGlow;");
    fragment = after(fragment, "lights_physical_fragment", LIGHT_SURFACE);
    fragment = after(
      fragment,
      "lights_fragment_end",
      "reflectedLight.indirectSpecular *= carLight;\nclearcoatSpecularIndirect *= carLight;",
    );
    shader.vertexShader = vertex;
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `NPC car${near ? " near" : ""}${own ? " own" : ""}`;
  users.add(material);
  material.addEventListener("dispose", () => {
    release(material);
  });
  return material;
}
