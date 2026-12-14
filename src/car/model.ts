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
import type { CarState } from "./physics";

const TIRE_RADIUS = 0.32;
const HALF_TRACK = 0.78;
const HALF_WHEELBASE = 1.3;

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

  function addMesh(
    parent: Group,
    name: string,
    geometry: BoxGeometry | CylinderGeometry | ExtrudeGeometry,
    material: MeshStandardMaterial,
    x = 0,
    y = 0,
    z = 0,
  ): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  addMesh(root, "beveled-body", bodyGeometry(), paint);
  addMesh(root, "cabin-glass", cabinGeometry(), glass);
  addMesh(root, "roof", roofGeometry(), paint, 0, 0.03);
  addMesh(root, "front-grille", new BoxGeometry(0.73, 0.12, 0.03), trim, 0, 0.56, 2.035);
  addMesh(root, "rear-bumper", new BoxGeometry(1.43, 0.12, 0.03), trim, 0, 0.42, -2.035);

  const lamp = new BoxGeometry(0.31, 0.12, 0.04);
  const marker = new BoxGeometry(0.12, 0.08, 0.16);
  const mirrorMount = new BoxGeometry(0.14, 0.036, 0.055);
  const pillar = new BoxGeometry(0.036, 0.47, 0.075);
  const sill = new BoxGeometry(0.042, 0.06, 1.65);
  for (const side of [-1, 1]) {
    addMesh(root, "headlight", lamp, headlight, side * 0.57, 0.662, 2.03);
    addMesh(root, "taillight", lamp, taillight, side * 0.57, 0.71, -2.03);
    addMesh(root, "wing-mirror", marker, trim, side * 0.84, 1.04, 0.46);
    addMesh(root, "mirror-mount", mirrorMount, trim, side * 0.75, 1.021, 0.46);
    addMesh(root, "window-pillar", pillar, paint, side * 0.715, 1.17, -0.53);
    addMesh(root, "side-sill", sill, trim, side * 0.843, 0.3, 0);
  }

  const tire = new CylinderGeometry(TIRE_RADIUS, TIRE_RADIUS, 0.19, 24).rotateZ(Math.PI / 2);
  const rim = new CylinderGeometry(0.194, 0.194, 0.022, 20).rotateZ(Math.PI / 2);
  const center = new CylinderGeometry(0.066, 0.066, 0.032, 14).rotateZ(Math.PI / 2);
  const slot = new BoxGeometry(0.015, 0.079, 0.031);

  const wheels: CarWheel[] = [];
  for (const axle of [-1, 1]) {
    for (const side of [-1, 1]) {
      const front = axle > 0;
      const steering = new Group();
      steering.name = `wheel-${front ? "front" : "rear"}-${side > 0 ? "left" : "right"}`;
      steering.position.set(side * HALF_TRACK, TIRE_RADIUS, axle * HALF_WHEELBASE);

      const rolling = new Group();
      steering.add(rolling);
      root.add(steering);
      addMesh(rolling, "tire", tire, rubber);
      addMesh(rolling, "rim", rim, alloy, side * 0.095);
      addMesh(rolling, "hub-cap", center, alloy, side * 0.104);
      for (let index = 0; index < 5; index += 1) {
        const angle = (index * Math.PI * 2) / 5;
        const cutout = addMesh(
          rolling,
          "hub-slot",
          slot,
          trim,
          side * 0.107,
          Math.cos(angle) * 0.125,
          Math.sin(angle) * 0.125,
        );
        cutout.rotation.x = angle;
      }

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
