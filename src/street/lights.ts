// SPDX-License-Identifier: GPL-3.0-or-later
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { yawFor } from "./geometry";
import type { Rgb } from "./geometry";
import { carAspect, pedAspect } from "./signals";
import type { CarAspect, PedAspect } from "./signals";

export type LensKind = "red" | "amber" | "green" | "pedRed" | "pedGreen" | "lamp" | "flash";

/** One glowing disc: a signal lens, a lamp head or a camera flash. */
export interface LensRecord {
  x: number;
  y: number;
  z: number;
  /** The direction the disc faces, radians from +x toward +z. */
  heading: number;
  /** Lamp heads face the ground instead. */
  down: boolean;
  radius: number;
  kind: LensKind;
  /** The signal group, or the index of the speed trap for a flash. */
  group: number;
  /** Seconds that its junction is behind the clock (REQ-021). */
  offset?: number;
  /** The breakable post that carries the lens, such as "signal:3" (REQ-041). */
  post?: string;
}

export interface LightState {
  car: readonly [CarAspect, CarAspect];
  ped: readonly [PedAspect, PedAspect];
  /** Flash opacity per speed trap. */
  flash: readonly number[];
  /** Changes only when a lens changes colour. */
  key: string;
}

const LIT: Record<LensKind, Rgb> = {
  red: [1, 0.1, 0.05],
  amber: [1, 0.6, 0.05],
  green: [0.1, 1, 0.45],
  pedRed: [1, 0.12, 0.08],
  pedGreen: [0.2, 1, 0.5],
  lamp: [1, 0.86, 0.62],
  flash: [1, 0.15, 0.1],
};
const DIM = 0.15;

export function lightState(seconds: number, flash: readonly number[]): LightState {
  const car = [carAspect(seconds, 0), carAspect(seconds, 1)] as const;
  const ped = [pedAspect(seconds, 0), pedAspect(seconds, 1)] as const;
  const key = [...car, ...ped, ...flash.map((opacity) => (opacity > 0 ? 1 : 0))].join("|");
  return { car, ped, flash, key };
}

function isLit(lens: LensRecord, state: LightState): boolean {
  const car = state.car[lens.group] as CarAspect;
  switch (lens.kind) {
    case "red":
      return car === "red" || car === "redAmber";
    case "amber":
      return car === "amber" || car === "redAmber";
    case "green":
      return car === "green";
    case "pedRed":
      return state.ped[lens.group] === "red";
    case "pedGreen":
      return state.ped[lens.group] === "green";
    case "flash":
      return (state.flash[lens.group] as number) > 0;
    default:
      return true;
  }
}

/** The lens colour; a dark lens (a bent or broken post, REQ-041) shows unlit. */
export function lensColor(lens: LensRecord, state: LightState, dark = false): Rgb {
  const color = LIT[lens.kind];
  if (!dark && isLit(lens, state)) return color;
  return color.map((value) => +(value * DIM).toFixed(6)) as unknown as Rgb;
}

const euler = new Euler();
const quaternion = new Quaternion();

export function lensMatrix(lens: LensRecord): Matrix4 {
  euler.set(lens.down ? Math.PI / 2 : 0, lens.down ? 0 : yawFor(lens.heading), 0);
  return new Matrix4().compose(
    new Vector3(lens.x, lens.y, lens.z),
    quaternion.setFromEuler(euler),
    new Vector3(lens.radius, lens.radius, lens.radius),
  );
}
