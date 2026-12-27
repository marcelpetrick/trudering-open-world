// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-096, REQ-097: the splats of paint and the wet patches, as one mesh with one draw call. A mark on
 * the ground, a house, a fence or a wall is a grid of points on the surface. Where there is no surface
 * below a point, nothing shows, so no mark hangs over an edge. A tree, a post or a bench gets a few
 * small blobs instead.
 * The game loads it with the balloons (REQ-096); until then only the tests use it.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Mesh,
  MeshLambertMaterial,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { between, createRandom } from "../fx/random";
import { uploadSlots } from "../uploadSlots";
import type { Burst } from "./flight";
import type { ThrowSolids } from "./solids";

/** A tank fires at most 60 shots while its first mark stays. The newest mark takes the oldest place. */
export const MAX_MARKS = 64;
/** Points on each side of a mark. */
const SIDE = 7;
const POINTS = SIDE * SIDE;
const INDICES = (SIDE - 1) ** 2 * 6;
/** Seconds until a mark is gone; paint begins to fade 10 s before. */
const LIFE = { water: 12, paint: 130 };
/** A mark lies so far above its surface (m). */
const LIFT = 0.01;
/** The ball that looks for the surface below a point: its distance from it and its radius (m). */
const PROBE = { off: 0.1, radius: 0.15 };
const BLOB_PROBE = 0.3;
/** Finds only the surface that a blob lies on, not the ground beside a post. */
const CLOSE_PROBE = { off: 0.03, radius: 0.05 };
/**
 * Ground that is higher or lower than the mark by more (m) is another level, as beside a bridge. The
 * slope that SAME allows comes on top, for each metre from the middle.
 */
const STAIR = { high: 0.2, slope: 0.5 };
/** Two directions closer than this (cosine) belong to one surface. */
const SAME = 0.9;
/** The blobs lie so far (m) around the contact, to the side and up; half of their width is `size`. */
const BLOBS = {
  plant: { aside: 0.4, up: 0.45, size: [0.07, 0.17] },
  thing: { aside: 0.1, up: 0.4, size: [0.03, 0.06] },
} as const;
const WET = [0.012, 0.014, 0.016] as const;

type Vec3 = readonly [x: number, y: number, z: number];

const cross = ([ax, ay, az]: Vec3, [bx, by, bz]: Vec3): Vec3 => [
  ay * bz - az * by,
  az * bx - ax * bz,
  ax * by - ay * bx,
];

/** True when two directions belong to one surface. */
const alike = ([ax, ay, az]: Vec3, [bx, by, bz]: Vec3) => ax * bx + ay * by + az * bz > SAME;

/** Two directions along a surface, to the right and up; on level ground up is only a name. */
function frameOf(n: Vec3): readonly [u: Vec3, v: Vec3] {
  const level = Math.abs(n[1]) >= SAME;
  // The part of the x axis, or of the y axis, that lies in the surface.
  const [axis, along] = level ? [0, n[0]] : [1, n[1]];
  const length = Math.sqrt(1 - along * along);
  const [x, y, z] = n.map((share, i) => (Number(i === axis) - share * along) / length);
  const way: Vec3 = [x as number, y as number, z as number];
  return level ? [way, cross(n, way)] : [cross(way, n), way];
}

