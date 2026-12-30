// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The police car of the chase (REQ-051): a short saloon of the traffic system (REQ-077) in silver,
 * with a blue band and the word POLIZEI from the shader (carMaterial.ts), and two blue lights on the
 * roof that flash in turn. The car carries no coat of arms. All police cars of a chase (REQ-061) are
 * instances of the same meshes, so ten cost no more calls than one: at most two for the bodies,
 * near and far, and two for the lights. A car that the player has hit is one call more (REQ-082).
 */
import {
  BoxGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type Object3D,
} from "three";
import { FAR_FROM, STILL, UNSEEN, createFleet } from "../cars/carFleet";
import { CAR_DESIGNS, type CarDesign } from "../cars/carDesigns";
import { CAR_SHAPES, POLICE_VARIANT, paintOf, type CarShape } from "../cars/carShapes";
import { createDamages } from "../cars/damages";
import { createBody } from "../cars/flight";
import type { Scatter } from "../cars/looseParts";
import type { Wreck } from "../cars/pileup";
import { createWrecks, type WreckHit } from "../cars/wrecks";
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

/** At most so many cars of a chase have dents of their own: each one is one more draw call. */
export const MOST_DENTED = 2;

export interface PoliceModel {
  readonly group: Group;
  /** REQ-082: how many cars have a shape of their own. */
  readonly ownShapes: number;
  /**
   * REQ-082: a hit on the car at this place in the list, as it was drawn last. It keeps its dents until
   * it has gone. Returns what falls off; undefined for a car that stays whole.
   */
  dent(index: number, hit: WreckHit): Scatter | undefined;
  /**
   * Places a car at each pose; without one the group is hidden. Each car keeps its place in the list,
   * so that its wheels roll on. A dead car has no light. The nearest of the `eyes` of all views counts.
   * `flashing` says for each place whether its blue lights run, by `seconds`.
   */
  update(
    poses: readonly (PolicePose | undefined)[],
    eyes: readonly Place[],
    flashing: (index: number) => boolean,
    seconds: number,
  ): void;
  /** REQ-080: hides all cars and frees the meshes of the dented ones; the next chase starts whole. */
  clear(): void;
  /**
   * REQ-073: draws both levels and the lights deep below the ground until the returned function
   * runs, so that the first chase needs no loading.
   */
  rehearse(): () => void;
}

/** Middle of the light bar on the roof, and the size of one light: width, height, length (m). */
const BAR_Z = (roofRear + roofFront) / 2 + 0.1;
const OFF = () => false;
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
  // A car whose lights are off can take both halves from one mesh (REQ-104).
  const mesh = new InstancedMesh(geometry, material, 2 * POLICE.most);
  // REQ-075: the night finds it by this name (src/night/vehicles.ts).
  mesh.name = "blue light";
  // The cars move in every frame, so cached bounds would be stale.
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  return { mesh, material };
}

/** Builds the cars once; they stay hidden and cost no draw call until `update` places one. */
export function createPoliceModel(): PoliceModel {
  const bodies = createFleet("Police cars", POLICE.most);
  const cars = Array.from({ length: POLICE.most }, (_, id) => ({
    ...{ id, variant: POLICE_VARIANT, paint: paintOf(POLICE_VARIANT, id) },
    ...{ x: 0, z: 0, pose: { ...STILL, driver: 1 } },
    place: undefined as PolicePose | undefined,
  }));
  const lights = [createLight(1), createLight(-1)] as const;
  const group = new Group();
  group.name = "police cars";
  group.visible = false;
  group.add(...bodies.meshes, ...lights.map(({ mesh }) => mesh));
  // REQ-082: a car that was hit has a mesh of its own, as the hit cars of the traffic.
  const wrecks = createWrecks(group, bodies.meshes[0] as Object3D, undefined, false);
  const damages = createDamages(wrecks);
  const dented = new Map<number, Wreck>();
  let time = 0;
  const bodyAt = ({ x, y, z, heading, speed }: PolicePose) =>
    createBody({ x, z, heading, speed }, POLICE_SHAPE, y);
  const matrix = new Matrix4();
  const model: PoliceModel = {
    group,
    get ownShapes() {
      return dented.size;
    },
    dent(index, hit) {
      const car = cars[index];
      if (!car?.place || (!dented.has(index) && dented.size >= MOST_DENTED)) return undefined;
      const { id, variant, paint, x, z } = car;
      const body = bodyAt(car.place);
      const wreck = dented.get(id) ?? {
        ...{ id, variant, paint, body },
        ...{ startX: x, startZ: z, unseen: 0, hitAt: 0 },
      };
      dented.set(id, wreck);
      wrecks.sync([...dented.values()]);
      return damages.hit(wreck, hit);
    },
    clear() {
      for (const id of dented.keys()) damages.forget(id);
      dented.clear();
      wrecks.sync([]);
      group.visible = false;
    },
    rehearse() {
      // After a lost graphics context the cars of a running chase draw themselves (REQ-080).
      if (group.visible) return () => undefined;
      const near = { x: 0, y: UNSEEN, z: 0, heading: 0, speed: 0 };
      model.update([near, { ...near, x: FAR_FROM }], [near], OFF, 0);
      const undo = wrecks.rehearse();
      return () => {
        undo();
        model.update([], [near], OFF, 0);
      };
    },
    update(poses, eyes, flashing, seconds) {
      const flashes = poses.some((pose, id) => pose && !pose.dead && flashing(id));
      const turn = Math.floor(seconds / FLASH_SECONDS) % 2;
      const [on, off] = turn === 0 ? lights : ([lights[1], lights[0]] as const);
      const put = ({ mesh }: typeof on, x: number, y: number, z: number, heading: number) => {
        mesh.setMatrixAt(mesh.count, matrix.makeRotationY(heading).setPosition(x, y, z));
        mesh.count += 1;
      };
      for (const { mesh } of lights) mesh.count = 0;
      bodies.begin();
      cars.forEach((car, id) => {
        const place = (car.place = poses[id]);
        if (!place) {
          if (dented.delete(id)) damages.forget(id);
          return;
        }
        const { x, y, z, heading } = place;
        const way = (x - car.x) * Math.sin(heading) + (z - car.z) * Math.cos(heading);
        car.pose.turn = (car.pose.turn + way / wheel) % (2 * Math.PI);
        [car.x, car.z] = [x, z];
        const wreck = dented.get(id);
        if (wreck) Object.assign(wreck.body, bodyAt(place));
        else {
          const gaps = eyes.map((eye) => Math.hypot(x - eye.x, y - eye.y, z - eye.z));
          bodies.put(car, place, car.pose, Math.min(...gaps));
        }
        if (place.dead) return;
        put(off, x, y, z, heading);
        if (!flashes || flashing(id)) put(on, x, y, z, heading);
        // The other half of its bar is dark too: the same mesh once more, turned round.
        else {
          const [ahead, aside] = [2 * BAR_Z * Math.cos(heading), 2 * BAR_Z * Math.sin(heading)];
          put(off, x + aside, y, z + ahead, heading + Math.PI);
        }
      });
      bodies.end();
      wrecks.sync([...dented.values()]);
      wrecks.update(
        Math.max(0, seconds - time),
        () => false,
        () => 1,
      );
      wrecks.refresh();
      time = seconds;
      group.visible = poses.some((pose) => pose !== undefined);
      for (const { mesh } of lights) mesh.instanceMatrix.needsUpdate = true;
      on.material.emissiveIntensity = flashes ? LIGHT_ON : 0;
      off.material.emissiveIntensity = 0;
    },
  };
  return model;
}
