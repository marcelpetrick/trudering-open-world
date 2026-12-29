// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-103: draws the red cars, the buggies and the school buses of the traffic. Each type has one
 * instanced mesh for near and one for far, so two draw calls at most, and none while no such vehicle is
 * in view. The hit ones are in the same meshes (menuWrecks.ts). A type is not there until its forms
 * have been made in the idle time after the start (src/car/streetModels.ts).
 */
import {
  BufferGeometry,
  DynamicDrawUsage,
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  Matrix4,
  type MeshPhysicalMaterial,
  type Object3D,
} from "three";
import { uploadSlots } from "../uploadSlots";
import { freeMesh, levelFor, paintColour, type CarPose, type Placed } from "./carFleet";
import { ALL_SHAPES, type CarShape } from "./carShapes";
import { writeTransform } from "./instances";
import type { MenuForms } from "./menuForm";
import { createMenuMaterial } from "./menuMaterial";
import type { HeightsLeft } from "./press";

/**
 * What a hit has done: 0 to 1 for the sheet, the bits of BROKEN (menuMaterial.ts), and which share of
 * its height the vehicle has left under a tank, from the rear to the front.
 */
export interface Harm {
  readonly wear: number;
  readonly broken: number;
  readonly left: HeightsLeft;
}
export const WHOLE: Harm = { wear: 0, broken: 0, left: [1, 1, 1, 1] };

/** The numbers of a vehicle besides its place: type, paint, pose, lamps and harm. */
const NUMBERS = 18;
/** The level is chosen by the distance to the end of a vehicle, and a car this long (m) has none. */
const SHORT = 2;

type Mesh = InstancedMesh<BufferGeometry, MeshPhysicalMaterial>;
interface Level {
  readonly mesh: Mesh;
  readonly buffer: InstancedInterleavedBuffer;
  readonly write: (
    slot: number,
    car: { readonly variant: number; readonly paint: number },
    pose: Readonly<CarPose>,
    harm: Harm,
  ) => void;
}

function createLevel(form: BufferGeometry, near: boolean, count: number, name: string): Level {
  const buffer = new InstancedInterleavedBuffer(new Float32Array(NUMBERS * count), NUMBERS);
  buffer.setUsage(DynamicDrawUsage);
  // The points stay with the form: a new layer of the traffic (REQ-080) takes them again.
  const geometry = new BufferGeometry();
  for (const [attribute, at] of Object.entries(form.attributes))
    geometry.setAttribute(attribute, at);
  geometry.setIndex(form.index);
  const add = (attribute: string, size: number, offset: number) => {
    const made = new InterleavedBufferAttribute(buffer, size, offset);
    geometry.setAttribute(attribute, made);
    return made;
  };
  const variants = add("instanceVariant", 1, 0);
  const paints = add("instancePaint", 3, 1);
  const poses = add("instancePose", 4, 4);
  const lamps = add("instanceLamps", 4, 8);
  const harms = add("instanceHarm", 2, 12);
  const heights = add("instanceLeft", 4, 14);
  const mesh: Mesh = new InstancedMesh(geometry, createMenuMaterial(near), count);
  mesh.name = name;
  mesh.count = 0;
  mesh.visible = false;
  // They are written anew in each picture, so cached bounds would be stale.
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  return {
    mesh,
    buffer,
    write(slot, { variant, paint }, pose, { wear, broken, left }) {
      variants.setX(slot, variant);
      const { r, g, b } = paintColour(paint);
      paints.setXYZ(slot, r, g, b);
      poses.setXYZW(slot, pose.turn, pose.steer, pose.pitch, pose.roll);
      lamps.setXYZW(slot, pose.brake, pose.left, pose.right, pose.driver);
      harms.setXY(slot, wear, broken);
      heights.setXYZW(slot, ...left);
    },
  };
}

/** The meshes of one type, near first. They can wait for their shaders before they join. */
export function createMenuMeshes(variant: number, { near, far }: MenuForms, count: number) {
  const { name } = ALL_SHAPES[variant] as CarShape;
  return [near, far].map((form, level) =>
    createLevel(form, level === 0, count, `NPC ${name} ${level}`),
  );
}

/** At most `count` vehicles of each type. */
export function createMenuCars(parent: Object3D, count: number) {
  const types = new Map<number, readonly Level[]>();
  /** The level of each vehicle now and in the picture before. */
  let [now, before] = [new Map<number, number>(), new Map<number, number>()];
  const levels = () => [...types.values()].flat();
  return {
    has: (variant: number) => types.has(variant),
    /** The vehicles of this type look so from now on. */
    add(variant: number, forms: MenuForms) {
      if (types.has(variant)) return;
      const made = createMenuMeshes(variant, forms, count);
      types.set(variant, made);
      parent.add(...made.map(({ mesh }) => mesh));
    },
    begin() {
      for (const { mesh } of levels()) mesh.count = 0;
      [now, before] = [before, now];
      now.clear();
    },
    /** Adds a vehicle whose middle is `distance` m from the camera; a hit one has a matrix. */
    put(
      car: { readonly id: number; readonly variant: number; readonly paint: number },
      at: Placed | Matrix4,
      pose: Readonly<CarPose>,
      distance: number,
      harm = WHOLE,
    ) {
      const { id, variant } = car;
      const nearest = distance + SHORT - (ALL_SHAPES[variant] as CarShape).length / 2;
      const level = levelFor(nearest, before.get(id));
      now.set(id, level);
      const { mesh, write } = (types.get(variant) as readonly Level[])[level] as Level;
      const slot = mesh.count;
      mesh.count = slot + 1;
      if (at instanceof Matrix4) mesh.setMatrixAt(slot, at);
      else {
        const places = mesh.instanceMatrix.array as Float32Array;
        writeTransform(places, slot, at.x, at.y, at.z, at.heading);
      }
      write(slot, car, pose, harm);
    },
    end() {
      for (const { mesh, buffer } of levels()) {
        mesh.visible = mesh.count > 0;
        for (const attribute of [mesh.instanceMatrix, buffer])
          uploadSlots(attribute, 0, mesh.count);
      }
    },
    dispose() {
      for (const { mesh } of levels()) {
        parent.remove(mesh);
        freeMesh(mesh);
      }
      types.clear();
    },
  };
}
export type MenuCars = ReturnType<typeof createMenuCars>;
