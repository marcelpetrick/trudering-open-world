// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The instanced meshes that draw many cars of all types (REQ-077): one for each level of detail,
 * near and far. Each level is one draw call.
 */
import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  Uint16BufferAttribute,
  Uint8BufferAttribute,
  type Material,
  type MeshPhysicalMaterial,
} from "three";
import { uploadSlots, type SlotBuffer } from "../uploadSlots";
import { LEVEL_COUNT, carForm } from "./carForms";
import { createCarMaterial, showType } from "./carMaterial";
import { CAR_SHAPES } from "./carShapes";
import { writeTransform } from "./instances";

/** A car is drawn at the far level from this distance (m) on. */
export const FAR_FROM = 20;
/** It goes back to the nearer level only this much (m) closer, so that it never flickers. */
export const FAR_BACK = 2;

/** The level of detail of a car this far away that had the level `before`. */
export function levelFor(distance: number, before = 0): number {
  return distance >= (before > 0 ? FAR_FROM - FAR_BACK : FAR_FROM) ? 1 : 0;
}

/** How a car stands and shines; angles in rad, lamps from 0 to 1. */
export interface CarPose {
  /** The turn of the wheels, and the steering angle of the front ones (to the left). */
  turn: number;
  steer: number;
  /** Nose down, and the lean to the right. */
  pitch: number;
  roll: number;
  brake: number;
  left: number;
  right: number;
  /** 1 with a driver in it, 2 while the driver flashes the headlights (REQ-078). */
  driver: number;
}

/** Parked: wheels straight, lamps off, nobody in it. */
export const STILL: Readonly<CarPose> = {
  ...{ turn: 0, steer: 0, pitch: 0, roll: 0 },
  ...{ brake: 0, left: 0, right: 0, driver: 0 },
};

/** The number plate of a car, as a value from 0 to 1. */
export const plateOf = (id: number): number => (Math.imul(id + 11, 0x9e3779b1) >>> 12) / 2 ** 20;

/** Colours in the working colour space, converted once. */
const paints = new Map<number, Color>();
export function paintColour(hex: number): Color {
  const known = paints.get(hex) ?? new Color(hex);
  paints.set(hex, known);
  return known;
}

/** The numbers of a car besides its place: type, paint, plate, pose and lamps. */
const NUMBERS = 13;

/**
 * The instance attributes of a car mesh, and how one car is written into them. They share one
 * buffer, so the cars of a frame are one upload and not five.
 */
export function carInstances(geometry: BufferGeometry, level: number, count: number) {
  const buffer = new InstancedInterleavedBuffer(new Float32Array(NUMBERS * count), NUMBERS);
  buffer.setUsage(DynamicDrawUsage);
  const add = (name: string, size: number, offset: number) => {
    const attribute = new InterleavedBufferAttribute(buffer, size, offset);
    geometry.setAttribute(name, attribute);
    return attribute;
  };
  const variants = add("instanceVariant", 1, 0);
  const colours = add("instancePaint", 3, 1);
  const plates = add("instancePlate", 1, 4);
  const poses = add("instancePose", 4, 5);
  const lamps = add("instanceLamps", 4, 9);
  return {
    /** What must be uploaded after a change. */
    buffer,
    look(slot: number, variant: number, paint: number, plate: number) {
      showType(level, variant);
      variants.setX(slot, variant);
      const { r, g, b } = paintColour(paint);
      colours.setXYZ(slot, r, g, b);
      plates.setX(slot, plate);
    },
    pose(slot: number, pose: Readonly<CarPose>) {
      poses.setXYZW(slot, pose.turn, pose.steer, pose.pitch, pose.roll);
      lamps.setXYZW(slot, pose.brake, pose.left, pose.right, pose.driver);
    },
  };
}

/**
 * The triangles of a level, for all types. The points are those of the first type: the shader reads
 * the others from its texture, and three.js needs some for the bounds. `piece` marks the lamps.
 */
export function carGeometry(level: number, variant = 0): BufferGeometry {
  const { positions, normals, pieces, index } = carForm(variant, level);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("piece", new Uint8BufferAttribute(pieces, 1));
  geometry.setIndex(new Uint16BufferAttribute(index, 1));
  return geometry;
}

export interface CarMesh extends ReturnType<typeof carInstances> {
  readonly mesh: InstancedMesh<BufferGeometry, MeshPhysicalMaterial>;
  /** Everything that must be uploaded for a slot. */
  readonly slots: readonly SlotBuffer[];
}

