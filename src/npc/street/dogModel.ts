// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-087: all dogs with their collars and leashes in one instanced mesh, so in one draw call. Each
 * instance holds the three breeds and folds two of them to a point. The poses are calculated here, and
 * the shader turns the limbs. They cast no shadow into the shadow map, as the people.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { packInstances, type SphereTest } from "../../cars/instances";
import { createRng, mixSeed } from "../../rng";
import { uploadSlots } from "../../uploadSlots";
import { COLLARS, LEASH, handOf, leashBends, type Breed, type DogView, type XYZ } from "./dogs";

type Vec3 = readonly [number, number, number];

/** The part of a corner: `leash` is no part of a dog. */
export const JOINT = {
  ...{ body: 0, frontLeft: 1, frontRight: 2, hindLeft: 3, hindRight: 4 },
  ...{ tail: 5, head: 6, leash: 7 },
} as const;

/** Height of the hips, how far the legs are from the middle, and where neck and tail turn (m). */
interface Frame {
  readonly hip: number;
  readonly front: number;
  readonly hind: number;
  readonly neck: readonly [y: number, z: number];
  readonly tail: readonly [y: number, z: number];
  /** How far (rad) the head goes down to sniff at the ground. */
  readonly down: number;
}
export const FRAMES: Readonly<Record<Breed, Frame>> = {
  1: { hip: 0.42, front: 0.2, hind: -0.3, neck: [0.55, 0.24], tail: [0.58, -0.36], down: 1.75 },
  2: { hip: 0.28, front: 0.11, hind: -0.13, neck: [0.36, 0.1], tail: [0.4, -0.17], down: 1.85 },
  3: { hip: 0.13, front: 0.065, hind: -0.07, neck: [0.17, 0.08], tail: [0.18, -0.09], down: 1.5 },
};

/** Sitting, the trunk leans back by this (rad), and the head stays level. */
const SIT_LEAN = 0.62;
/** Sitting, the hind feet are ahead of the hips by this angle (rad), and the legs fold up. */
const SIT_FOLD = 0.7;
/** Sitting, the hips stay at least this share of their height above the ground. */
const LOWEST_HIP = 0.2;

/** The coats of each breed; the seed of the dog chooses one. */
export const COATS: Readonly<Record<Breed, readonly number[]>> = {
  1: [0xb07a3e],
  2: [0xc98f5a, 0xe8e2d6, 0x26221f],
  3: [0xd8b383],
};
const DARK = 0x231d18;
const RED = 0xb3262e;
/** Stands for the colour of the coat. */
const COAT = -1;

interface Part {
  /** Width, height and length (m) of a box, or the radius of a puff. */
  readonly size: Vec3 | number;
  readonly at: Vec3;
  readonly colour?: number;
  readonly joint?: number;
  /** Turns about x and z (rad) before it goes to its place. */
  readonly tilt?: readonly [number, number];
  /** The width and length of the upper end as a share of the lower one, and of the front end. */
  readonly top?: number;
  readonly nose?: number;
}

function shape(breed: Breed, part: Part): BufferGeometry {
  const { size, at, colour = COAT, joint = JOINT.body, tilt = [0, 0], top = 1, nose = 1 } = part;
  const round = typeof size === "number";
  const solid = round ? new IcosahedronGeometry(size) : new BoxGeometry(...size).toNonIndexed();
  solid.deleteAttribute("uv");
  const place = solid.getAttribute("position");
  for (let i = 0; i < place.count; i++) {
    const [up, ahead] = [place.getY(i) > 0 ? top : 1, place.getZ(i) > 0 ? nose : 1];
    place.setXYZ(i, place.getX(i) * up * ahead, place.getY(i) * ahead, place.getZ(i) * up);
  }
  solid.computeVertexNormals();
  solid
    .rotateX(tilt[0])
    .rotateZ(tilt[1])
    .translate(...at);
  return named(solid, colour, [breed, joint, 0]);
}