const VERTEX_HEAD = `attribute vec4 markPlace;
attribute vec4 markLook;
attribute vec2 markLife;
uniform float markTime;
varying vec3 vMarkAt;
varying float vMarkShare;
flat varying vec3 markTint;
flat varying vec2 markKind;
`;
const VERTEX = `
float markFar = length(mvPosition.xyz);
float markAge = markTime - markLife.x;
vMarkAt = markPlace.xyz;
markTint = markLook.rgb;
markKind = vec2(markPlace.w, markLook.a);
vMarkShare = markLife.y > 0.5
  ? 0.25 * clamp(1.0 - markAge / ${LIFE.water.toFixed(1)}, 0.0, 1.0)
  : 1.0 - smoothstep(${(LIFE.paint - 10).toFixed(1)}, ${LIFE.paint.toFixed(1)}, markAge);
vMarkShare *= 1.0 - smoothstep(250.0, 300.0, markFar);
// A little nearer to the camera on the same pixel: in front of the surface.
mvPosition.xyz *= 1.0 - min(0.04 / max(markFar, 0.01), 0.5);
gl_Position = projectionMatrix * mvPosition;
`;
const FRAGMENT_HEAD = `varying vec3 vMarkAt;
varying float vMarkShare;
flat varying vec3 markTint;
flat varying vec2 markKind;
float markHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float markNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(markHash(i), markHash(i + vec2(1.0, 0.0)), u.x),
    mix(markHash(i + vec2(0.0, 1.0)), markHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// How far a place is inside the splat; below 0 it is outside.
float markShape(vec2 at, float seed, float runs) {
  float far = length(at);
  vec2 way = at / max(far, 0.0001);
  if (runs < -0.5) return 0.7 + 0.28 * markNoise(way * 1.6 + seed * 37.0) - far;
  float shape = 0.3 + 0.34 * markNoise(way * 1.7 + seed * 37.0)
    + 0.16 * markNoise(way * 5.0 + seed * 91.0) - far;
  // Loose drops around it, at most one in each cell.
  vec2 cell = floor(at * 7.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 other = cell + vec2(float(x), float(y));
      vec2 middle = (other + 0.2 + 0.6 * vec2(markHash(other + seed * 13.0),
        markHash(other + seed * 29.0 + 5.0))) / 7.0;
      float size = 0.055 * markHash(other + seed * 53.0) * step(length(middle), 0.92);
      shape = max(shape, size - length(at - middle));
    }
  }
  // The paint runs down a wall in thin lines, each with a drop at its end.
  for (int i = 0; i < 5; i++) {
    float n = float(i);
    if (n >= runs) break;
    float beside = 0.56 * (markHash(vec2(n + 1.0, seed * 71.0)) - 0.5);
    float low = -0.5 - 0.42 * markHash(vec2(n + 7.0, seed * 43.0));
    float wide = 0.02 + 0.015 * markHash(vec2(n + 13.0, seed * 17.0));
    wide *= 1.0 + 0.7 * (1.0 - smoothstep(low, low + 0.15, at.y));
    shape = max(shape, wide - length(at - vec2(beside, clamp(at.y, low, 0.0))));
  }
  return shape;
}
`;
const FRAGMENT = `
float markInside = markShape(vMarkAt.xy, markKind.x, markKind.y);
float markSoft = max(fwidth(markInside), 0.0001);
float markCover = smoothstep(-markSoft, markSoft, markInside) * step(${SAME.toFixed(1)}, vMarkAt.z);
diffuseColor = vec4(markTint * (0.88 + 0.2 * markNoise(vMarkAt.xy * 5.0 + markKind.x * 19.0)),
  markCover * vMarkShare);
if (diffuseColor.a < 0.004) discard;
`;

type Shader = Pick<
  WebGLProgramParametersWithUniforms,
  "vertexShader" | "fragmentShader" | "uniforms"
>;

/** Puts code behind a part of a shader of three.js; throws when a new version has no such part. */
function behind(source: string, part: string, code: string): string {
  const include = `#include <${part}>`;
  if (!source.includes(include)) throw new Error(`The marks miss ${part} in the shader.`);
  return source.replace(include, () => include + code);
}

/** Turns the shader of the Lambert material into that of the marks, in place. */
export function patchMarkShader(shader: Shader, time: { value: number }): void {
  shader.uniforms.markTime = time;
  shader.vertexShader = VERTEX_HEAD + behind(shader.vertexShader, "project_vertex", VERTEX);
  shader.fragmentShader = FRAGMENT_HEAD + behind(shader.fragmentShader, "color_fragment", FRAGMENT);
}

