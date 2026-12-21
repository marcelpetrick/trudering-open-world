// SPDX-License-Identifier: GPL-3.0-or-later
/** The glue between walking, driving the red car and the fly camera (REQ-006). */
import type { CarInput, CarState } from "../car/physics";
import { CAR_LENGTH, CAR_WIDTH } from "../car/spec";
import { hudHint } from "../ui/controls";
import { createCollider, type Collider, type Point } from "./collision";
import { STEP } from "./walker";

export type Mode = "walk" | "car" | "fly";

/** Fly is a view on top of walking or driving: leaving fly returns to the ground mode. */
export interface ModeState {
  readonly ground: "walk" | "car";
  readonly flying: boolean;
}

export type CarPose = Pick<CarState, "x" | "z" | "heading">;

export const START_MODE: ModeState = { ground: "walk", flying: false };
/** Input of a car without a driver: the handbrake is on, so it brakes to a stop by itself. */
export const DRIVERLESS: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: true };
/** Largest distance from the car body at which F gets in, in metres. */
export const ENTER_DISTANCE = 3;
/** Enough for rounding in the local-frame subtraction and rotation, in metres. */
const ENTER_TOLERANCE = 1e-9;
/** Gap between the car body and the player capsule after getting out, in metres. */
const EXIT_GAP = 0.2;
/** How far the driver door is ahead of the car centre, in metres. */
const DOOR_AHEAD = 0.4;

export function currentMode(state: ModeState): Mode {
  return state.flying ? "fly" : state.ground;
}

/** V: toggles the fly camera from any mode. */
export function pressFly(state: ModeState): ModeState {
  return { ...state, flying: !state.flying };
}

/** F or Enter: gets in when near the car, gets out when an exit is free; ignored while flying. */
export function pressUse(state: ModeState, canEnter: boolean, canLeave: boolean): ModeState {
  if (state.flying) return state;
  if (state.ground === "walk") return canEnter ? { ...state, ground: "car" } : state;
  return canLeave ? { ...state, ground: "walk" } : state;
}

/** Car-local offset (side to the car's left, along to the front) to world x, z. */
function carToWorld(car: CarPose, side: number, along: number): Point {
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  return { x: car.x + side * cos + along * sin, z: car.z - side * sin + along * cos };
}

/** Distance from a point to the car body (its footprint box); 0 inside. */
export function distanceToCar(point: Point, car: CarPose): number {
  const dx = point.x - car.x;
  const dz = point.z - car.z;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const side = Math.abs(dx * cos - dz * sin) - CAR_WIDTH / 2;
  const along = Math.abs(dx * sin + dz * cos) - CAR_LENGTH / 2;
  return Math.hypot(Math.max(side, 0), Math.max(along, 0));
}

export function canEnterCar(point: Point, car: CarPose): boolean {
  return distanceToCar(point, car) <= ENTER_DISTANCE + ENTER_TOLERANCE;
}

/** Resolve walking against the parked car and the static world. Rebuild when the car parks. */
export function walkerCollision(
  collider: Collider,
  car: CarPose,
  radius: number,
  observe?: (obstacle: SceneObstacle, incomingSpeedMps: number) => void,
) {
  const halfWidth = CAR_WIDTH / 2;
  const halfLength = CAR_LENGTH / 2;
  const parked = createCollider(
    [
      [
        carToWorld(car, -halfWidth, -halfLength),
        carToWorld(car, halfWidth, -halfLength),
        carToWorld(car, halfWidth, halfLength),
        carToWorld(car, -halfWidth, halfLength),
      ],
    ],
    [],
  );
  return (prevX: number, prevZ: number, x: number, z: number): Point => {
    const clearOfCar = parked.resolve(prevX, prevZ, x, z, radius);
    const contact = observe
      ? (obstacle: SceneObstacle) => observe(obstacle, Math.hypot(x - prevX, z - prevZ) / STEP)
      : undefined;
    if (contact && (clearOfCar.x !== x || clearOfCar.z !== z)) contact("blocked");
    const position = collider.resolve(prevX, prevZ, clearOfCar.x, clearOfCar.z, radius, contact);
    // A nearby wall or trunk can push the capsule back into the car.
    if (distanceToCar(position, car) >= radius - 1e-6) return position;
    contact?.("blocked");
    return { x: prevX, z: prevZ };
  };
}

/** True if a capsule of the radius fits at (x, z): outside every footprint, clear of walls and trunks. */
export function isStandable(collider: Collider, x: number, z: number, radius: number): boolean {
  return !collider.insideFootprint(x, z) && collider.clearance(x, z, radius) >= radius;
}

/**
 * Where the player stands after getting out: beside the driver door (the car's left,
 * local +x), else the passenger door, the rear or the front. Undefined if all are blocked.
 */
export function exitPlacement(
  car: CarPose,
  radius: number,
  isFree: (x: number, z: number) => boolean,
): Point | undefined {
  const side = CAR_WIDTH / 2 + radius + EXIT_GAP;
  const end = CAR_LENGTH / 2 + radius + EXIT_GAP;
  const spots: [number, number][] = [
    [side, DOOR_AHEAD],
    [-side, DOOR_AHEAD],
    [0, -end],
    [0, end],
  ];
  for (const [across, along] of spots) {
    const spot = carToWorld(car, across, along);
    if (isFree(spot.x, spot.z)) return spot;
  }
  return undefined;
}

/** Speed in whole km/h, without the sign. */
export function speedKmh(speed: number): number {
  return Math.round(Math.abs(speed) * 3.6);
}

const MODE_NAMES: Record<Mode, string> = { walk: "Walk", car: "Car", fly: "Fly" };

/** The HUD mode line: the mode, and the speed while driving; "Pogo" on the stick (REQ-047). */
export function hudText(mode: Mode, speed: number, pogo = false): string {
  if (mode === "car") return `Car · ${speedKmh(speed)} km/h`;
  return pogo && mode === "walk" ? "Pogo" : MODE_NAMES[mode];
}

const POGO_CONTROLS =
  "WASD steer · Shift fast · hold Space big jump · J get off · F car · P picnic · V fly · H help";

/** The key help of the mode from the shared controls table (src/ui/controls.ts), or of the pogo stick on foot (REQ-047). */
export function controlsText(mode: Mode, pogo = false): string {
  return pogo && mode === "walk" ? POGO_CONTROLS : hudHint(mode);
}