/** Adds what the shader has to know of each corner. */
function named(geometry: BufferGeometry, colour: number, [breed, joint, along]: Vec3) {
  const { count } = geometry.getAttribute("position");
  const fill = (name: string, values: readonly number[]) => {
    const all = Float32Array.from({ length: count * values.length }, (_, i) =>
      Number(values[i % values.length]),
    );
    geometry.setAttribute(name, new BufferAttribute(all, values.length));
  };
  const coat = colour === COAT;
  fill("color", coat ? [1, 1, 1] : new Color(colour).toArray());
  fill("dogPart", [breed, joint, Number(coat), along]);
  return geometry;
}

const SIDES = [1, -1] as const;
const LEGS = [
  [JOINT.frontLeft, 1, "front"],
  [JOINT.frontRight, -1, "front"],
  [JOINT.hindLeft, 1, "hind"],
  [JOINT.hindRight, -1, "hind"],
] as const;
/** The upper end of a leg is so far (m) inside the body, so no gap opens when it swings. */
const INSIDE = 0.03;

function legs(breed: Breed, x: number, size: readonly [number, number], more: Partial<Part> = {}) {
  const { hip, ...ends } = FRAMES[breed];
  const height = hip + INSIDE;
  return LEGS.map(([joint, side, end]): Part => ({
    ...{ joint, size: [size[0], height, size[1]], at: [side * x, height / 2, ends[end]] },
    ...more,
  }));
}
const onHead = { joint: JOINT.head };
const collar = (breed: Breed, size: Vec3, tilt: number): Part => {
  const [y, z] = COLLARS[breed];
  return { size, at: [0, y, z], colour: RED, tilt: [tilt, 0], ...onHead };
};

/** 13 boxes and the collar: long, with a dark saddle and upright ears. */
const shepherd: Part[] = [
  { size: [0.22, 0.24, 0.64], at: [0, 0.5, -0.05] },
  { size: [0.235, 0.12, 0.46], at: [0, 0.575, -0.12], colour: DARK },
  { size: [0.19, 0.27, 0.16], at: [0, 0.48, 0.24], top: 0.9 },
  { size: [0.13, 0.32, 0.16], at: [0, 0.665, 0.3], tilt: [0.62, 0], top: 0.9, ...onHead },
  { size: [0.16, 0.15, 0.19], at: [0, 0.8, 0.41], nose: 0.85, ...onHead },
  { size: [0.085, 0.08, 0.18], at: [0, 0.765, 0.58], colour: DARK, nose: 0.75, ...onHead },
  ...SIDES.map((side): Part => ({
    ...{ size: [0.07, 0.13, 0.035], at: [side * 0.052, 0.925, 0.375], colour: DARK, top: 0.2 },
    ...{ tilt: [0, -side * 0.08], ...onHead },
  })),
  ...legs(1, 0.075, [0.065, 0.075], { top: 1.25 }),
  { size: [0.075, 0.08, 0.36], at: [0, 0.44, -0.44], tilt: [-1, 0], joint: JOINT.tail },
  collar(1, [0.155, 0.05, 0.185], 0.62),
];

/** 8 boxes, 9 round puffs and the collar. */
const poodle: Part[] = [
  { size: [0.14, 0.14, 0.34], at: [0, 0.34, -0.03] },
  { size: [0.07, 0.2, 0.07], at: [0, 0.47, 0.13], tilt: [0.3, 0], ...onHead },
  { size: [0.055, 0.055, 0.15], at: [0, 0.555, 0.265], nose: 0.7, ...onHead },
  { size: [0.035, 0.03, 0.03], at: [0, 0.562, 0.345], colour: DARK, ...onHead },
  ...legs(2, 0.05, [0.035, 0.035]),
  { size: 0.17, at: [0, 0.37, 0.05] },
  { size: 0.09, at: [0, 0.625, 0.17], ...onHead },
  ...SIDES.map((side): Part => ({ size: 0.06, at: [side * 0.085, 0.545, 0.16], ...onHead })),
  { size: 0.06, at: [0, 0.47, -0.21], joint: JOINT.tail },
  ...legs(2, 0.05, [0, 0]).map(({ joint, at }): Part => ({
    size: 0.05,
    at: [at[0], 0.08, at[2]],
    ...(joint && { joint }),
  })),
  collar(2, [0.1, 0.035, 0.1], 0.3),
];

