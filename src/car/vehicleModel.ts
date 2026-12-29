// SPDX-License-Identifier: GPL-3.0-or-later
/** What the game does with the model of any vehicle (REQ-058); one of them is drawn at a time. */
import type { Group, MeshStandardMaterial } from "three";
import { MeshPhysicalMaterial } from "three";
import type { Character } from "../character";
import type { BodyMotion } from "./bodyMotion";
import type { RiderColours } from "./bus";
import type { CarCollisionGrid } from "./collision";
import type { CrashEvent, DamageState } from "./damage";
import { setCarBurn, type Wear } from "./model";
import type { CarInput, CarState } from "./physics";
import type { VehicleSpec } from "./spec";
import type { Separation } from "./surfaceDamage";

type Pose = Pick<CarState, "x" | "z" | "heading">;

/** Where the drawn gun ends, and the direction of its shot over the ground (radians, like a car). */
export interface Muzzle {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
}

export interface VehicleModel {
  readonly spec: VehicleSpec;
  readonly root: Group;
  readonly motion: { readonly body: BodyMotion };
  readonly wear: Wear;
  /** True when its bumpers and panels come loose, drag and fly off (REQ-036, REQ-038). */
  readonly panelsComeOff: boolean;
  /**
   * What the rider of the bicycle does with the wish of the player, before the step that starts at
   * this speed (REQ-093). Without it the vehicle does what the player wishes.
   */
  wish?(input: CarInput, speed: number): CarInput;
  /** One fixed step of the car, before place draws it (REQ-056, REQ-093). */
  ride?(car: CarState, groundAt: (x: number, z: number) => number): void;
  /** Puts it on the ground at the pose, with springs and wheels moved by dt seconds. */
  place(car: CarState, groundAt: (x: number, z: number) => number, dt: number): void;
  /** Turns the gun of the tank away from the houses in the grid, after place (REQ-058). */
  aim?(car: CarState, grid: CarCollisionGrid, dt: number): void;
  /** The muzzle of the tank as drawn now, where its paint shots begin (REQ-097). */
  muzzle?(): Muzzle;
  /** The gun of the tank jumps back after a shot, and aim brings it out again (REQ-097). */
  kick?(): void;
  /** Opens the doors of the bus, from 0 to 1 (REQ-090). */
  doors?(front: number, rear?: number): void;
  /** Who sits on which seat of the bus (REQ-090). */
  riders?(people: readonly (RiderColours | undefined)[]): void;
  /** Puts the figure of the player on it, after place; a vehicle without it hides them (REQ-093). */
  mount?(figure: Character): void;
  /** The bell at the handlebar rings: its lever moves, and the cat listens (REQ-093). */
  ring?(): void;
  showDamage(damage: DamageState, dt: number, separation?: Separation): void;
  dent(car: Pose, crash: Pick<CrashEvent, "point" | "normal" | "impactSpeed">): void;
  /** Moves the dents back by a share, as the repair does. */
  restore(share: number): void;
  /** As new: after the explosion and for a new vehicle. */
  repair(): void;
  /** A burnt-out wreck. */
  burn(): void;
  paint(hex: number): void;
  /** Shows the driver. */
  seat(driver: boolean): void;
  /** The siren and the blue lights of a police car (REQ-098): `place` shows what is set here. */
  readonly siren?: { on: boolean };
  /** Frees a model that the game makes anew each time (REQ-098). */
  dispose?(): void;
}

/** The look of every material as built, the paint first (see Wear). */
export function looksOf(materials: readonly MeshStandardMaterial[]): Wear["looks"] {
  return materials.map((material) => ({
    material,
    color: material.color.clone(),
    emissive: material.emissive.clone(),
    roughness: material.roughness,
    metalness: material.metalness,
    clearcoat: material instanceof MeshPhysicalMaterial ? material.clearcoat : 0,
  }));
}

/** Share of the burnt look just before the end. */
const SOOT = 0.5;

/** The buggy and the tank get darker with every lost health point; at 0 % they are burnt out. */
export function showSoot(model: { readonly wear: Wear }, health: number): void {
  const amount = health <= 0 ? 1 : (SOOT * (100 - health)) / 100;
  if (amount !== model.wear.burn) setCarBurn(model, amount);
}

/** Does all steps of a build at once. */
export function allSteps<T>(steps: Generator<undefined, T>): T {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}
