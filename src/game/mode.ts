// SPDX-License-Identifier: GPL-3.0-or-later
/** The glue between walking, driving a vehicle and flying the toy airplane (REQ-006, REQ-057, REQ-058). */
import type { CarInput, CarState } from "../car/physics";
import { redHatchback, type VehicleId, type VehicleSpec } from "../car/spec";
import { say } from "../text/language";
import { driveLine, KEY_LINES, type LineEntry } from "../ui/controls";
import type { ModeWords } from "../ui/modeLabel";
import { createCollider, type Collider, type Point } from "./collision";
import { STEP } from "./walker";

export type Mode = "walk" | "car" | "fly";

/** Flying is on top of the ground mode: the fly camera of the tests may stand over a car. */
export interface ModeState {
  readonly ground: "walk" | "car";
  readonly flying: boolean;
}

export type CarPose = Pick<CarState, "x" | "z" | "heading">;
/** The footprint of the vehicle, and the door of the driver where it is not on the left. */
type Size = Pick<VehicleSpec, "length" | "width" | "exit">;

export const START_MODE: ModeState = { ground: "walk", flying: false };
/** Input of a car without a driver: the handbrake is on, so it brakes to a stop by itself. */
export const DRIVERLESS: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: true };
/** Largest distance from the car body at which F gets in, in metres. */
export const ENTER_DISTANCE = 4;
/** Enough for rounding in the local-frame subtraction and rotation, in metres. */
const ENTER_TOLERANCE = 1e-9;
/** Gap between the car body and the player capsule after getting out, in metres. */
const EXIT_GAP = 0.2;
/** How far the driver door is ahead of the car centre, in metres. */
const DOOR_AHEAD = 0.4;

export function currentMode(state: ModeState): Mode {
  return state.flying ? "fly" : state.ground;
}

/**
 * V: starts the toy airplane from any mode, or leaves it (REQ-057). A flight starts on foot, so it
 * also ends on foot and the vehicle stays where it was left (REQ-071). The fly camera of the scene
 * tests is put over a vehicle without a start, and returns to it.
 */
export function pressFly(state: ModeState): ModeState {
  return state.flying ? { ...state, flying: false } : { ground: "walk", flying: true };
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
export function distanceToCar(point: Point, car: CarPose, size: Size = redHatchback): number {
  const dx = point.x - car.x;
  const dz = point.z - car.z;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const side = Math.abs(dx * cos - dz * sin) - size.width / 2;
  const along = Math.abs(dx * sin + dz * cos) - size.length / 2;
  return Math.hypot(Math.max(side, 0), Math.max(along, 0));
}

export function canEnterCar(point: Point, car: CarPose, size?: Size): boolean {
  return distanceToCar(point, car, size) <= ENTER_DISTANCE + ENTER_TOLERANCE;
}

/** Resolve walking against the parked car and the static world. Rebuild when the car parks. */
export function walkerCollision(
  collider: Collider,
  car: CarPose,
  radius: number,
  observe?: (obstacle: SceneObstacle, incomingSpeedMps: number) => void,
  size: Size = redHatchback,
) {
  const halfWidth = size.width / 2;
  const halfLength = size.length / 2;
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
    if (distanceToCar(position, car, size) >= radius - 1e-6) return position;
    contact?.("blocked");
    return { x: prevX, z: prevZ };
  };
}

/** True if a capsule of the radius fits at (x, z): outside every footprint, clear of walls and trunks. */
export function isStandable(collider: Collider, x: number, z: number, radius: number): boolean {
  return !collider.insideFootprint(x, z) && collider.clearance(x, z, radius) >= radius;
}

/**
 * Where the player stands after getting out: beside the driver door (that of the vehicle, or the
 * car's left, local +x), else the passenger door, the rear or the front. Undefined if all are
 * blocked.
 */
export function exitPlacement(
  car: CarPose,
  radius: number,
  isFree: (x: number, z: number) => boolean,
  size: Size = redHatchback,
): Point | undefined {
  const side = size.width / 2 + radius + EXIT_GAP;
  const end = size.length / 2 + radius + EXIT_GAP;
  const { exit } = size;
  const spots: [number, number][] = [
    ...(exit ? [[exit.side * side, exit.along] as [number, number]] : []),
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

/** The airplane starts with its belly this high (m), src/plane/flight.ts. */
const PLANE_BELLY = 1.55;
/** From the side of a high vehicle to the middle of the airplane beside it (m). */
export const PLANE_CLEARANCE = 1.3;

/** Where the airplane starts (REQ-057): over the vehicle, or beside one that is higher than that. */
export function planeStart(car: CarPose, size: Size & Pick<VehicleSpec, "height">): Point {
  if (size.height <= PLANE_BELLY) return { x: car.x, z: car.z };
  return carToWorld(car, size.width / 2 + PLANE_CLEARANCE, 0);
}

/** Speed in whole km/h, without the sign. */
export function speedKmh(speed: number): number {
  return Math.round(Math.abs(speed) * 3.6);
}

/** The words for the mode: the vehicle with its speed, "Pogo" on the stick (REQ-047, REQ-058). */
export function modeWords(
  mode: Mode,
  speed: number,
  pogo = false,
  vehicle: VehicleId = "hatchback",
): ModeWords {
  const texts = say().mode;
  if (mode === "car") {
    return { name: texts[vehicle], speed: texts.speed({ kmh: speedKmh(speed) }) };
  }
  return { name: texts[pogo && mode === "walk" ? "pogo" : mode] };
}

/** The line of keys of the mode (src/ui/controls.ts), or of the pogo stick on foot (REQ-047). */
export function keysOf(
  mode: Mode,
  pogo = false,
  vehicle: VehicleId = "hatchback",
): readonly LineEntry[] {
  if (mode === "car") return driveLine(vehicle);
  return KEY_LINES[pogo && mode === "walk" ? "pogo" : mode];
}