function createMaterial(time: { value: number }) {
  const material = new MeshLambertMaterial({
    ...{ transparent: true, depthWrite: false },
    ...{ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
  });
  material.onBeforeCompile = (shader) => {
    patchMarkShader(shader, time);
  };
  material.customProgramCacheKey = () => "throw marks";
  return material;
}

/** Give it the same solids as the balls, so a mark ends where the thing ends that was hit. */
export function createMarks(solids: ThrowSolids) {
  const geometry = new BufferGeometry();
  const dynamic = (name: string, size: number) => {
    const attribute = new BufferAttribute(new Float32Array(MAX_MARKS * POINTS * size), size);
    attribute.setUsage(DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  };
  const position = dynamic("position", 3);
  const normal = dynamic("normal", 3);
  /** The place in the shape from -1 to 1, whether there is a surface, and the seed of the shape. */
  const place = dynamic("markPlace", 4);
  /** The colour, and the lines of paint that run down; -1 for a blob. */
  const look = dynamic("markLook", 4);
  /** Time of birth (s), and 1 for water. */
  const life = dynamic("markLife", 2);
  const attributes = [position, normal, place, look, life];
  // Every slot is in the index twice, so the marks on show are always one range of it, and the newest
  // one comes last and lies on top.
  const index = new BufferAttribute(new Uint16Array(2 * MAX_MARKS * INDICES), 1);
  index.setUsage(DynamicDrawUsage);
  geometry.setIndex(index);
  const time = { value: 0 };
  const mesh = new Mesh(geometry, createMaterial(time));
  mesh.name = "throw marks";
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.visible = false;
  // After the ground and the walls, before the smoke and the glass.
  mesh.renderOrder = -1;

  /** When each slot is gone (s). The marks first to next - 1 are in the range. */
  const gone = new Float64Array(MAX_MARKS);
  let first = 0;
  let next = 0;
  const color = new Color();

  function range() {
    mesh.visible = next > first;
    geometry.setDrawRange((first % MAX_MARKS) * INDICES, (next - first) * INDICES);
  }

  /** The surface below a place that is a little above it. */
  function surfaceAt([x, y, z]: Vec3, radius: number) {
    const depth = solids.touch(x, y, z, radius);
    const { nx, ny, nz } = solids.contact;
    return { depth, n: [nx, ny, nz] as Vec3 };
  }

  function putPoint(vertex: number, at: Vec3, n: Vec3, [u, v, on]: Vec3, seed: number) {
    position.setXYZ(vertex, ...at);
    normal.setXYZ(vertex, ...n);
    place.setXYZW(vertex, u, v, on, seed);
  }

  /** The grid of a mark; returns its triangles. */
  function putGrid(burst: Burst, size: number, start: number, seed: number): number[] {
    const n: Vec3 = [burst.nx, burst.ny, burst.nz];
    const [u, v] = frameOf(n);
    const triangles: number[] = [];
    for (let point = 0; point < POINTS; point++) {
      const [column, row] = [point % SIDE, Math.floor(point / SIDE)];
      const [a, b] = [(2 * column) / (SIDE - 1) - 1, (2 * row) / (SIDE - 1) - 1];
      const [across, up] = [(a * size) / 2, (b * size) / 2];
      const x = burst.x + u[0] * across + v[0] * up;
      const z = burst.z + u[2] * across + v[2] * up;
      const flat = burst.y + u[1] * across + v[1] * up;
      const y = burst.on === "ground" ? solids.groundAt(x, z) : flat;
      const over = (way: number): Vec3 => [x + n[0] * way, y + n[1] * way, z + n[2] * way];
      const below = surfaceAt(over(PROBE.off), PROBE.radius);
      const level = Math.abs(y - flat) < STAIR.high + STAIR.slope * Math.hypot(across, up);
      const on = Number(below.depth > 0 && alike(below.n, n) && level);
      putPoint(start + point, over(LIFT), n, [a, b, on], seed);
      if (column === SIDE - 1 || row === SIDE - 1) continue;
      const at = start + point;
      triangles.push(at, at + 1, at + SIDE + 1, at, at + SIDE + 1, at + SIDE);
    }
    return triangles;
  }

  /** Small blobs, each on the surface next to its own place; returns their triangles. */
  function putBlobs(burst: Burst, start: number, kind: keyof typeof BLOBS, seed: number): number[] {
    const { aside, up, size } = BLOBS[kind];
    const random = createRandom(seed);
    const n: Vec3 = [burst.nx, burst.ny, burst.nz];
    const [u, v] = frameOf(n);
    const triangles: number[] = [];
    const count = 5 + Math.floor(random() * 3);
    let at = start;
    for (let blob = 0; blob < count; blob++) {
      // The first one is where the balloon was.
      const far = blob === 0 ? 0 : Math.sqrt(random());
      const turn = between(random, 0, 2 * Math.PI);
      const [a, b] = [Math.cos(turn) * far * aside, Math.sin(turn) * far * up];
      const probe = [burst.x, burst.y, burst.z].map(
        (middle, i) =>
          middle + (u[i] as number) * a + (v[i] as number) * b + (n[i] as number) * PROBE.off,
      ) as [number, number, number];
      const half = between(random, size[0], size[1]);
      const { depth, n: out } = surfaceAt(probe, BLOB_PROBE);
      if (depth === 0) continue;
      const back = BLOB_PROBE - depth - LIFT;
      const [right, high] = frameOf(out);
      for (const [s, t] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        const corner = probe.map(
          (middle, i) =>
            middle -
            (out[i] as number) * back +
            ((right[i] as number) * s + (high[i] as number) * t) * half,
        ) as [number, number, number];
        putPoint(at, corner, out, [s, t, 1], random());
        at += 1;
      }
      triangles.push(at - 4, at - 3, at - 2, at - 4, at - 2, at - 1);
    }
    return triangles;
  }

  /** A point of a grid, or a blob with its four corners: is its surface still there? */
  function lies(vertex: number, blob: boolean): boolean {
    // The middle of a blob is between two corners that face each other.
    const other = vertex + (blob ? 2 : 0);
    const { off, radius } = blob ? CLOSE_PROBE : PROBE;
    const n: Vec3 = [normal.getX(vertex), normal.getY(vertex), normal.getZ(vertex)];
    const above = n.map(
      (share, i) =>
        (position.getComponent(vertex, i) + position.getComponent(other, i)) / 2 +
        share * (off - LIFT),
    ) as [number, number, number];
    const below = surfaceAt(above, radius);
    return below.depth > 0 && (blob || alike(below.n, n));
  }

  return {
    /** In no scene yet: whoever adds it compiles its shader first (REQ-073). */
    mesh,
    /** The marks whose time is not over. */
    get count() {
      let count = 0;
      for (let mark = first; mark < next; mark++)
        count += Number((gone[mark % MAX_MARKS] as number) > time.value);
      return count;
    },
    /** `size` is the width of the mark (m); the same seed gives the same shape. */
    add(burst: Burst, size: number, seed: number) {
      const slot = next % MAX_MARKS;
      const start = slot * POINTS;
      const random = createRandom(seed);
      const small = burst.on === "plant" || burst.on === "thing" ? burst.on : undefined;
      const triangles = small
        ? putBlobs(burst, start, small, seed)
        : putGrid(burst, size, start, random());
      const wet = burst.load === "water";
      // Paint runs on a wall and a steep roof, from 2 to 5 lines.
      const wall = Math.abs(burst.ny) < 0.5;
      const runs = small ? -1 : wall && !wet ? 2 + Math.floor(random() * 4) : 0;
      const { r, g, b } = wet ? color.setRGB(...WET) : color.setHex(burst.colour);
      for (let vertex = start; vertex < start + POINTS; vertex++) {
        look.setXYZW(vertex, r, g, b, runs);
        life.setXY(vertex, time.value, Number(wet));
      }
      for (const attribute of attributes) uploadSlots(attribute, start, POINTS);
      for (const at of [slot, slot + MAX_MARKS]) {
        // A triangle with one corner only has no area: the blobs need fewer than the grid.
        for (let i = 0; i < INDICES; i++) index.setX(at * INDICES + i, triangles[i] ?? start);
        uploadSlots(index, at * INDICES, INDICES);
      }
      gone[slot] = time.value + LIFE[burst.load];
      next += 1;
      first = Math.max(first, next - MAX_MARKS);
      range();
    },
    /**
     * Something within `radius` metres of a place has broken, fallen or bent: takes away what has no
     * surface below it any more. It never adds paint where there was none.
     */
    recheck(x: number, z: number, radius: number) {
      for (let mark = first; mark < next; mark++) {
        const start = (mark % MAX_MARKS) * POINTS;
        const blob = look.getW(start) < 0;
        const step = blob ? 4 : 1;
        let changed = false;
        for (let at = start; at <= start + POINTS - step; at += step) {
          const away = Math.hypot(position.getX(at) - x, position.getZ(at) - z);
          if (place.getZ(at) === 0 || away > radius || lies(at, blob)) continue;
          for (let corner = at; corner < at + step; corner++) place.setZ(corner, 0);
          changed = true;
        }
        if (changed) uploadSlots(place, start, POINTS);
      }
    },
    /** The time that has passed since the last picture (s). */
    update(seconds: number) {
      time.value += seconds;
      while (first < next && (gone[first % MAX_MARKS] as number) <= time.value) first += 1;
      range();
    },
    clear() {
      first = next;
      range();
    },
  };
}
