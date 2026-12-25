// SPDX-License-Identifier: GPL-3.0-or-later
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Object3D,
} from "three";
import type { PanelName } from "../car/damage";
import type { PointXZ } from "../car/collision";
import { wayOf, type MovingCar } from "../npc/collision";
import { stepDebris, type Debris, type GroundHeight } from "./debris";
import { createRandom } from "./random";

const PANEL_SECONDS = 30;
const MAX_PANELS = 12;
const SHARDS_PER_PANE = 18;
const MAX_SHARDS = 108;
const SHARD_SECONDS = 2;
/** REQ-039: size (m) of a panel knocked off a thrown car, and its spread of speed (m/s). */
const NPC_PANEL: readonly [number, number, number] = [0.9, 0.04, 0.6];
const NPC_PANEL_SPREAD = 3;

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

/** The crash that tore a panel off: its normal (towards the car), speed in m/s, and the car just before it. */
export interface PanelHit {
  readonly normal: PointXZ;
  readonly impactSpeed: number;
  readonly car: MovingCar;
}

const DOORS = new Set<PanelName>(["frontLeft", "frontRight", "rearLeft", "rearRight"]);
/** Share of the impact speed that pushes a door, and the limits of that push (m/s). */
const DOOR_PUSH = 0.25;
const MIN_DOOR_PUSH = 4;
const MAX_DOOR_PUSH = 8;

/**
 * REQ-038: a torn-off door keeps the car's full velocity, flies outwards from its side with a
 * share of the impact speed (4 to 8 m/s), gets the push of the hit along the car, and spins.
 */
export function doorLaunch(name: PanelName, hit: PanelHit) {
  const { car } = hit;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const side = name.endsWith("Left") ? 1 : -1;
  const out = Math.min(MAX_DOOR_PUSH, Math.max(MIN_DOOR_PUSH, DOOR_PUSH * hit.impactSpeed));
  const along = (hit.normal[0] * sin + hit.normal[1] * cos) * DOOR_PUSH * hit.impactSpeed;
  const [wayX, wayZ] = wayOf(car);
  return {
    vx: wayX * car.speed + sin * along + side * cos * out,
    vy: 2.5 + 0.04 * hit.impactSpeed,
    vz: wayZ * car.speed + cos * along - side * sin * out,
    spin: 6 + 0.2 * hit.impactSpeed,
  };
}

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
  /** One material per paint of the panels of thrown cars. */
  const paints = new Map<number, MeshStandardMaterial>();

  function throwFrom(origin: Vector3, car: MovingCar, lift: number, kick: number): Debris {
    const dx = origin.x - car.x;
    const dz = origin.z - car.z;
    const length = Math.hypot(dx, dz) || 1;
    const [wayX, wayZ] = wayOf(car);
    return {
      x: origin.x,
      y: origin.y,
      z: origin.z,
      vx: (dx / length + random() - 0.5) * kick + wayX * car.speed * 0.26,
      vy: lift,
      vz: (dz / length + random() - 0.5) * kick + wayZ * car.speed * 0.26,
      spin: 3 + random() * 5,
      angle: 0,
    };
  }

  function addPanel(object: Group, original: Quaternion, flat: Quaternion, motion: Debris) {
    parent.add(object);
    panels.push({ object, original, flat, age: 0, motion });
    for (const oldest of panels.splice(0, panels.length - MAX_PANELS)) discard(oldest);
  }

  /** Shards of one pane around its centre. */
  function shardsAt(origin: { x: number; y: number; z: number }, car: MovingCar) {
    for (let i = 0; i < SHARDS_PER_PANE; i++) {
      const at = new Vector3(
        origin.x + (random() - 0.5) * 0.54,
        origin.y + (random() - 0.5) * 0.3,
        origin.z + (random() - 0.5) * 0.46,
      );
      shards.push({
        age: 0,
        motion: throwFrom(at, car, 0.15 + random() * 1.2, 1.8),
        scale: 0.026 + random() * 0.082,
      });
    }
    shards = shards.slice(-MAX_SHARDS);
    uploadShards();
  }

  function discard(piece: Piece): void {
    parent.remove(piece.object);
    piece.object.traverse((child) => {
      if (child instanceof Mesh) (child as Mesh).geometry.dispose();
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
    /** Name and centre of each piece; resting once it lies still on the ground. */
    get pieces() {
      return panels.map(({ object, motion }) => ({
        name: object.name.replace(/ debris$/, ""),
        x: motion.x,
        y: motion.y,
        z: motion.z,
        resting: motion.vx === 0 && motion.vy === 0 && motion.vz === 0,
      }));
    },
    /** A hit makes a door fly off (doorLaunch); other panels and doors without one drop. */
    detach(name: PanelName, hinge: Group, car: MovingCar, hit?: PanelHit) {
      hinge.updateWorldMatrix(true, true);
      const object = hinge.clone();
      object.name = name + " debris";
      // Clone the current torn shape. Restoring the car later must not pull the debris straight.
      object.traverse((child) => {
        if (child instanceof Mesh) {
          const mesh = child as Mesh;
          mesh.geometry = mesh.geometry.clone();
        }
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
      const original = mass.quaternion.clone();
      const upright =
        name.startsWith("front") || name.startsWith("rear") || name.startsWith("wing");
      const flat = original
        .clone()
        .multiply(new Quaternion().setFromAxisAngle(right, upright ? Math.PI / 2 : 0));
      const motion = throwFrom(center, car, 0.85, 1.4);
      addPanel(
        mass,
        original,
        flat,
        hit && DOORS.has(name) ? { ...motion, ...doorLaunch(name, hit) } : motion,
      );
    },
    shatter(pane: Mesh, car: MovingCar) {
      pane.updateWorldMatrix(true, false);
      shardsAt(bounds.setFromObject(pane).getCenter(new Vector3()), car);
    },
    /** REQ-039: the shards of a pane of a thrown car, around the centre of the pane. */
    shardsAt,
    /**
     * REQ-039: a panel knocked off a thrown car. It flies on with the car's velocity, a little
     * spread and a hop, in the car's paint (sRGB hex).
     */
    npcPanel(
      at: { x: number; y: number; z: number },
      velocity: { vx: number; vy: number; vz: number },
      paint: number,
    ) {
      let material = paints.get(paint);
      if (!material) {
        material = new MeshStandardMaterial({ color: paint, roughness: 0.4, metalness: 0.3 });
        paints.set(paint, material);
      }
      const mass = new Group();
      mass.name = "npc panel debris";
      mass.position.set(at.x, at.y, at.z);
      mass.add(new Mesh(new BoxGeometry(...NPC_PANEL), material));
      const original = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), random() * Math.PI);
      mass.quaternion.copy(original);
      addPanel(mass, original, original.clone(), {
        x: at.x,
        y: at.y,
        z: at.z,
        vx: velocity.vx + (random() - 0.5) * NPC_PANEL_SPREAD,
        vy: Math.max(0, velocity.vy) + 2 + random() * 1.5,
        vz: velocity.vz + (random() - 0.5) * NPC_PANEL_SPREAD,
        spin: 6 + random() * 4,
        angle: 0,
      });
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
