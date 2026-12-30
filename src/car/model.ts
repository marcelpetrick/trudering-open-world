// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Shape,
  TorusGeometry,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import type { Material, Object3D } from "three";
import {
  restingBody,
  stepAirMotion,
  stepBodyMotion,
  stepGroundMotion,
  type BodyMotion,
  type GroundMotion,
} from "./bodyMotion";
import type { PointXZ } from "./collision";
import { addDecals, DECAL_PLACES, unfold, type Decals } from "./decals";
import { DENT_DEPTH, dentPositions, dentReaches } from "./dents";
import {
  CLEAN_WEAR,
  PANEL_NAMES,
  WHEEL_NAMES,
  dentDepth,
  panelState,
  type DamageState,
  type WearState,
  type WheelName,
} from "./damage";
import { buildCabin, createDoorLiner } from "./cabin";
import { createCarDrawing, type CarDrawing } from "./carDrawing";
import { splitShell } from "./panels";
import { buildDamageRig, showDamage, type DamageRig, type Separation } from "./surfaceDamage";
import { bodySway, wheelPose } from "./wheelDamage";
import type { Flight } from "./flight";
import { CAR_STEP_SECONDS, type CarState } from "./physics";
import { mirrorAtFlatAngles } from "./glass";
import { createReflectionMap } from "./reflections";
import { CAR_LENGTH, CAR_WIDTH, redHatchback, type VehicleSpec } from "./spec";

const TIRE_RADIUS = redHatchback.wheelRadius;
const HALF_TRACK = redHatchback.track / 2;
const HALF_WHEELBASE = redHatchback.wheelBase / 2;
/** Height of the point about which the body pitches and rolls. */
const PIVOT_HEIGHT = 0.45;
/** Corners closer than this (m) count as one when the edges are rounded. */
const WELD = 0.01;
/** The painted body is a little narrower than the collision box; mirrors and lips fill the rest. */
const BODY_WIDTH = CAR_WIDTH - 0.04;
/** Wheel arch: radius about the axle, the sill height there and the matching angle and reach. */
const ARCH_RADIUS = 0.42;
const SILL_HEIGHT = 0.27;
const ARCH_ANGLE = Math.asin((SILL_HEIGHT - TIRE_RADIUS) / ARCH_RADIUS);
const ARCH_REACH = ARCH_RADIUS * Math.cos(ARCH_ANGLE);
const TAIL_GLOW = 0.3;
/**
 * Longest inner edge (m) of the flat painted flanks, and of the straight runs of their outline.
 * A dent (radius 1.5 m, see dents.ts) anywhere on a door or wing moves the paint around it.
 */
const PANEL_EDGE = 0.2;
const BRAKE_GLOW = 4;

/** Parts that cast a shadow: the mover shadow map is redrawn every frame, one call each. */
const SHADOW_CASTERS = new Set(["paint", "glass", "tire"]);

/** A part of a merged mesh: geometry, x, y, z, a turn about x and a lean about z in radians. */
type Part = [
  geometry: BufferGeometry,
  x?: number,
  y?: number,
  z?: number,
  turn?: number,
  lean?: number,
];

export interface CarWheel {
  readonly name: WheelName;
  readonly steering: Group;
  readonly rolling: Group;
  readonly front: boolean;
}

/** The ground under a wheel. */
export interface WheelSpot {
  readonly x: number;
  readonly z: number;
  readonly height: number;
}

/** What updateCarModel remembers between frames to derive accelerations from the car state. */
export interface Motion {
  body: BodyMotion;
  ground?: GroundMotion | undefined;
  speed: number;
  heading: number;
  ready: boolean;
  seconds: number;
  /** Roll of the body from dangling wheels (A-35), added on top of the springs and slope. */
  sway: number;
  /** Where each wheel stood after the last fixed step, for the hop at a kerb (REQ-056). */
  spots?: readonly WheelSpot[] | undefined;
  /** Seconds that rideGround has moved the springs since the last frame. */
  ridden: number;
  /** REQ-067: the jump of the vehicle; undefined on the ground. */
  flight?: Flight | undefined;
}

/** Crash wear: the dentable body meshes with their first shape, and every material's look. */
export interface Wear {
  readonly shell: readonly Mesh[];
  readonly originals: Map<Mesh, { position: Float32Array; normal: Float32Array }>;
  readonly looks: readonly {
    material: MeshStandardMaterial;
    color: Color;
    emissive: Color;
    roughness: number;
    metalness: number;
    clearcoat: number;
  }[];
  /** The latest burn, from 0 (new) to 1 (a wreck). */
  burn: number;
  /** REQ-083: what the paint draws on itself. */
  readonly decals: Decals;
}

/** What moves with the wheels and the springs: shared by the red car and the buggy. */
export interface Chassis {
  readonly spec: VehicleSpec;
  /** Height of the point about which the body pitches and rolls. */
  readonly pivotHeight: number;
  /** The steering wheel in the cabin. */
  readonly steeringWheel: Object3D;
  readonly root: Group;
  /** Pitches and rolls on its springs. The four wheels are not part of it. */
  readonly body: Group;
  readonly wheels: readonly CarWheel[];
  /** Glows brighter while the brake pedal is pressed. */
  readonly taillight: MeshStandardMaterial;
  readonly motion: Motion;
}

export interface CarModel extends Chassis {
  readonly wear: Wear;
  readonly damageRig: DamageRig;
  /** Paints the window pillars, which have the paint as a vertex colour (cabin.ts). */
  readonly repaintPillars: (colour: Color) => void;
  /** Joins the parts for few draw calls (REQ-073). */
  readonly drawing: CarDrawing;
}

