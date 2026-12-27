// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The bus as the game drives it (REQ-090): its model, the front door that opens for the driver, and
 * the air brake that hisses at a full stop. The guests open the doors through `doors` as far as their
 * visit needs it (src/riders/service.ts).
 */
import type { RideSound } from "../audio/rideSound";
import { SERVICE } from "../riders/service";
import { buildBus, type BusModel } from "./bus";

/** The door stays open so long (s) for the driver. */
const HOLD = 0.6;
/** A stop after a drive faster than this (m/s) lets the air out. */
const ROLLED = 2;

export function busRide(model: BusModel, sound: (sound: RideSound) => void): BusModel {
  /** Undefined until the bus first shows whether somebody drives it. */
  let seated: boolean | undefined;
  /** How far the door is open for the driver, and how long it still opens and waits (s). */
  let share = 0;
  let wait = 0;
  let guests: readonly [front: number, rear: number] = [0, 0];
  /** The front door as shown. */
  let shown = 0;
  let rolled = false;

  function moveDoors(speed: number, dt: number) {
    const hurry = speed > SERVICE.moving;
    if (hurry) wait = 0;
    if (wait > 0) share = Math.min(1, share + dt / SERVICE.doors);
    else share = Math.max(0, share - dt / (hurry ? SERVICE.hurry : SERVICE.doors));
    wait = Math.max(0, wait - dt);
    const front = Math.max(share, guests[0]);
    // The air hisses when a door leaves its place, shut or open.
    if ((shown === 0 && front > 0) || (shown === 1 && front < 1)) sound("doors");
    shown = front;
    model.doors(front, guests[1]);
  }
  function brake(speed: number, dt: number) {
    if (dt === 0) rolled = false;
    else if (speed > ROLLED) rolled = true;
    else if (rolled && speed < SERVICE.stands) {
      rolled = false;
      sound("airBrake");
    }
  }
  return {
    ...model,
    place(car, groundAt, dt) {
      model.place(car, groundAt, dt);
      const speed = Math.abs(car.speed);
      moveDoors(speed, dt);
      brake(speed, dt);
    },
    seat(driver) {
      model.seat(driver);
      if (seated !== undefined && driver !== seated) wait = SERVICE.doors + HOLD;
      seated = driver;
    },
    doors(front, rear = front) {
      guests = [front, rear];
    },
  };
}

/** Builds it in small steps (lateVehicles.ts). */
export function* buildBusRide(sound: (sound: RideSound) => void): Generator<undefined, BusModel> {
  return busRide(yield* buildBus(), sound);
}
