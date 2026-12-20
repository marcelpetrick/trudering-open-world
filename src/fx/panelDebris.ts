// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Box3,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Quaternion,
  Vector3,
  type Object3D,
} from "three";
import type { CarState } from "../car/physics";
import type { PanelName } from "../car/damage";
import { stepDebris, type Debris, type GroundHeight } from "./debris";
import { createRandom } from "./random";

const PANEL_SECONDS = 30;
const MAX_PANELS = 12;
const SHARDS_PER_PANE = 18;
const MAX_SHARDS = 108;
const SHARD_SECONDS = 2;

interface Piece {
  readonly object: Group;
  readonly original: Quaternion;
  readonly flat: Quaternion;
  age: number;
  motion: Debris;
}

interface Shard {
  readonly scale: number;
  age: number;
  motion: Debris;
}

type Motion = Pick<CarState, "heading" | "speed" | "x" | "z">;

export function createPanelDebris(parent: Object3D, groundAt: GroundHeight) {
  const random = createRandom(727);
  const panels: Piece[] = [];
  let shards: Shard[] = [];
  const glass = new BufferGeometry().setAttribute(
    "position",
    new Float32BufferAttribute([-0.5, 0, 0, 0.4, -0.3, 0.06, 0.09, 0.65, 0.03], 3),
  );
  glass.computeVertexNormals();
  const scatter = new InstancedMesh(
    glass,
    new MeshPhysicalMaterial({
      color: 0xa2c8d8,
      metalness: 0.7,
      roughness: 0.17,
      side: DoubleSide,
    }),
    MAX_SHARDS,
  );
  scatter.name = "window shards";
  scatter.count = 0;
  scatter.frustumCulled = false;
  parent.add(scatter);
  const axis = new Vector3(1, 0.24, 0.6).normalize();
  const right = new Vector3(0, 0, 1);
  const tumble = new Quaternion();
  const matrix = new Matrix4();
  const position = new Vector3();
  const scale = new Vector3();
  const bounds = new Box3();

  function throwFrom(origin: Vector3, car: Motion, lift: number, kick: number): Debris {
    const dx = origin.x - car.x;
    const dz = origin.z - car.z;
    const length = Math.hypot(dx, dz) || 1;
    return {
      x: origin.x,
      y: origin.y,
      z: origin.z,
      vx: (dx / length + random() - 0.5) * kick + Math.sin(car.heading) * car.speed * 0.26,
      vy: lift,
      vz: (dz / length + random() - 0.5) * kick + Math.cos(car.heading) * car.speed * 0.26,
      spin: 3 + random() * 5,
      angle: 0,
    };
  }

  function discard(piece: Piece): void {
    parent.remove(piece.object);
    piece.object.traverse((child) => {
      if (child instanceof Mesh) child.geometry.dispose();
    });
  }

  function uploadShards() {
    shards.forEach(({ motion, scale: size }, i) => {
      tumble.setFromAxisAngle(axis, motion.angle);
      matrix.compose(position.set(motion.x, motion.y, motion.z), tumble, scale.setScalar(size));
      scatter.setMatrixAt(i, matrix);
    });
    scatter.count = shards.length;
    scatter.instanceMatrix.needsUpdate = true;
  }

  return {
    get count() {
      return panels.length;
    },
    get shards() {
      return shards.length;
    },
    detach(name: PanelName, hinge: Group, car: Motion) {
      hinge.updateWorldMatrix(true, true);
      const object = hinge.clone();
      object.name = name + " debris";
      // Clone the current torn shape. Restoring the car later must not pull the debris straight.
      object.traverse((child) => {
        if (child instanceof Mesh) child.geometry = child.geometry.clone();
      });
      hinge.matrixWorld.decompose(object.position, object.quaternion, object.scale);
      const center = bounds.setFromObject(object).getCenter(new Vector3());
      const mass = new Group();
      mass.name = object.name;
      mass.position.copy(center);
      mass.quaternion.copy(object.quaternion);
      object.position.sub(center).applyQuaternion(mass.quaternion.clone().invert());
      object.quaternion.identity();
      mass.add(object);
      parent.add(mass);
      const original = mass.quaternion.clone();
      const upright =
        name.startsWith("front") || name.startsWith("rear") || name.startsWith("wing");
      const flat = original
        .clone()
        .multiply(new Quaternion().setFromAxisAngle(right, upright ? Math.PI / 2 : 0));
      panels.push({
        object: mass,
        original,
        flat,
        age: 0,
        motion: throwFrom(center, car, 0.85, 1.4),
      });
      for (const oldest of panels.splice(0, panels.length - MAX_PANELS)) discard(oldest);
    },
    shatter(pane: Mesh, car: Motion) {
      pane.updateWorldMatrix(true, false);
      const origin = bounds.setFromObject(pane).getCenter(new Vector3());
      for (let i = 0; i < SHARDS_PER_PANE; i++) {
        const at = origin
          .clone()
          .add(
            new Vector3((random() - 0.5) * 0.54, (random() - 0.5) * 0.3, (random() - 0.5) * 0.46),
          );
        shards.push({
          age: 0,
          motion: throwFrom(at, car, 0.15 + random() * 1.2, 1.8),
          scale: 0.026 + random() * 0.082,
        });
      }
      shards = shards.slice(-MAX_SHARDS);
      uploadShards();
    },
    step(seconds: number) {
      for (const piece of panels) {
        piece.age += seconds;
        if (piece.age >= PANEL_SECONDS) continue;
        piece.motion = stepDebris(piece.motion, seconds, (x, z) => groundAt(x, z) + 0.065);
        const { x, y, z, angle, spin } = piece.motion;
        piece.object.position.set(x, y, z);
        tumble.setFromAxisAngle(axis, angle);
        piece.object.quaternion.copy(piece.original).multiply(tumble);
        // Flat contact when the spin dies, with a damped change as it bounces.
        piece.object.quaternion.slerp(piece.flat, 1 - Math.min(1, Math.abs(spin) / 2));
      }
      while (panels[0] && panels[0].age >= PANEL_SECONDS) {
        discard(panels[0]);
        panels.shift();
      }
      for (const shard of shards) {
        shard.age += seconds;
        shard.motion = stepDebris(shard.motion, seconds, groundAt);
      }
      shards = shards.filter(({ age }) => age < SHARD_SECONDS);
      uploadShards();
    },
  };
}