/** 10 boxes, an apple head and the collar: the ears are as high as the head. */
const chihuahua: Part[] = [
  { size: [0.085, 0.085, 0.19], at: [0, 0.155, 0] },
  { size: [0.05, 0.09, 0.055], at: [0, 0.21, 0.09], tilt: [0.35, 0], ...onHead },
  { size: 0.068, at: [0, 0.275, 0.115], ...onHead },
  { size: [0.036, 0.032, 0.05], at: [0, 0.258, 0.19], colour: 0x6e5236, nose: 0.75, ...onHead },
  ...SIDES.map((side): Part => ({
    ...{ size: [0.06, 0.09, 0.016], at: [side * 0.062, 0.35, 0.1], top: 0.25 },
    ...{ tilt: [0, -side * 0.44], ...onHead },
  })),
  ...legs(3, 0.028, [0.02, 0.022]),
  { size: [0.02, 0.09, 0.022], at: [0, 0.215, -0.105], tilt: [-0.35, 0], joint: JOINT.tail },
  collar(3, [0.062, 0.02, 0.066], 0.35),
];

/** The leash: two ribbons that cross, so that it shows from all sides, in so many pieces. */
const PIECES = 6;
const RIBBON = 0.018;

/** Two triangles for each piece of a ribbon. The shader puts x = side, y = ribbon at `along`. */
function leashGeometry(): BufferGeometry {
  const corners: number[] = [];
  const along: number[] = [];
  for (const ribbon of [0, 1])
    for (let piece = 0; piece < PIECES; piece++)
      for (const [side, end] of [
        ...[
          [-1, 0],
          [1, 0],
          [1, 1],
        ],
        ...[
          [-1, 0],
          [1, 1],
          [-1, 1],
        ],
      ] as [number, number][]) {
        corners.push((side * RIBBON) / 2, ribbon, 0);
        along.push((piece + end) / PIECES);
      }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(Float32Array.from(corners), 3));
  const normals = Float32Array.from(corners, (_, i) => Number(i % 3 === 1));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  named(geometry, RED, [0, JOINT.leash, 0]);
  const parts = geometry.getAttribute("dogPart");
  along.forEach((share, i) => parts.setW(i, share));
  return geometry;
}

