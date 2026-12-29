// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-098: a car of the street as the vehicle of the player. It is the very car of the traffic, with
 * its body, paint and number plate: a mesh of its own as each car that was hit (wrecks.ts), so one
 * draw call. The police car has its two blue lights on top.
 */
import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  type Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Object3D,
} from "three";
import { freeMesh, UNSEEN } from "../cars/carFleet";
import { CAR_DESIGNS, type CarDesign } from "../cars/carDesigns";
import { CAR_SHAPES, POLICE_VARIANT, type CarShape } from "../cars/carShapes";
import { createBody } from "../cars/flight";
import { turnToCarFrame } from "../cars/wreck";
import { createWrecks } from "../cars/wrecks";
import type { GroundMotion } from "./bodyMotion";
import { CLEAN_WEAR, WHEEL_NAMES } from "./damage";
import type { DecalId } from "./decalChoice";
import type { Decals } from "./decals";
import {
  groundCarModel,
  newMotion,
  poseWheels,
  updateCarModel,
  type CarWheel,
  type Chassis,
} from "./model";
import type { VehicleSpec } from "./spec";
import { specOfType } from "./takenSpecs";
import type { VehicleModel } from "./vehicleModel";

/** A car of the street that the player drives: its body type, or a police car. */
export type TakenType = number | "police"; // the place in the list of src/cars/carShapes.ts
export interface TakenCar {
  readonly type: TakenType;
  /** Its paint in the traffic, sRGB hex. */
  readonly colour: number;
  /** The seed of its number plate, as in the traffic. */
  readonly plate?: number;
  /** 0 to 100, from the damage it had. */
  readonly health: number;
}

export const takenSpec = (type: TakenType): VehicleSpec => specOfType(type);

/** Height (m) of the point about which the springs turn the body, and that of a dent. */
const PIVOT = 0.45;
const DENT_HEIGHT = 0.6;
/** Upward speed (m/s) that tells wrecks.ts that the car stands on no ground. */
const FLIES = 9;
/** Soot comes in so many steps: each one is a colour that carFleet.ts keeps. */
const SOOT_STEPS = 10;
/** Share of the burnt look just before the end, as showSoot in vehicleModel.ts. */
const SOOT = 0.5;
const CHAR = new Color(0x0d0b0a);

/**
 * REQ-073: the shadow of every taken car. Its shader is no other one, and it would go with each car,
 * so this material stays for good and `rehearseTaken` draws it while the game loads.
 */
const SHADOW = new MeshDepthMaterial();

/** The paint under so much soot (0 to 1). */
function sooty(paint: number, amount: number): number {
  return amount === 0 ? paint : new Color(paint).lerp(CHAR, amount).getHex();
}

/**
 * The two blue lights as on the police cars of a chase (src/police/model.ts). They are instanced as
 * those are, so they share the shader.
 */
const FLASH_SECONDS = 0.35;
function createLights({ height }: CarShape, { roofFront, roofRear }: CarDesign) {
  const lights = [1, -1].map((side) => {
    const material = new MeshStandardMaterial({
      ...{ color: 0x0a2f8f, emissive: 0x0a3cff, emissiveIntensity: 0, roughness: 0.3 },
    });
    const box = new BoxGeometry(0.4, 0.13, 0.2).translate(
      side * 0.2,
      height + 0.035,
      (roofRear + roofFront) / 2 + 0.1,
    );
    const mesh = new InstancedMesh(box, material, 1);
    mesh.name = "blue light";
    mesh.setMatrixAt(0, new Matrix4());
    return { mesh, material };
  });
  let time = 0;
  return {
    meshes: lights.map(({ mesh }) => mesh),
    /** They flash in turn. */
    show(on: boolean, dt: number) {
      time = on ? time + dt : 0;
      const turn = Math.floor(time / FLASH_SECONDS) % 2;
      lights.forEach(({ material }, i) => (material.emissiveIntensity = on && i === turn ? 2 : 0));
    },
    dispose: () => {
      for (const { mesh } of lights) freeMesh(mesh);
    },
  };
}

/** The shader of the traffic draws no decals (REQ-083). */
const noDecals = (): Decals => ({
  shown: "none" satisfies DecalId,
  ...{ show: () => undefined, paint: () => undefined, burn: () => undefined },
});

/** What the shader of the traffic needs of the wheels and the springs is worked out on empty parts. */
function createChassis(spec: VehicleSpec, root: Group): Chassis {
  const body = new Group();
  body.name = "body";
  root.add(body);
  const wheels = WHEEL_NAMES.map((name): CarWheel => {
    const front = name.startsWith("front");
    const steering = new Group();
    steering.position.set(
      ((name.endsWith("Left") ? 1 : -1) * spec.track) / 2,
      spec.wheelRadius,
      (front ? spec.wheelBase : 0) - spec.rearAxleOffset,
    );
    return { name, steering, rolling: new Group(), front };
  });
  return {
    ...{ spec, pivotHeight: PIVOT, root, body, wheels },
    ...{ steeringWheel: new Object3D(), taillight: new MeshStandardMaterial() },
    motion: newMotion(),
  };
}

