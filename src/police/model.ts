// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police car of the chase (REQ-051): a short saloon of the traffic system (REQ-077) in silver,
 * with a blue band and the word POLIZEI from the shader (carMaterial.ts), and two blue lights on the
 * roof that flash in turn. The car carries no coat of arms. All police cars of a chase (REQ-061) are
 * instances of the same meshes, so four cost no more calls than one: at most two for the bodies,
 * near and far, and two for the lights.
 */
import {
  BoxGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
} from "three";
import { FAR_FROM, STILL, UNSEEN, createFleet } from "../npc/carFleet";
import { CAR_DESIGNS, type CarDesign } from "../npc/carDesigns";
import { CAR_SHAPES, POLICE_VARIANT, paintOf, type CarShape } from "../npc/carShapes";
import type { PolicePose } from "./drive";
import { POLICE } from "./rules";

export const POLICE_SHAPE = CAR_SHAPES[POLICE_VARIANT] as CarShape;
const { wheel, roofFront, roofRear } = CAR_DESIGNS[POLICE_VARIANT] as CarDesign;
/** Each light is on for this long while the other one is off. */
export const FLASH_SECONDS = 0.35;

interface Place {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface PoliceModel {
  readonly group: Group;
  /**
   * Places a car at each pose; without one the group is hidden. Each car keeps its place in the list,
   * so that its wheels roll on. `eye` is the camera, `flashing` runs the blue lights by `seconds`.
   */
  update(
    poses: readonly (PolicePose | undefined)[],
    eye: Place,
    flashing: boolean,
    seconds: number,
  ): void;
  /**
   * REQ-073: draws both levels and the lights deep below the ground until the returned function
   * runs, so that the first chase needs no loading.
   */
  rehearse(): () => void;
}

/** Middle of the light bar on the roof, and the size of one light: width, height, length (m). */
const BAR_Z = (roofRear + roofFront) / 2 + 0.1;
const LIGHT = [0.4, 0.13, 0.2] as const;
/** The roof is curved: the bar reaches so far (m) into it. */
const SUNK = 0.03;
/** Strength of a light that is on: bright by day without turning white in the tone mapping. */
const LIGHT_ON = 2;

function createLight(side: number) {
  const material = new MeshStandardMaterial({
    color: 0x0a2f8f,
    emissive: 0x0a3cff,
    emissiveIntensity: 0,
    roughness: 0.3,
  });
  const geometry = new BoxGeometry(...LIGHT).translate(
    (side * LIGHT[0]) / 2,
    POLICE_SHAPE.height + LIGHT[1] / 2 - SUNK,
    BAR_Z,
  );
  const mesh = new InstancedMesh(geometry, material, POLICE.cars.length);
  // The cars move in every frame, so cached bounds would be stale.
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  return { mesh, material };
}

/** Builds the cars once; they stay hidden and cost no draw call until `update` places one. */
export function createPoliceModel(): PoliceModel {
  const bodies = createFleet("Police cars", POLICE.cars.length);
  const cars = POLICE.cars.map((_, id) => ({
    ...{ id, variant: POLICE_VARIANT, paint: paintOf(POLICE_VARIANT, id) },
    ...{ x: 0, z: 0, pose: { ...STILL, driver: 1 } },
  }));
  const lights = [createLight(1), createLight(-1)] as const;
  const group = new Group();
  group.name = "police cars";
  group.visible = false;
  group.add(...bodies.meshes, ...lights.map(({ mesh }) => mesh));
  const matrix = new Matrix4();
  const model: PoliceModel = {
    group,
    rehearse() {
      const near = { x: 0, y: UNSEEN, z: 0, heading: 0, speed: 0 };
      model.update([near, { ...near, x: FAR_FROM }], near, false, 0);
      return () => {
        model.update([], near, false, 0);
      };
    },
    update(poses, eye, flashing, seconds) {
      let count = 0;
      bodies.begin();
      poses.forEach((place, id) => {
        const car = cars[id];
        if (!place || !car) return;
        const { x, y, z, heading } = place;
        const way = (x - car.x) * Math.sin(heading) + (z - car.z) * Math.cos(heading);
        car.pose.turn = (car.pose.turn + way / wheel) % (2 * Math.PI);
        [car.x, car.z] = [x, z];
        bodies.put(car, place, car.pose, Math.hypot(x - eye.x, y - eye.y, z - eye.z));
        matrix.makeRotationY(heading).setPosition(x, y, z);
        for (const { mesh } of lights) mesh.setMatrixAt(count, matrix);
        count += 1;
      });
      bodies.end();
      group.visible = count > 0;
      const turn = Math.floor(seconds / FLASH_SECONDS) % 2;
      lights.forEach(({ mesh, material }, i) => {
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
        material.emissiveIntensity = flashing && i === turn ? LIGHT_ON : 0;
      });
    },
  };
  return model;
}
