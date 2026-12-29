// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-045: what the parts of the game share about the player and their vehicle, in one object. Each
 * part reads and writes it here, so a part can have a file of its own and needs no way back into
 * main.ts. What only one part knows stays in that part.
 */
import type { BoostPedal } from "../car/boost";
import type { ChaseCameraState } from "../car/camera";
import type { CarState } from "../car/physics";
import type { CarSession } from "../car/session";
import type { VehicleId } from "../car/spec";
import type { VehicleModel } from "../car/vehicleModel";
import type { FigurePose } from "../character/pose";
import type { PicnicState } from "../picnic/state";
import type { PlaneCamera } from "../plane/camera";
import type { Chute } from "../plane/chute";
import type { Plane, PlanePose } from "../plane/flight";
import type { PogoState } from "../pogo/physics";
import type { RaceDesk } from "../race/desk";
import type { ModeState } from "./mode";
import type { Orbit } from "./orbitCamera";
import type { PlayerState } from "./playerPlace";
import type { WalkerState } from "./walker";

/** The toy airplane in the air, as drawn between two steps, and the view behind it. */
export interface Flight {
  readonly plane: Plane;
  readonly pose: PlanePose;
  readonly view: PlaneCamera;
}

/**
 * REQ-102: what the edge of the map has thrown back. While it flies it takes its steps from here, and
 * not from the rules of the vehicle and of the walker.
 */
export interface Toss {
  readonly vehicle:
    | {
        /** Metres above the ground. */
        readonly height: number;
        step(): void;
      }
    | undefined;
  /** The player on foot or on the pogo stick. */
  readonly figure:
    | {
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly heading: number;
        step(): void;
        /** How the figure looks in the air, from its pose on the ground or on the stick. */
        pose(base: FigurePose): FigurePose;
      }
    | undefined;
}

export interface Play {
  /** The vehicle with its damage; a new session is a new vehicle or a repaired one. */
  session: CarSession;
  /** The car of the session. To move it, write a new session. */
  readonly car: CarState;
  /** The model of the vehicle, with its spec. */
  vehicle: VehicleModel;
  /** REQ-101: the player's own vehicle, which stands somewhere while they ride a borrowed bicycle. */
  parked?: CarSession | undefined;
  /** REQ-104: the vehicle that stays theirs also when they leave it (src/players/owner.ts). */
  keeps?: VehicleModel | undefined;
  /** The player on foot. In a vehicle, a house or the airplane the walker waits. */
  walker: WalkerState;
  /** The walker one step before: figures are drawn between two steps. */
  previousWalker: WalkerState;
  /** The camera round the player on foot. */
  orbit: Orbit;
  /** Set while the player is on the pogo stick. */
  pogo: PogoState | undefined;
  previousPogo: PogoState | undefined;
  picnic: PicnicState;
  /** Set while the figure hangs under the parachute. */
  chute: Chute | undefined;
  /** Set while the toy airplane is in the air. */
  flight: Flight | undefined;
  /** The camera behind the vehicle; without it the next picture begins a new one. */
  chase: ChaseCameraState | undefined;
  mode: ModeState;
  /** The boost of the vehicle (REQ-085); undefined without that part of the game. */
  boost?: BoostPedal | undefined;
  /** The races (REQ-099); undefined until they have loaded, and without them. */
  race?: RaceDesk | undefined;
  /** What flies back from the edge of the map (REQ-102); undefined without that part of the game. */
  toss?: Toss | undefined;
}

export function createPlay(start: Omit<Play, "car">): Play {
  return {
    ...start,
    get car() {
      return this.session.car;
    },
  };
}

/** The figure is out in the open: on foot or on the bicycle, and not in the airplane. */
export const figureOut = ({ mode, flight, vehicle }: Pick<Play, "mode" | "flight" | "vehicle">) =>
  (mode.ground === "walk" || vehicle.mount !== undefined) && !flight;

/** Where the player sits or stands, in one word: it decides what a key does. */
export type Seat = "walk" | "pogo" | "chute" | "inside" | "fly" | VehicleId;

const SEATS = {
  ...{ foot: "walk", picnic: "walk", pogo: "pogo", chute: "chute", inside: "inside", plane: "fly" },
} as const satisfies Record<Exclude<PlayerState, "car">, Seat>;

export const seatOf = (state: PlayerState, vehicle: VehicleId): Seat =>
  state === "car" ? vehicle : SEATS[state];