export function createDogGeometry(): BufferGeometry {
  const parts = [
    ...shepherd.map((part) => shape(1, part)),
    ...poodle.map((part) => shape(2, part)),
    ...chihuahua.map((part) => shape(3, part)),
    leashGeometry(),
  ];
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

/** The angles of a dog (rad), in the order of JOINT for the legs; + turns the lower end back. */
export interface Limbs {
  readonly legs: readonly [number, number, number, number];
  readonly head: number;
  readonly tail: number;
  /** The trunk turns about the front hips. */
  readonly lean: number;
}

type Moves = Pick<DogView, "breed" | "phase" | "swing" | "sit" | "sniff">;

/** Diagonal legs go together. */
export function limbsOf({ breed, phase, swing, sit, sniff }: Moves): Limbs {
  const { hip, front, hind, down } = FRAMES[breed];
  const step = Math.sin(phase) * swing;
  const deepest = Math.asin(Math.min(1, ((1 - LOWEST_HIP) * hip) / (front - hind)));
  const lean = -sit * Math.min(SIT_LEAN, deepest);
  const fold = -sit * SIT_FOLD;
  // Sniffing it moves its nose a little; at a trot the head nods.
  const nod = 0.05 * swing * Math.sin(2 * phase);
  return {
    legs: [step, -step, fold - step, fold + step],
    head: sniff * down - lean + nod,
    tail: 0.5 * swing,
    lean,
  };
}

/** Turns (y, z) about a place, as rotateX does. */
function turnAbout(y: number, z: number, angle: number, [atY, atZ]: readonly [number, number]) {
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const [dy, dz] = [y - atY, z - atZ];
  return [atY + dy * cos - dz * sin, atZ + dy * sin + dz * cos] as const;
}

/** Where a corner of a dog is in a pose. The shader does the same. */
export function posed(breed: Breed, joint: number, [x, y, z]: Vec3, limbs: Limbs): Vec3 {
  const { hip, front, hind, neck, tail } = FRAMES[breed];
  const shoulder = [hip, front] as const;
  if (joint === JOINT.frontLeft || joint === JOINT.frontRight) {
    return [x, ...turnAbout(y, z, limbs.legs[joint - 1] as number, shoulder)];
  }
  if (joint === JOINT.hindLeft || joint === JOINT.hindRight) {
    const angle = limbs.legs[joint - 1] as number;
    const [hipY, hipZ] = turnAbout(hip, hind, limbs.lean, shoulder);
    // The leg folds up as the hips go down, so that its foot stays on the ground.
    const long = Math.min(1, hipY / (hip * Math.cos(angle)));
    const [legY, legZ] = turnAbout(hip + (y - hip) * long, z, angle, [hip, hind]);
    return [x, legY + hipY - hip, legZ + hipZ - hind];
  }
  let place = [y, z] as const;
  if (joint === JOINT.head) place = turnAbout(...place, limbs.head, neck);
  if (joint === JOINT.tail) place = turnAbout(...place, limbs.tail, tail);
  return [x, ...turnAbout(...place, limbs.lean, shoulder)];
}

/** The leash hangs through at most so far (m), so that nobody steps on it. */
const MOST_SAG = 0.12;
/** The leash as the dog sees it: from the hand round at most two corners to the collar. */
export interface Lead {
  readonly hand: XYZ;
  readonly bends: readonly [XZPair, XZPair];
  readonly collar: XYZ;
  /** How far (m) it hangs through in the middle. */
  readonly sag: number;
}
type XZPair = readonly [x: number, z: number];

/** `rise` is how far (m) the ground of the walker is above that of the dog. */
export function leadOf(dog: DogView, limbs: Limbs, rise: number): Lead {
  const { x, z, heading, breed, holder } = dog;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const inDog = (at: { readonly x: number; readonly z: number }): XZPair => {
    const [dx, dz] = [at.x - x, at.z - z];
    return [dx * cos - dz * sin, dx * sin + dz * cos];
  };
  const [, collarY, collarZ] = posed(breed, JOINT.head, [0, ...COLLARS[breed]], limbs);
  const collar = { x: 0, y: collarY, z: collarZ };
  const inHand = handOf(holder);
  const [handX, handZ] = inDog(inHand);
  const hand = { x: handX, y: inHand.y + rise, z: handZ };
  const corners = leashBends(holder, { x: x + sin * collarZ, z: z + cos * collarZ }).map(inDog);
  // Without a corner the pieces between the hand and the first one have no length.
  const first = corners[0] ?? [handX, handZ];
  const bends = [first, corners[1] ?? first] as const;
  const way = [[handX, handZ] as const, ...bends, [0, collarZ] as const];
  let length = 0;
  for (let i = 1; i < way.length; i++) {
    const [[ax, az], [bx, bz]] = [way[i - 1] as XZPair, way[i] as XZPair];
    length += Math.hypot(bx - ax, bz - az);
  }
  const taut = Math.min(LEASH, Math.hypot(length, hand.y - collarY));
  // The walker holds in their hand what would hang lower.
  const sag = Math.min(MOST_SAG, Math.sqrt((3 * taut * (LEASH - taut)) / 8));
  return { hand, bends, collar, sag };
}

/** The lowest that the leash hangs (m). */
const LOW = 0.03;

const number = (value: number) => value.toFixed(4);
/** The value of each breed as a choice in the shader. */
const ofBreed = (value: (frame: Frame) => readonly [number, number]) => {
  const [one, two, three] = ([1, 2, 3] as const).map((breed) => {
    const [y, z] = value(FRAMES[breed]);
    return `vec2(${number(y)}, ${number(z)})`;
  });
  return `(dogPart.x < 1.5 ? ${one} : dogPart.x < 2.5 ? ${two} : ${three})`;
};

const POSE = /* glsl */ `
attribute vec4 dogPart;
attribute vec4 dogLegs;
attribute vec4 dogBody;
attribute vec3 dogCoat;
attribute vec4 dogHand;
attribute vec4 dogBends;
attribute vec3 dogCollar;
vec2 dogTurn(vec2 v, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
}
vec2 dogWay(vec2 at, vec2 to, inout float left) {
  float size = max(distance(at, to), 1e-6);
  vec2 place = mix(at, to, min(1.0, left / size));
  left = max(0.0, left - distance(at, to));
  return place;
}
vec3 dogLeash(float share) {
  float left = share * (distance(dogHand.xz, dogBends.xy) + distance(dogBends.xy, dogBends.zw)
    + distance(dogBends.zw, dogCollar.xz));
  vec2 at = dogWay(dogHand.xz, dogBends.xy, left);
  at = dogWay(at, dogBends.zw, left);
  at = dogWay(at, dogCollar.xz, left);
  float y = mix(dogHand.y, dogCollar.y, share) - 4.0 * dogHand.w * share * (1.0 - share);
  return vec3(at.x, max(${number(LOW)}, y), at.y);
}
void dogPose(inout vec3 p, inout vec3 n) {
  if (dogPart.y > 6.5) {
    if (dogHand.w < 0.0) { p = vec3(0.0); return; }
    vec3 way = dogLeash(min(1.0, dogPart.w + 0.02)) - dogLeash(max(0.0, dogPart.w - 0.02));
    vec2 aside = normalize(vec2(way.z, -way.x) + vec2(1e-5, 0.0));
    vec3 across = p.y < 0.5 ? vec3(aside.x, 0.0, aside.y) : vec3(0.0, 1.0, 0.0);
    n = p.y < 0.5 ? vec3(0.0, 1.0, 0.0) : vec3(aside.x, 0.0, aside.y);
    p = dogLeash(dogPart.w) + across * p.x;
    return;
  }
  if (abs(dogPart.x - dogBody.w) > 0.5) { p = vec3(0.0); return; }
  vec2 shoulder = ${ofBreed(({ hip, front }) => [hip, front])};
  if (dogPart.y > 0.5 && dogPart.y < 4.5) {
    float angle = dogLegs[int(dogPart.y + 0.5) - 1];
    vec2 hip = dogPart.y < 2.5 ? shoulder : ${ofBreed(({ hip, hind }) => [hip, hind])};
    vec2 moved = dogTurn(hip - shoulder, dogBody.z) + shoulder;
    float size = dogPart.y < 2.5 ? 1.0 : min(1.0, moved.x / (hip.x * cos(angle)));
    p.yz = dogTurn((p.yz - hip) * vec2(size, 1.0), angle) + moved;
    n.yz = dogTurn(n.yz, angle);
    return;
  }
  if (dogPart.y > 5.5) {
    vec2 neck = ${ofBreed(({ neck }) => neck)};
    p.yz = dogTurn(p.yz - neck, dogBody.x) + neck;
    n.yz = dogTurn(n.yz, dogBody.x);
  } else if (dogPart.y > 4.5) {
    vec2 tail = ${ofBreed(({ tail }) => tail)};
    p.yz = dogTurn(p.yz - tail, dogBody.y) + tail;
    n.yz = dogTurn(n.yz, dogBody.y);
  }
  p.yz = dogTurn(p.yz - shoulder, dogBody.z) + shoulder;
  n.yz = dogTurn(n.yz, dogBody.z);
}
`;

/** Puts the pose and the coat into the standard shader. */
export function patchDogShader(
  shader: Pick<WebGLProgramParametersWithUniforms, "vertexShader">,
): void {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${POSE}`)
    .replace(
      "#include <beginnormal_vertex>",
      "vec3 dogPlace = position;\nvec3 objectNormal = normal;\ndogPose(dogPlace, objectNormal);",
    )
    .replace("#include <begin_vertex>", "vec3 transformed = dogPlace;")
    .replace(
      "#include <color_vertex>",
      "#include <color_vertex>\nvColor.rgb *= mix(vec3(1.0), dogCoat, dogPart.z);",
    );
}

/** Dogs farther than this from the camera are not drawn (m); fewer on low quality. */
export const DOG_DISTANCE = 120;
/** Round the dog and its leash (m). */
const RADIUS = 1.8;

/**
 * The mesh for at most `most` dogs. It is in no scene yet: whoever adds it compiles its shader first
 * (REQ-073).
 */
export function createDogMesh(most: number) {
  const geometry = createDogGeometry();
  const attribute = (name: string, size: number) => {
    const values = new InstancedBufferAttribute(new Float32Array(most * size), size);
    values.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, values);
    return values;
  };
  const legs = attribute("dogLegs", 4);
  /** Head, tail and lean, and the breed. */
  const bodies = attribute("dogBody", 4);
  const coats = attribute("dogCoat", 3);
  /** The hand, and how far the leash hangs through; less than 0 without a leash. */
  const hands = attribute("dogHand", 4);
  const bends = attribute("dogBends", 4);
  const collars = attribute("dogCollar", 3);
  const material = new MeshStandardMaterial({
    ...{ vertexColors: true, roughness: 0.9, metalness: 0 },
    // The ribbons of the leash have no back.
    side: DoubleSide,
  });
  material.onBeforeCompile = patchDogShader;
  material.customProgramCacheKey = () => "dogs";
  const mesh = new InstancedMesh(geometry, material, most);
  mesh.name = "Dogs";
  mesh.count = 0;
  mesh.visible = false;
  // `update` tests each dog, and they move.
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const buffers = [mesh.instanceMatrix, legs, bodies, coats, hands, bends, collars];
  const matrix = new Matrix4();
  const turn = new Euler();
  /** The coats in the working colour space, converted once. */
  const coloursOf = (breed: Breed) => COATS[breed].map((hex) => new Color(hex));
  const colours = { 1: coloursOf(1), 2: coloursOf(2), 3: coloursOf(3) };

  return {
    mesh,
    /**
     * Draws the dogs that the eye sees, up to `distance` m away; without a `frustum` on all sides.
     * Who walks within `clear` m of the eye is not drawn (REQ-061), so their dog is not either: its
     * leash would hang in the air.
     */
    update(
      dogs: readonly DogView[],
      heightAt: (x: number, z: number) => number,
      eye: { readonly x: number; readonly z: number },
      frustum?: SphereTest,
      distance = DOG_DISTANCE,
      clear = 0,
    ) {
      const items: { dog: DogView; x: number; y: number; z: number }[] = [];
      let places = most;
      for (const dog of dogs) {
        const { x, z, shown, holder } = dog;
        if (!shown) continue;
        if (places-- === 0) break;
        if (Math.hypot(x - eye.x, z - eye.z) > distance) continue;
        if (Math.hypot(holder.x - eye.x, holder.z - eye.z) < clear) continue;
        items.push({ dog, x, y: heightAt(x, z), z });
      }
      mesh.count = packInstances(
        items,
        eye,
        frustum,
        distance,
        RADIUS,
        ({ dog, x, y, z }, slot) => {
          const { breed, look, heading, holder } = dog;
          const limbs = limbsOf(dog);
          matrix.makeRotationFromEuler(turn.set(0, heading, 0));
          mesh.setMatrixAt(slot, matrix.setPosition(x, y, z));
          legs.setXYZW(slot, ...limbs.legs);
          bodies.setXYZW(slot, limbs.head, limbs.tail, limbs.lean, breed);
          const choice = colours[breed];
          const { r, g, b } = choice[createRng(mixSeed(88, look)).int(choice.length)] as Color;
          coats.setXYZ(slot, r, g, b);
          const lead = leadOf(dog, limbs, heightAt(holder.x, holder.z) - y);
          const { hand, collar } = lead;
          hands.setXYZW(slot, hand.x, hand.y, hand.z, dog.state === "loose" ? -1 : lead.sag);
          bends.setXYZW(slot, ...lead.bends[0], ...lead.bends[1]);
          collars.setXYZ(slot, collar.x, collar.y, collar.z);
        },
      );
      mesh.visible = mesh.count > 0;
      for (const buffer of buffers) uploadSlots(buffer, 0, mesh.count);
    },
    /** Frees what the graphics card holds (REQ-080). */
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