export function newMotion(): Motion {
  return { body: restingBody, speed: 0, heading: 0, ready: false, seconds: 0, sway: 0, ridden: 0 };
}

/** Fraction of the widest body width at a height and a distance along the car. */
function bodyFit(y: number, z: number): number {
  const shoulder = Math.max(0, (y - 0.55) / 0.45);
  const end = Math.max(0, (Math.abs(z) - 1.15) / 0.9);
  return 1 - 0.085 * shoulder ** 2 - 0.1 * end ** 2;
}

/** Fraction of the glasshouse width at a height: the sides lean in towards the roof. */
function cabinFit(y: number): number {
  return 1 - 0.28 * (Math.max(0, y - 0.9) / 0.55) ** 1.3;
}

/** Move every vertex, then shade smooth curves and keep creases sharp. */
function shape(
  geometry: BufferGeometry,
  move: (point: Vector3) => void,
  size?: { length: number; width: number },
): BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.getAttribute("position");
  const point = new Vector3();
  for (let index = 0; index < position.count; index++) {
    point.fromBufferAttribute(position, index);
    move(point);
    position.setXYZ(index, point.x, point.y, point.z);
  }
  if (size) {
    flat.computeBoundingBox();
    const { min, max } = flat.boundingBox as Box3;
    flat.scale(size.width / (max.x - min.x), 1, size.length / (max.z - min.z));
  }
  return toCreasedNormals(flat, 0.6, WELD);
}

function extrudeProfile(
  profile: Shape,
  width: number,
  bevel: number,
  steps = 4,
  slices = 1,
): ExtrudeGeometry {
  const geometry = new ExtrudeGeometry(profile, {
    depth: width,
    // Slices across the width give the panels vertices to dent (see dents.ts).
    steps: slices,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: steps,
    curveSegments: 8,
  });
  return geometry.translate(0, 0, -width / 2).rotateY(-Math.PI / 2);
}

/** Straight outline from the current point, in pieces of at most PANEL_EDGE. */
function lineInPieces(outline: Shape, x: number, y: number): void {
  const { x: fromX, y: fromY } = outline.currentPoint;
  const pieces = Math.ceil(Math.hypot(x - fromX, y - fromY) / PANEL_EDGE);
  for (let piece = 1; piece <= pieces; piece++) {
    outline.lineTo(fromX + ((x - fromX) * piece) / pieces, fromY + ((y - fromY) * piece) / pieces);
  }
}

/** Vertices with all their attribute values in a row (position first) and index triangles. */
interface IndexedPart {
  readonly vertices: number[][];
  readonly triangles: number[][];
}

/** One group of a non-indexed geometry, with vertices at the same position shared. */
function indexGroup(geometry: BufferGeometry, start: number, count: number): IndexedPart {
  const attributes = Object.values(geometry.attributes);
  const vertices: number[][] = [];
  const indexOf = new Map<string, number>();
  const triangles: number[][] = [];
  for (let vertex = start; vertex < start + count; vertex++) {
    const values = attributes.flatMap((attribute) =>
      Array.from({ length: attribute.itemSize }, (_, axis) => attribute.getComponent(vertex, axis)),
    );
    const key = values.slice(0, 3).join();
    if (!indexOf.has(key)) indexOf.set(key, vertices.push(values) - 1);
    if ((vertex - start) % 3 === 0) triangles.push([]);
    (triangles.at(-1) as number[]).push(indexOf.get(key) as number);
  }
  return { vertices, triangles };
}

/**
 * Cuts every inner edge longer than PANEL_EDGE in its middle, in both triangles that share it,
 * longest first. Outline edges (one triangle) stay whole, so the part stays joined to its
 * neighbours. Each pass cuts a triangle at most once, then counts the edges again.
 */
function splitInnerEdges({ vertices, triangles }: IndexedPart): void {
  const vertexAt = (index: number) => vertices[index] as [number, number, number, ...number[]];
  const size = (a: number, b: number) => {
    const [[ax, ay, az], [bx, by, bz]] = [vertexAt(a), vertexAt(b)];
    return Math.hypot(ax - bx, ay - by, az - bz);
  };
  for (;;) {
    const users = new Map<string, number[]>();
    triangles.forEach((triangle, index) => {
      triangle.forEach((a, corner) => {
        const b = triangle[(corner + 1) % 3] as number;
        const key = `${Math.min(a, b)},${Math.max(a, b)}`;
        users.set(key, [...(users.get(key) ?? []), index]);
      });
    });
    const long = [...users]
      .map(([key, sharing]) => {
        const [a = 0, b = 0] = key.split(",").map(Number);
        return { a, b, sharing, length: size(a, b) };
      })
      .filter(({ sharing, length }) => sharing.length === 2 && length > PANEL_EDGE)
      .sort((first, second) => second.length - first.length);
    if (long.length === 0) return;
    const cut = new Set<number>();
    for (const { a, b, sharing } of long) {
      if (sharing.some((index) => cut.has(index))) continue;
      const end = vertexAt(b);
      const middle =
        vertices.push(vertexAt(a).map((value, at) => (value + (end[at] as number)) / 2)) - 1;
      for (const index of sharing) {
        const triangle = triangles[index] as number[];
        // Turn the triangle so the cut edge comes first; that keeps its winding.
        const first = triangle.findIndex((vertex) => vertex !== a && vertex !== b) + 1;
        const [p, q, r] = [0, 1, 2].map((step) => triangle[(first + step) % 3]) as [
          number,
          number,
          number,
        ];
        triangles[index] = [p, middle, r];
        cut.add(index).add(triangles.push([middle, q, r]) - 1);
      }
    }
  }
}