/** One mesh for each level, near first, for at most `count` cars each. */
export function createCarMeshes(name: string, count: number): CarMesh[] {
  return Array.from({ length: LEVEL_COUNT }, (_, level): CarMesh => {
    const geometry = carGeometry(level);
    const instances = carInstances(geometry, level, count);
    const mesh = new InstancedMesh(geometry, createCarMaterial(level), count);
    mesh.name = `${name} ${level}`;
    mesh.count = 0;
    // Instances are repacked while the camera moves, so cached bounds would be stale.
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    return { mesh, ...instances, slots: [mesh.instanceMatrix, instances.buffer] };
  });
}

/**
 * REQ-082: at most so many damaged cars have a shape of their own at the same time, those of the
 * traffic, the parked ones and the police together. Each one is a draw call.
 */
export const OWN_SHAPES = 8;

/** Below every ground (m): a car there is drawn, and nobody sees it. */
export const UNSEEN = -500;

/**
 * REQ-073: puts a car deep below the ground into each level that has none, until the returned
 * function runs. The first picture does so while the game loads. Then the first car close by finds
 * its shader, its buffers and the points of all types on the graphics card.
 */
export function drawUnseen(meshes: readonly CarMesh[]): () => void {
  meshes.forEach((_, level) => {
    CAR_SHAPES.forEach((_, variant) => {
      showType(level, variant);
    });
  });
  const empty = meshes.filter(({ mesh }) => mesh.count === 0);
  for (const car of empty) {
    const { mesh, slots } = car;
    writeTransform(mesh.instanceMatrix.array as Float32Array, 0, 0, UNSEEN, 0, 0);
    car.look(0, 0, 0, 0);
    car.pose(0, STILL);
    for (const attribute of slots) uploadSlots(attribute, 0);
    mesh.count = 1;
    mesh.visible = true;
  }
  return () => {
    for (const { mesh } of empty) {
      mesh.count = 0;
      mesh.visible = false;
    }
  };
}

/** A mesh or a cloud of points with one material. */
export interface Drawn {
  readonly geometry: BufferGeometry;
  readonly material: Material;
  readonly customDepthMaterial?: Material | undefined;
  /** Only an instanced mesh has buffers of its own. */
  readonly dispose?: () => void;
}

/** Gives back what the graphics card holds for a mesh and its material. */
export function freeMesh(mesh: Drawn) {
  mesh.dispose?.();
  mesh.geometry.dispose();
  mesh.material.dispose();
  mesh.customDepthMaterial?.dispose();
}

/** A car as it stands in the world. */
export interface Placed {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
}

/** The parked cars, who draw the moving ones in the same meshes to save draw calls. */
export interface CarHost {
  readonly meshes: readonly CarMesh[];
  /** Puts the cars of the host behind the first `count` slots of a level, and draws them all. */
  readonly lead: (level: number, count: number) => void;
}

/**
 * The moving cars: each frame every car goes into the mesh of its level. With a `host` they take the
 * first slots of its meshes; else they have their own.
 */
export function createFleet(name: string, count: number, host?: CarHost) {
  const meshes = host?.meshes ?? createCarMeshes(name, count);
  const counts = meshes.map(() => 0);
  /** The level of each car now and in the frame before. */
  let [now, before] = [new Map<number, number>(), new Map<number, number>()];
  return {
    /** What is still to be put into the scene. */
    meshes: host ? [] : meshes.map(({ mesh }) => mesh),
    begin() {
      counts.fill(0);
      [now, before] = [before, now];
      now.clear();
    },
    /** Adds a car that is `distance` m from the camera. */
    put(
      {
        id,
        variant,
        paint,
      }: { readonly id: number; readonly variant: number; readonly paint: number },
      { x, y, z, heading }: Placed,
      pose: Readonly<CarPose>,
      distance: number,
    ) {
      const level = levelFor(distance, before.get(id));
      now.set(id, level);
      const slot = counts[level] as number;
      counts[level] = slot + 1;
      const target = meshes[level] as CarMesh;
      writeTransform(target.mesh.instanceMatrix.array as Float32Array, slot, x, y, z, heading);
      target.look(slot, variant, paint, plateOf(id));
      target.pose(slot, pose);
    },
    end() {
      meshes.forEach(({ mesh, slots }, level) => {
        const drawn = counts[level] as number;
        for (const attribute of slots) uploadSlots(attribute, 0, drawn);
        if (host) {
          host.lead(level, drawn);
          return;
        }
        mesh.count = drawn;
        mesh.visible = drawn > 0;
      });
    },
    /** Draws each level once unseen (drawUnseen). */
    rehearse: () => drawUnseen(meshes),
    /** Frees the meshes, or gives their slots back to the host, also after half a frame (REQ-080). */
    dispose() {
      meshes.forEach(({ mesh }, level) => {
        if (host) {
          // It writes its cars again into every slot that was used.
          host.lead(level, counts[level] as number);
          host.lead(level, 0);
        } else freeMesh(mesh);
      });
    },
  };
}