/** The drawn car, with the same life as the models of vehicles.ts; `dispose` ends it. */
export function createTakenModel(car: TakenCar): VehicleModel {
  const spec = takenSpec(car.type);
  // The type of the spec: an unknown one is a hatchback there, so it has this body too.
  const variant = spec.taken === "police" ? POLICE_VARIANT : (spec.taken as number);
  const shape = CAR_SHAPES[variant] as CarShape;
  const root = new Group();
  root.name = "taken car";
  const chassis = createChassis(spec, root);
  const { motion } = chassis;
  // REQ-075: the lamps move with the body on its springs; this has the frame of the car (night/vehicles.ts).
  const lamps = new Object3D();
  lamps.name = "lamps";
  lamps.position.y = -PIVOT;
  chassis.body.add(lamps);
  // All wheels turn as this one in the picture; the rear ones stand still on the handbrake.
  const wheel = chassis.wheels.find(({ front }) => front) as CarWheel;
  // The whole car follows the ground; only its body leans on the springs, in the shader.
  const frame = new Group();
  frame.castShadow = true;
  root.add(frame);

  const wrecks = createWrecks(frame, frame, undefined, false);
  const body = createBody({ x: 0, z: 0, heading: 0, speed: 0 }, shape, 0);
  const id = car.plate ?? 0;
  let paint = car.colour;
  let driver = true;
  let soot = 0;
  const colour = () => sooty(paint, soot);
  const mesh = () => frame.getObjectByName("NPC wreck") as Mesh;
  /** A new mesh without a dent. */
  function renew() {
    wrecks.sync([]);
    const place = { body, startX: 0, startZ: 0, unseen: 0, hitAt: 0 };
    wrecks.sync([{ id, variant, paint: colour(), ...place }]);
    mesh().customDepthMaterial = SHADOW;
  }
  function blacken(amount: number) {
    const next = Math.round(amount * SOOT_STEPS) / SOOT_STEPS;
    if (next === soot) return;
    soot = next;
    wrecks.paint(id, colour());
  }
  renew();

  const lights =
    variant === POLICE_VARIANT ? createLights(shape, CAR_DESIGNS[variant] as CarDesign) : undefined;
  if (lights) frame.add(...lights.meshes);
  const siren = lights && { on: false };
  const originals: VehicleModel["wear"]["originals"] = new Map();
  function repair() {
    originals.clear();
    soot = 0;
    renew();
  }

  return {
    ...{ spec, root, motion, panelsComeOff: false },
    ...(siren && { siren }),
    wear: { shell: [], originals, looks: [], burn: 0, decals: noDecals() },
    place(state, groundAt, dt) {
      updateCarModel(chassis, state, dt);
      groundCarModel(chassis, groundAt, dt);
      frame.position.y = chassis.body.position.y - PIVOT;
      const { pitch, roll } = motion.ground as GroundMotion;
      frame.rotation.set(0 - pitch, 0, roll);
      body.vy = state.flight ? FLIES : 0;
      wrecks.update(
        dt,
        () => false,
        () => (driver ? 1 : 0),
      );
      wrecks.pose(id, {
        turn: wheel.rolling.rotation.x,
        steer: wheel.steering.rotation.y,
        pitch: 0 - motion.body.pitch,
        roll: motion.body.roll + motion.sway,
        brake: state.drive?.braking ? 1 : 0,
      });
      wrecks.refresh();
      lights?.show(siren?.on === true, dt);
    },
    showDamage({ health, wear }) {
      // A bent wheel makes the body sway.
      poseWheels(chassis, wear ?? CLEAN_WEAR);
      blacken(health <= 0 ? 1 : (SOOT * (100 - health)) / 100);
    },
    dent({ x, z, heading }, { point, normal, impactSpeed }) {
      const [hitX, hitZ] = turnToCarFrame(heading, point[0] - x, point[1] - z);
      const [pushX, pushZ] = turnToCarFrame(heading, ...normal);
      const hit = { x: hitX, y: DENT_HEIGHT, z: hitZ, speed: impactSpeed };
      wrecks.dent(id, { ...hit, dent: [pushX, 0, pushZ] });
      const flat = new Float32Array();
      originals.set(mesh(), { position: flat, normal: flat });
    },
    restore(share) {
      if (share >= 1) repair();
      else if (share > 0) wrecks.mend(id, share);
    },
    repair,
    burn: () => {
      blacken(1);
    },
    paint(hex) {
      paint = hex;
      wrecks.paint(id, colour());
    },
    /** Who gets out ends the siren. A car that is left gets no other picture, so its lights go now. */
    seat(sits) {
      driver = sits;
      if (sits) return;
      if (siren) siren.on = false;
      lights?.show(false, 0);
    },
    dispose() {
      wrecks.dispose();
      lights?.dispose();
    },
  };
}

/** Puts a car deep below the ground, until the returned function runs, so that its shaders are ready. */
export function rehearseTaken(scene: Object3D): () => void {
  const model = createTakenModel({ type: 0, colour: 0, health: 100 });
  const { root } = model;
  root.position.y = UNSEEN;
  root.traverse((part) => (part.frustumCulled = false));
  scene.add(root);
  return () => {
    scene.remove(root);
    model.dispose?.();
  };
}