/** Builds a non-indexed geometry with the given attributes from an indexed part. */
function partGeometry(like: BufferGeometry, { vertices, triangles }: IndexedPart): BufferGeometry {
  const geometry = new BufferGeometry();
  let offset = 0;
  for (const [name, { itemSize }] of Object.entries(like.attributes)) {
    const values = triangles.flat().flatMap((vertex) => {
      return (vertices[vertex] as number[]).slice(offset, offset + itemSize);
    });
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), itemSize));
    offset += itemSize;
  }
  return geometry;
}

/**
 * Gives the two flat side faces of an extrusion (its first group) inner vertices at most
 * PANEL_EDGE apart; its rounded edges (second group) stay as they are.
 */
function subdivideFlanks(geometry: ExtrudeGeometry): BufferGeometry {
  // ExtrudeGeometry always makes these two groups.
  type Group = (typeof geometry.groups)[number];
  const [flanks, edges] = geometry.groups as [Group, Group];
  const part = indexGroup(geometry, flanks.start, flanks.count);
  splitInnerEdges(part);
  const rounded = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const start = edges.start * attribute.itemSize;
    const values = attribute.array.slice(start, start + edges.count * attribute.itemSize);
    rounded.setAttribute(name, new BufferAttribute(values, attribute.itemSize));
  }
  return mergeGeometries([partGeometry(geometry, part), rounded]);
}

function bodyGeometry(): BufferGeometry {
  // Profile coordinates are forward distance and height above the road.
  const profile = new Shape();
  profile.moveTo(-1.95, 0.36);
  for (const axle of [-1, 1]) {
    // A round wheel arch, wide enough for the tyre inside the bevel that rounds its edge.
    lineInPieces(profile, axle * HALF_WHEELBASE - ARCH_REACH, 0.27);
    profile.absarc(
      axle * HALF_WHEELBASE,
      TIRE_RADIUS,
      ARCH_RADIUS,
      Math.PI - ARCH_ANGLE,
      ARCH_ANGLE,
      true,
    );
  }
  lineInPieces(profile, 1.92, 0.33);
  profile.lineTo(1.96, 0.42);
  profile.lineTo(1.96, 0.56);
  profile.quadraticCurveTo(1.94, 0.74, 1.6, 0.8);
  lineInPieces(profile, 0.8, 0.88);
  lineInPieces(profile, -1.8, 0.88);
  profile.quadraticCurveTo(-1.95, 0.8, -1.96, 0.66);
  lineInPieces(profile, -1.95, 0.36);
  return shape(
    subdivideFlanks(extrudeProfile(profile, 1.62, 0.09, 5, 8)),
    (point) => {
      point.x *= bodyFit(point.y, point.z);
    },
    { length: CAR_LENGTH - 0.02, width: BODY_WIDTH },
  );
}

function roofGeometry(): BufferGeometry {
  const profile = new Shape();
  profile.moveTo(-1.24, 1.4);
  profile.lineTo(-1.12, 1.45);
  profile.lineTo(0.14, 1.45);
  profile.lineTo(0.2, 1.4);
  profile.closePath();
  return shape(extrudeProfile(profile, 1.3, 0.03), (point) => {
    point.x *= cabinFit(point.y);
  });
}

/** A rounded rectangle in the x-y plane, extruded along z. */
function lampGeometry(width: number, height: number, depth: number): BufferGeometry {
  const [w, h, r] = [width / 2, height / 2, Math.min(width, height) * 0.3];
  const outline = new Shape();
  outline.moveTo(-w + r, -h);
  outline.lineTo(w - r, -h);
  outline.quadraticCurveTo(w, -h, w, -h + r);
  outline.lineTo(w, h - r);
  outline.quadraticCurveTo(w, h, w - r, h);
  outline.lineTo(-w + r, h);
  outline.quadraticCurveTo(-w, h, -w, h - r);
  outline.lineTo(-w, -h + r);
  outline.quadraticCurveTo(-w, -h, -w + r, -h);
  const geometry = new ExtrudeGeometry(outline, {
    depth,
    bevelSize: 0.012,
    bevelThickness: 0.012,
    bevelSegments: 2,
    curveSegments: 4,
  });
  return toCreasedNormals(geometry.translate(0, 0, -depth / 2), 0.6, WELD);
}

/** A tyre with round shoulders, built as a surface of revolution about the x axis. */
function tireGeometry(): BufferGeometry {
  const profile: [number, number][] = [
    [0.2, -0.085],
    [0.238, -0.092],
    [0.292, -0.09],
    [0.315, -0.07],
    [0.32, -0.045],
    [0.32, 0.045],
    [0.315, 0.07],
    [0.292, 0.09],
    [0.238, 0.092],
    [0.2, 0.085],
    [0.2, -0.085],
  ];
  return new LatheGeometry(
    profile.map(([radius, along]) => new Vector2(radius, along)),
    32,
  ).rotateZ(-Math.PI / 2);
}

/** The outer face of a rim, facing +x: a dished disc with five spokes and a centre cap. */
function rimParts(): Part[] {
  const dish: [number, number][] = [
    [0, 0.093],
    [0.05, 0.097],
    [0.062, 0.09],
    [0.07, 0.062],
    [0.17, 0.062],
    [0.2, 0.075],
    [0.2, 0.0],
  ];
  const face = new LatheGeometry(
    dish.map(([radius, along]) => new Vector2(radius, along)),
    24,
  ).rotateZ(-Math.PI / 2);
  const spoke = new BoxGeometry(0.03, 0.15, 0.045);
  const spokes = [0, 1, 2, 3, 4].map((index): Part => {
    const angle = (index * Math.PI * 2) / 5;
    return [spoke, 0.075, Math.cos(angle) * 0.12, Math.sin(angle) * 0.12, angle];
  });
  const lip: Part = [new TorusGeometry(0.2, 0.012, 6, 28).rotateY(Math.PI / 2), 0.083];
  return [[face], lip, ...spokes];
}

