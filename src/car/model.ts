// SPDX-License-Identifier: GPL-3.0-or-later
import {
  BoxGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { BufferGeometry } from "three";
import type { CarState } from "./physics";

const TIRE_RADIUS = 0.32;
const HALF_TRACK = 0.78;
const HALF_WHEELBASE = 1.3;

/** Parts that cast a shadow: the mover shadow map is redrawn every frame, one call each. */
const SHADOW_CASTERS = new Set(["paint", "glass", "tire"]);

/** A part of a merged mesh: geometry, then x, y, z and a turn about x in radians. */
type Part = [geometry: BufferGeometry, x?: number, y?: number, z?: number, turn?: number];

export interface CarWheel {
  readonly steering: Group;
  readonly rolling: Group;
  readonly front: boolean;
}

export interface CarModel {
  readonly root: Group;
  readonly wheels: readonly CarWheel[];
}

function extrudeProfile(profile: Shape, width: number, bevel: number): ExtrudeGeometry {
  const geometry = new ExtrudeGeometry(profile, {
    depth: width,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  return geometry.translate(0, 0, -width / 2).rotateY(-Math.PI / 2);
}

function bodyGeometry(): ExtrudeGeometry {
  // Profile coordinates are forward distance and height above the road.
  const profile = new Shape();
  profile.moveTo(-2, 0.35);
  profile.lineTo(-1.66, 0.25);
  profile.quadraticCurveTo(-1.7, 0.71, -1.3, 0.71);
  profile.quadraticCurveTo(-0.9, 0.71, -0.94, 0.25);
  profile.lineTo(0.94, 0.25);
  profile.quadraticCurveTo(0.9, 0.71, 1.3, 0.71);
  profile.quadraticCurveTo(1.7, 0.71, 1.66, 0.25);
  profile.lineTo(1.96, 0.31);
  profile.lineTo(2, 0.4);
  profile.lineTo(2, 0.65);
  profile.lineTo(1.86, 0.79);
  profile.lineTo(0.8, 0.92);
  profile.lineTo(-1.84, 0.92);
  profile.lineTo(-2, 0.79);
  profile.closePath();
  return extrudeProfile(profile, 1.62, 0.04);
}

function cabinGeometry(): ExtrudeGeometry {
  const profile = new Shape();
  profile.moveTo(-1.83, 0.91);
  profile.lineTo(0.86, 0.91);
  profile.lineTo(0.22, 1.41);
  profile.lineTo(-1.35, 1.44);
  profile.lineTo(-1.71, 1.33);
  profile.closePath();
  return extrudeProfile(profile, 1.35, 0.04);
}

function roofGeometry(): ExtrudeGeometry {
  const profile = new Shape();
  profile.moveTo(-1.71, 1.33);
  profile.lineTo(-1.35, 1.44);
  profile.lineTo(0.22, 1.41);
  profile.lineTo(0.3, 1.36);
  profile.lineTo(-1.4, 1.39);
  profile.closePath();
  return extrudeProfile(profile, 1.45, 0.025);
}

/** Builds the hatchback facing local +Z, with the origin at ground level. */
export function createCarModel(): CarModel {
  const root = new Group();
  root.name = "red-hatchback";

  const paint = new MeshStandardMaterial({ color: 0xc71930, roughness: 0.36, metalness: 0.16 });
  const glass = new MeshStandardMaterial({ color: 0x202c38, roughness: 0.22, metalness: 0.23 });
  const trim = new MeshStandardMaterial({ color: 0x252731, roughness: 0.68 });
  const rubber = new MeshStandardMaterial({ color: 0x181a21, roughness: 0.88 });
  const alloy = new MeshStandardMaterial({ color: 0xadb7c1, roughness: 0.4, metalness: 0.36 });
  const headlight = new MeshStandardMaterial({
    color: 0xfff0cf,
    emissive: 0xffd69a,
    emissiveIntensity: 0.32,
  });
  const taillight = new MeshStandardMaterial({
    color: 0xff2342,
    emissive: 0xff082d,
    emissiveIntensity: 0.35,
  });

  /** One mesh per material: each part is rotated about x, then moved to (x, y, z). */
  function addMerged(
    parent: Group,
    name: string,
    material: MeshStandardMaterial,
    parts: readonly Part[],
    x = 0,
  ): void {
    const geometry = mergeGeometries(
      parts.map(([part, px = 0, py = 0, pz = 0, turn = 0]) =>
        (part.index ? part.toNonIndexed() : part.clone()).rotateX(turn).translate(px, py, pz),
      ),
    );
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.position.x = x;
    mesh.castShadow = SHADOW_CASTERS.has(name);
    mesh.receiveShadow = true;
    parent.add(mesh);
  }

  const lamp = new BoxGeometry(0.31, 0.12, 0.04);
  const marker = new BoxGeometry(0.12, 0.08, 0.16);
  const mirrorMount = new BoxGeometry(0.14, 0.036, 0.055);
  const pillar = new BoxGeometry(0.036, 0.47, 0.075);
  const sill = new BoxGeometry(0.042, 0.06, 1.65);
  const sides = [-1, 1];
  addMerged(root, "paint", paint, [
    [bodyGeometry()],
    [roofGeometry(), 0, 0.03],
    ...sides.map((side): Part => [pillar, side * 0.715, 1.17, -0.53]),
  ]);
  addMerged(root, "glass", glass, [[cabinGeometry()]]);
  addMerged(root, "trim", trim, [
    [new BoxGeometry(0.73, 0.12, 0.03), 0, 0.56, 2.035],
    [new BoxGeometry(1.43, 0.12, 0.03), 0, 0.42, -2.035],
    ...sides.flatMap((side): Part[] => [
      [marker, side * 0.84, 1.04, 0.46],
      [mirrorMount, side * 0.75, 1.021, 0.46],
      [sill, side * 0.843, 0.3, 0],
    ]),
  ]);
  addMerged(
    root,
    "headlight",
    headlight,
    sides.map((side): Part => [lamp, side * 0.57, 0.662, 2.03]),
  );
  addMerged(
    root,
    "taillight",
    taillight,
    sides.map((side): Part => [lamp, side * 0.57, 0.71, -2.03]),
  );

  const tire = new CylinderGeometry(TIRE_RADIUS, TIRE_RADIUS, 0.19, 24).rotateZ(Math.PI / 2);
  const rim = new CylinderGeometry(0.194, 0.194, 0.022, 20).rotateZ(Math.PI / 2);
  const center = new CylinderGeometry(0.066, 0.066, 0.032, 14).rotateZ(Math.PI / 2);
  const slot = new BoxGeometry(0.015, 0.079, 0.031);
  const slots = [0, 1, 2, 3, 4].map((index): Part => {
    const angle = (index * Math.PI * 2) / 5;
    return [slot, 0, Math.cos(angle) * 0.125, Math.sin(angle) * 0.125, angle];
  });

  const wheels: CarWheel[] = [];
  for (const axle of [-1, 1]) {
    for (const side of sides) {
      const front = axle > 0;
      const steering = new Group();
      steering.name = `wheel-${front ? "front" : "rear"}-${side > 0 ? "left" : "right"}`;
      steering.position.set(side * HALF_TRACK, TIRE_RADIUS, axle * HALF_WHEELBASE);

      const rolling = new Group();
      steering.add(rolling);
      root.add(steering);
      addMerged(rolling, "tire", rubber, [[tire]]);
      addMerged(rolling, "rim", alloy, [
        [rim, side * 0.095],
        [center, side * 0.104],
      ]);
      addMerged(rolling, "hub-slots", trim, slots, side * 0.107);

      wheels.push({ steering, rolling, front });
    }
  }

  return { root, wheels };
}

/** Applies planar motion. Set root.position.y to the road height separately. */
export function updateCarModel(model: CarModel, state: CarState, dt: number): void {
  model.root.position.x = state.x;
  model.root.position.z = state.z;
  model.root.rotation.y = state.heading;

  for (const { steering, rolling, front } of model.wheels) {
    steering.rotation.y = front ? state.steerAngle : 0;
    rolling.rotation.x = (rolling.rotation.x + (state.speed * dt) / TIRE_RADIUS) % (2 * Math.PI);
  }
}