/** The dark brake disc behind the spokes, facing +x. */
function brakeDisc(): BufferGeometry {
  return new CylinderGeometry(0.17, 0.17, 0.02, 24).rotateZ(-Math.PI / 2).translate(0.045, 0, 0);
}

/** Builds the hatchback facing local +Z, with the origin at ground level. */
export function createCarModel(): CarModel {
  const root = new Group();
  root.name = "red-hatchback";
  const body = new Group();
  body.name = "body";
  body.position.y = PIVOT_HEIGHT;
  const shell = new Group();
  shell.position.y = -PIVOT_HEIGHT;
  body.add(shell);
  root.add(body);

  // The scene has no environment map: give the shiny parts a small sky to reflect.
  const envMap = createReflectionMap();
  const paint = new MeshPhysicalMaterial({
    color: 0xb8142c,
    roughness: 0.4,
    metalness: 0.45,
    clearcoat: 0.8,
    clearcoatRoughness: 0.08,
    side: DoubleSide,
    envMap,
    envMapIntensity: 0.6,
  });
  const decals = addDecals(paint, DECAL_PLACES.hatchback);
  const glass = new MeshPhysicalMaterial({
    color: 0x587383,
    roughness: 0.08,
    metalness: 0.28,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    envMap,
    envMapIntensity: 1.4,
  });
  mirrorAtFlatAngles(glass);
  const chrome = new MeshStandardMaterial({
    color: 0xf3f5f8,
    roughness: 0.12,
    metalness: 1,
    envMap,
    envMapIntensity: 1.1,
  });
  // Double-sided: the wheel-arch liners are seen from inside.
  const trim = new MeshStandardMaterial({ color: 0x1c1e25, roughness: 0.7, side: DoubleSide });
  const rubber = new MeshStandardMaterial({ color: 0x15171c, roughness: 0.9 });
  const alloy = new MeshStandardMaterial({
    side: DoubleSide,
    color: 0xa9b1bb,
    roughness: 0.3,
    metalness: 0.9,
    envMap,
    envMapIntensity: 1,
  });
  const headlight = new MeshStandardMaterial({
    color: 0xdfe6ee,
    emissive: 0xffe2a8,
    emissiveIntensity: 0.3,
    roughness: 0.15,
  });
  const taillight = new MeshStandardMaterial({
    color: 0xa5101f,
    emissive: 0xff1030,
    emissiveIntensity: TAIL_GLOW,
    roughness: 0.25,
  });

  /** One mesh per material: each part is leaned, turned about x, then moved to (x, y, z). */
  function addMerged(
    parent: Group,
    name: string,
    material: Material,
    parts: readonly Part[],
    x = 0,
  ): Mesh {
    const geometry = mergeGeometries(
      parts.map(([part, px = 0, py = 0, pz = 0, turn = 0, lean = 0]) =>
        (part.index ? part.toNonIndexed() : part.clone())
          .rotateZ(lean)
          .rotateX(turn)
          .translate(px, py, pz),
      ),
    );
    if (material === paint) unfold(geometry, { roof: 1.2 });
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.position.x = x;
    mesh.castShadow = SHADOW_CASTERS.has(name);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  const sides = [-1, 1];
  /** The x of the body surface on the given side, at a height and distance along the car. */
  const flank = (side: number, y: number, z = 0) => (side * BODY_WIDTH * bodyFit(y, z)) / 2;
  const mirrorCap = lampGeometry(0.1, 0.1, 0.18);
  const handle = new BoxGeometry(0.02, 0.022, 0.16);
  const archLip = new TorusGeometry(ARCH_RADIUS + 0.004, 0.016, 8, 28, Math.PI).rotateY(
    Math.PI / 2,
  );
  const archLiner = new CylinderGeometry(
    ARCH_RADIUS - 0.01,
    ARCH_RADIUS - 0.01,
    0.46,
    28,
    1,
    true,
    0,
    Math.PI,
  ).rotateZ(Math.PI / 2);

  const geometry = bodyGeometry();
  const split = splitShell(geometry);
  geometry.dispose();
  const fixed = addMerged(shell, "paint", paint, [[split.fixed], [roofGeometry(), 0, 0.03]]);
  const cabin = buildCabin(paint);
  shell.add(cabin.interior, cabin.structure, cabin.steering, cabin.driver);
  const damageRig = buildDamageRig(glass, cabin.steering, cabin.driver);
  const dentable = [fixed];
  const panels = damageRig.panels;
  for (const name of PANEL_NAMES) {
    const panel = panels[name];
    shell.add(panel.hinge);
    const side = name.endsWith("Left") ? 1 : -1;
    const surface = split.panels.get(name);
    if (surface) {
      // The seam follows the original curvature. Pull only the edges in the panel's plane.
      const centre = new Box3()
        .setFromBufferAttribute(surface.getAttribute("position") as BufferAttribute)
        .getCenter(new Vector3());
      surface.translate(-centre.x, -centre.y, -centre.z);
      surface.scale(
        name.startsWith("wing") || name.endsWith("Left") || name.endsWith("Right") ? 1 : 0.992,
        0.982,
        0.986,
      );
      surface.translate(centre.x, centre.y, centre.z);
      panel.surface = addMerged(panel.skin, name, paint, [[surface]]);
      dentable.push(panel.surface);
    } else {
      panel.surface = addMerged(panel.skin, name, paint, [[mirrorCap, side * 0.83, 1.0, 0.62]]);
      addMerged(panel.skin, "mirror stalk", trim, [
        [new BoxGeometry(0.1, 0.033, 0.045), side * 0.78, 0.962, 0.62],
      ]);
      addMerged(panel.skin, "mirror glass", chrome, [
        [lampGeometry(0.075, 0.061, 0.003), side * 0.836, 1, 0.516],
      ]);
    }
  }
  for (const side of sides) {
    const front = side > 0 ? "frontLeft" : "frontRight";
    const rear = side > 0 ? "rearLeft" : "rearRight";
    const wing = side > 0 ? "wingLeft" : "wingRight";
    for (const [name, z, length] of [
      [front, 0.25, 1.0],
      [rear, -0.83, 1.08],
    ] as const) {
      const { skin } = panels[name];
      const liner = createDoorLiner(side > 0, name === front);
      skin.add(liner, damageRig.glass[name].pane);
      dentable.push(
        liner,
        addMerged(skin, "chrome", chrome, [
          [new BoxGeometry(0.013, 0.018, length), flank(side, 0.86) + side * 0.01, 0.861, z],
          [handle, flank(side, 0.76) + side * 0.021, 0.768, z - 0.32],
        ]),
      );
    }
    for (const end of [1, -1]) {
      addMerged(end > 0 ? panels[wing].skin : shell, "trim", trim, [
        [archLip, flank(side, 0.45, end * 1.3) - side * 0.012, 0.32, end * HALF_WHEELBASE],
        [archLiner, side * 0.65, 0.32, end * HALF_WHEELBASE],
      ]);
    }
  }
  shell.add(damageRig.glass.windshield.pane);
  panels.boot.skin.add(damageRig.glass.rear.pane);
  // What is on the front and the rear moves with a dent there; else it would hang in the air.
  dentable.push(
    addMerged(panels.frontBumper.skin, "trim", trim, [
      [lampGeometry(1.0, 0.11, 0.05), 0, 0.57, 2.005],
      [lampGeometry(1.3, 0.1, 0.06), 0, 0.34, 2.0],
    ]),
    addMerged(panels.rearBumper.skin, "trim", trim, [
      [lampGeometry(1.5, 0.1, 0.05), 0, 0.4, -2.005],
    ]),
    addMerged(
      panels.frontBumper.skin,
      "chrome",
      chrome,
      [0.525, 0.57, 0.615].map((y): Part => [new BoxGeometry(0.9, 0.012, 0.012), 0, y, 2.04]),
    ),
  );
  addMerged(shell, "exhaust", chrome, [
    [new CylinderGeometry(0.03, 0.03, 0.09, 12).rotateX(Math.PI / 2), -0.52, 0.27, -2.0],
  ]);
  dentable.push(
    addMerged(
      panels.rearBumper.skin,
      "number plate",
      new MeshStandardMaterial({
        color: 0xd8dfe2,
        roughness: 0.4,
      }),
      [[lampGeometry(0.43, 0.085, 0.016), 0, 0.48, -2.025]],
    ),
    addMerged(
      panels.frontBumper.skin,
      "fog lenses",
      headlight,
      sides.map((side): Part => [lampGeometry(0.13, 0.042, 0.023), side * 0.67, 0.41, 2.026]),
    ),
    addMerged(
      shell,
      "headlight",
      headlight,
      sides.map((side): Part => [lampGeometry(0.36, 0.08, 0.06), side * 0.6, 0.66, 2.0]),
    ),
    addMerged(
      shell,
      "taillight",
      taillight,
      sides.map((side): Part => [lampGeometry(0.34, 0.13, 0.06), side * 0.6, 0.7, -2.0]),
    ),
  );

  const tire = tireGeometry();
  const disc = brakeDisc();
  const rim = rimParts();
  const wheels = WHEEL_NAMES.map((name): CarWheel => {
    const front = name.startsWith("front");
    const axle = front ? 1 : -1;
    const side = name.endsWith("Left") ? 1 : -1;
    const steering = new Group();
    steering.name = `wheel-${front ? "front" : "rear"}-${side > 0 ? "left" : "right"}`;
    steering.position.set(side * HALF_TRACK, TIRE_RADIUS, axle * HALF_WHEELBASE);

    const rolling = new Group();
    steering.add(rolling);
    root.add(steering);
    const outward = side > 0 ? 0 : Math.PI;
    addMerged(rolling, "tire", rubber, [[tire], [disc, 0, 0, 0, 0, outward]]);
    addMerged(
      rolling,
      "rim",
      alloy,
      rim.map(([part, px = 0, py = 0, pz = 0, turn = 0]): Part =>
        side > 0 ? [part, px, py, pz, turn] : [part.clone().rotateY(Math.PI), -px, py, -pz, turn],
      ),
    );

    return { name, steering, rolling, front };
  });

  const looks = [paint, glass, chrome, trim, rubber, alloy, headlight, taillight].map(
    (material) => ({
      material,
      color: material.color.clone(),
      emissive: material.emissive.clone(),
      roughness: material.roughness,
      metalness: material.metalness,
      clearcoat: material instanceof MeshPhysicalMaterial ? material.clearcoat : 0,
    }),
  );
  return {
    spec: redHatchback,
    pivotHeight: PIVOT_HEIGHT,
    steeringWheel: cabin.steering,
    root,
    body,
    wheels,
    taillight,
    motion: newMotion(),
    wear: { shell: dentable, originals: new Map(), looks, burn: 0, decals },
    damageRig,
    repaintPillars: cabin.repaint,
    drawing: createCarDrawing({ root, shell, wheels, rig: damageRig }),
  };
}

/**
 * The low far corner of each bumper on its skin, the turn about z that lifts it, and its lever
 * (m) from the hinge (REQ-038).
 */
const BUMPER_CORNERS = [
  ["frontBumper", new Vector3(0.772, 0.207, 1.772), 1],
  ["rearBumper", new Vector3(-0.772, 0.213, -1.772), -1],
] as const;
const BUMPER_LEVER = 1.5;
const corner = new Vector3();

/** Turns a loose bumper up until its corner is no lower than the road under the car. */
function settleBumpers(model: CarModel, wear: WearState): void {
  for (const [name, point, lift] of BUMPER_CORNERS) {
    if (panelState(wear.panels[name]) !== "loose") continue;
    const { hinge, skin } = model.damageRig.panels[name];
    for (let pass = 0; pass < 3; pass++) {
      skin.updateWorldMatrix(true, false);
      const height = model.root.worldToLocal(skin.localToWorld(corner.copy(point))).y;
      if (height >= 0) break;
      hinge.rotation.z -= (lift * height) / BUMPER_LEVER;
    }
  }
}

/** Height (m) of the dent centre above the road: about bumper and wing height. */
const DENT_HEIGHT = 0.6;
/** The colour of burnt paint and trim. */
const CHAR = new Color(0x0d0b0a);
const BLACK = new Color(0);

/**
 * Dents the body panels at a crash. The point and normal are world [x, z] (the normal points
 * from the obstacle to the car); the car is the pose at the crash. Returns the moved vertices.
 */
export function dentCarModel(
  model: Pick<CarModel, "wear">,
  car: Pick<CarState, "x" | "z" | "heading">,
  crash: { point: PointXZ; normal: PointXZ; impactSpeed?: number },
): number {
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const dx = crash.point[0] - car.x;
  const dz = crash.point[1] - car.z;
  const [nx, nz] = crash.normal;
  const centre = [dx * cos - dz * sin, DENT_HEIGHT, dx * sin + dz * cos] as const;
  const direction = [nx * cos - nz * sin, 0, nx * sin + nz * cos] as const;
  let moved = 0;
  for (const mesh of model.wear.shell) {
    const position = mesh.geometry.getAttribute("position");
    const normal = mesh.geometry.getAttribute("normal");
    let original = model.wear.originals.get(mesh);
    // A panel out of reach costs no copy and no upload (REQ-073).
    if (!dentReaches(original?.position ?? (position.array as Float32Array), centre)) continue;
    original ??= {
      position: (position.array as Float32Array).slice(),
      normal: (normal.array as Float32Array).slice(),
    };
    const depth = crash.impactSpeed === undefined ? DENT_DEPTH : dentDepth(crash.impactSpeed * 3.6);
    const crumple = mesh.name === "bonnet" || mesh.name.endsWith("Bumper");
    moved += dentPositions(
      position.array as Float32Array,
      normal.array as Float32Array,
      original.position,
      centre,
      direction,
      depth,
      crumple,
    );
    model.wear.originals.set(mesh, original);
    position.needsUpdate = true;
    normal.needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
  }
  return moved;
}

/** Darkens every material towards burnt black: 0 is new, 1 is a burnt-out wreck. */
export function setCarBurn(model: Pick<CarModel, "wear">, amount: number): void {
  model.wear.burn = amount;
  model.wear.decals.burn(amount, CHAR);
  for (const look of model.wear.looks) {
    const { material } = look;
    material.color.lerpColors(look.color, CHAR, amount);
    material.emissive.lerpColors(look.emissive, BLACK, amount);
    material.roughness = look.roughness + (1 - look.roughness) * amount;
    material.metalness = look.metalness * (1 - amount);
    if (material instanceof MeshPhysicalMaterial)
      material.clearcoat = look.clearcoat * (1 - amount);
  }
}

/** Paints the car (REQ-050); the paint stays through burning, repair and a new car. */
export function setCarPaint(
  model: Pick<CarModel, "wear"> & Partial<Pick<CarModel, "repaintPillars">>,
  hex: number,
): void {
  const [paint] = model.wear.looks;
  const colour = new Color(hex);
  paint?.color.copy(colour);
  model.repaintPillars?.(colour);
  model.wear.decals.paint(colour);
  setCarBurn(model, model.wear.burn);
}

/** Undoes every dent and the burn: the respawned car is new. */
export function repairCarModel(model: CarModel): void {
  restoreCarModel(model, 1);
  syncCarDamage(model, { health: 100, contacts: new Map() }, 0);
  setCarBurn(model, 0);
}

/**
 * Moves every dent the given share of the way back to the original shape (REQ-030): 0 keeps
 * it, 1 undoes it. The burn stays; a burnt wreck is never repaired.
 */
export function restoreCarModel(model: Pick<CarModel, "wear">, share: number): void {
  if (share >= 1) {
    for (const [mesh, original] of model.wear.originals) {
      const position = mesh.geometry.getAttribute("position");
      const normal = mesh.geometry.getAttribute("normal");
      (position.array as Float32Array).set(original.position);
      (normal.array as Float32Array).set(original.normal);
      position.needsUpdate = true;
      normal.needsUpdate = true;
      mesh.geometry.computeBoundingSphere();
    }
    model.wear.originals.clear();
    return;
  }
  if (share <= 0) return;
  for (const [mesh, original] of model.wear.originals) {
    const position = mesh.geometry.getAttribute("position");
    const normal = mesh.geometry.getAttribute("normal");
    const positions = position.array as Float32Array;
    const normals = normal.array as Float32Array;
    for (let i = 0; i < positions.length; i++) {
      const place = positions[i] as number;
      positions[i] = place + ((original.position[i] ?? 0) - place) * share;
      normals[i] = (normals[i] ?? 0) + ((original.normal[i] ?? 0) - (normals[i] ?? 0)) * share;
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
  }
}

/** The shortest signed angle from one heading to another. */
function turnBetween(from: number, to: number): number {
  return ((((to - from + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
}

/**
 * Applies planar motion and the body motion of the last dt seconds. Set root.position.y to
 * the road height separately.
 */
export function updateCarModel(model: Chassis, state: CarState, dt: number): void {
  model.root.position.x = state.x;
  model.root.position.z = state.z;
  model.root.rotation.y = state.heading;

  const steer = state.tyres?.roadSteer ?? state.steerAngle;
  model.steeringWheel.rotation.z = -3.7 * steer;
  for (const { steering, rolling, front } of model.wheels) {
    steering.rotation.y = front ? steer : 0;
    if (front || !state.tyres?.rearLocked) {
      rolling.rotation.x =
        (rolling.rotation.x + (state.speed * dt) / model.spec.wheelRadius) % (2 * Math.PI);
    }
  }

  const { motion } = model;
  // Speed along the car: in a spin it falls to 0 before the car slides on backwards.
  const along = state.speed * Math.cos(state.tyres?.slipAngle ?? 0);
  if (motion.ready && dt > 0) {
    const longAccel = (along - motion.speed) / dt;
    const yawRate = turnBetween(motion.heading, state.heading) / dt;
    motion.body = stepBodyMotion(
      motion.body,
      longAccel,
      state.tyres?.lateralAccel ?? state.speed * yawRate,
      dt,
      model.spec.suspension,
    );
  }
  motion.speed = along;
  motion.flight = state.flight;
  motion.heading = state.heading;
  motion.ready = true;
  // Nose up is a negative turn about x (the car faces +z). 0 - n avoids a negative zero.
  model.body.rotation.x = 0 - motion.body.pitch;
  model.body.rotation.z = motion.body.roll + motion.sway;
  model.taillight.emissiveIntensity = state.drive?.braking ? BRAKE_GLOW : TAIL_GLOW;
}

/** Applies panel poses, pane visibility, decals, bent and dangling wheels and the body sway. */
export function syncCarDamage(
  model: CarModel,
  damage: DamageState,
  seconds: number,
  separation?: Separation,
): void {
  const { motion } = model;
  motion.seconds += seconds;
  const wear = damage.wear ?? CLEAN_WEAR;
  // First, as a panel that comes off is copied as it is drawn.
  model.drawing.show(wear);
  showDamage(
    model.damageRig,
    wear,
    motion.seconds,
    motion.speed,
    model.wheels.find(({ front }) => front)?.steering.rotation.y ?? 0,
    separation,
  );
  settleBumpers(model, wear);
  poseWheels(model, wear);
  model.drawing.update();
  model.drawing.turn();
}

/** Camber, wobble and sway of bent and dangling wheels. */
export function poseWheels(model: Chassis, wear: WearState): void {
  // Every value is set, not added: this runs more than once in some frames.
  model.wheels.forEach(({ name, rolling, steering }) => {
    const side = Math.sign(steering.position.x);
    const pose = wheelPose(wear.wheels[name] ?? 0, rolling.rotation.x);
    // + 0 turns a negative zero into 0.
    steering.rotation.z = side * pose.camber + 0;
    rolling.rotation.z = pose.wobble;
    rolling.position.y = pose.lift;
    rolling.position.x = side * pose.shift;
  });
  const sway = bodySway(wear.wheels, model.wheels[0]?.rolling.rotation.x ?? 0);
  model.motion.sway = sway.roll;
  model.body.rotation.y = sway.yaw;
}

/** The wheels of a jumping body hang this far (m) below their place at rest. */
const DROOP = 0.14;
/** A rise within this run (m) is a kerb: in the world every kerb is a wall of 12 or 15 cm. */
const KERB_RUN = 0.01;
/** A lower step (m) is no kerb. */
const KERB_STEP = 0.02;
/** A wheel that moved farther (m) in one step did not roll there: the car was put there. */
const PUT_THERE = 3;
/** The full kick comes from this speed (m/s) on, and it is never faster than MAX_KICK (m/s). */
const FULL_KICK = 30 / 3.6;
const MAX_KICK = 2.4;

type GroundAt = (x: number, z: number) => number;

/**
 * Height (m) of the kerb that a wheel climbed on its way between two spots, or 0. It halves the way
 * and keeps the half that rises more, so a long slope is no kerb at any speed and at any angle.
 */
export function kerbStep(from: WheelSpot, to: WheelSpot, groundAt: GroundAt): number {
  let [low, high] = [from, to];
  let run = Math.hypot(to.x - from.x, to.z - from.z);
  while (run > KERB_RUN && high.height - low.height > KERB_STEP) {
    const [x, z] = [(low.x + high.x) / 2, (low.z + high.z) / 2];
    const middle = { x, z, height: groundAt(x, z) };
    if (middle.height - low.height > high.height - middle.height) high = middle;
    else low = middle;
    run /= 2;
  }
  return Math.max(0, high.height - low.height - run - KERB_STEP);
}

/**
 * Upward speed (m/s) that the body gets when its wheels climb kerbs of these heights in one step
 * (REQ-056): kerbHop for each metre of the mean height, less when it rolls slowly.
 */
export function kerbKick(
  steps: readonly number[],
  speed: number,
  { kerbHop }: Pick<VehicleSpec, "kerbHop">,
): number {
  const mean = steps.reduce((sum, step) => sum + step, 0) / steps.length;
  return Math.min(MAX_KICK, kerbHop * mean * Math.min(1, speed / FULL_KICK));
}

/** The ground under each wheel of a vehicle at this pose. */
function wheelSpots(
  wheels: readonly CarWheel[],
  { x, z, heading }: Pick<CarState, "x" | "z" | "heading">,
  groundAt: GroundAt,
): WheelSpot[] {
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  return wheels.map(({ steering: { position } }) => {
    // The same turn about y as root.rotation.y.
    const spot = {
      x: x + position.x * cos + position.z * sin,
      z: z - position.x * sin + position.z * cos,
    };
    return { ...spot, height: groundAt(spot.x, spot.z) };
  });
}

/** Height and slope of the ground between the wheels. */
function groundPose({ wheels, spec }: Chassis, spots: readonly WheelSpot[]) {
  const mean = (counts: (wheel: CarWheel) => boolean) =>
    spots.reduce(
      (sum, { height }, index) => sum + (counts(wheels[index] as CarWheel) ? height / 2 : 0),
      0,
    );
  const [left, right] = [
    mean(({ steering }) => steering.position.x > 0),
    mean(({ steering }) => steering.position.x <= 0),
  ];
  const [front, rear] = [mean((wheel) => wheel.front), mean((wheel) => !wheel.front)];
  return {
    heave: (left + right) / 2,
    pitch: Math.atan2(front - rear, spec.wheelBase),
    roll: Math.atan2(left - right, spec.track),
  };
}

/** Slowest speed (m/s) along the car for the angle of its path, so that a fall is no nosedive. */
const NOSE_SPEED = 8;

/** Moves the body on its path through the air (REQ-067); the wheels do not touch anything. */
function fly({ motion, spec }: Chassis, { y, climb }: Flight, dt: number): GroundMotion {
  const way = motion.speed < 0 ? -1 : 1;
  const pitch = way * Math.atan2(climb, Math.max(NOSE_SPEED, Math.abs(motion.speed)));
  const path = { y, climb, pitch };
  motion.spots = undefined;
  return (motion.ground = stepAirMotion(motion.ground, path, dt, spec.air.droop, spec.suspension));
}

/**
 * One fixed step of a vehicle that jumps at kerbs (REQ-056): the springs, and one kick for each
 * wheel that climbs a kerb in it. Call it after every step of the car, so that the jump does not
 * depend on the frame rate; groundCarModel then draws it.
 */
export function rideGround(model: Chassis, car: CarState, groundAt: GroundAt): void {
  const { motion, wheels, spec } = model;
  if (car.flight) {
    fly(model, car.flight, CAR_STEP_SECONDS);
    motion.ridden += CAR_STEP_SECONDS;
    return;
  }
  const spots = wheelSpots(wheels, car, groundAt);
  const [first, was] = [spots[0] as WheelSpot, motion.spots?.[0]];
  if (was && Math.hypot(first.x - was.x, first.z - was.z) > PUT_THERE) motion.ground = undefined;
  const before = (motion.ground && motion.spots) ?? spots;
  const steps = spots.map((spot, index) => kerbStep(before[index] as WheelSpot, spot, groundAt));
  const ground = stepGroundMotion(
    motion.ground,
    groundPose(model, spots),
    CAR_STEP_SECONDS,
    spec.suspension,
  );
  const heaveRate = ground.heaveRate + kerbKick(steps, Math.abs(car.speed), spec);
  motion.ground = { ...ground, heaveRate };
  motion.spots = spots;
  motion.ridden += CAR_STEP_SECONDS;
}

/**
 * Puts the car on the ground (REQ-017): root.position.y is the ground under the car centre,
 * each wheel rises or drops so its tyre touches the ground under it, and the body tilts by
 * the slope between the wheels. Call it after updateCarModel. With dt 0 the car was put there: it
 * rests on its springs.
 */
export function groundCarModel(model: Chassis, groundAt: GroundAt, dt = 0): void {
  const { root, body, wheels, motion, spec, pivotHeight } = model;
  const { x, z } = root.position;
  const { flight } = motion;
  if (flight) {
    const { heave, pitch, roll } = fly(model, flight, Math.max(0, dt - motion.ridden));
    motion.ridden = 0;
    root.position.y = flight.y;
    // The springs push the wheels down, square to the body.
    for (const { steering } of wheels)
      steering.position.y =
        spec.wheelRadius - spec.air.droop + steering.position.z * Math.tan(pitch);
    body.position.y = pivotHeight + heave - flight.y;
    body.rotation.x = 0 - (motion.body.pitch + pitch);
    body.rotation.z = motion.body.roll + motion.sway + roll;
    return;
  }
  const centre = groundAt(x, z);
  root.position.y = centre;
  const spots = wheelSpots(wheels, { x, z, heading: root.rotation.y }, groundAt);
  wheels.forEach(({ steering }, index) => {
    steering.position.y = spec.wheelRadius + ((spots[index] as WheelSpot).height - centre);
  });
  // What rideGround has not moved yet: all of it for a vehicle that does not jump or that stands.
  const left = Math.max(0, dt - motion.ridden);
  if (dt === 0 || left > CAR_STEP_SECONDS / 2) {
    motion.ground = stepGroundMotion(
      motion.ground,
      groundPose(model, spots),
      left,
      spec.suspension,
    );
    motion.spots = undefined;
  }
  motion.ridden = 0;
  const lift = (motion.ground as GroundMotion).heave - centre;
  if (spec.kerbHop > 0) {
    // A body that jumps lifts its wheels once the springs are all the way out.
    for (const { steering } of wheels)
      steering.position.y = Math.max(steering.position.y, spec.wheelRadius + lift - DROOP);
  }
  body.position.y = pivotHeight + lift;
  // Nose up is a negative turn about x; a higher left side is a positive turn about z.
  body.rotation.x = 0 - (motion.body.pitch + (motion.ground as GroundMotion).pitch);
  body.rotation.z = motion.body.roll + motion.sway + (motion.ground as GroundMotion).roll;
}
