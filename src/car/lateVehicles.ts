// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * REQ-073, REQ-080: the vehicles whose models are not in the code of the start: the school bus
 * (REQ-090) and the bicycle (REQ-093). They load and build in the idle time after the start, or as
 * soon as the player chooses one. Each has a guard of its own: after an error it is gone for this
 * visit (change.ts puts the red car in its place).
 */
import type { RideSound } from "../audio/rideSound";
import { messageOf, type Part, type PartOptions } from "../guard/parts";
import { createLater, whenIdle } from "../guard/later";
import { nextTurn, type Steps } from "../guard/steps";
import { takeAway } from "../takeAway";
import type { LateVehicleId } from "./spec";
import type { VehicleModel } from "./vehicleModel";

/** The code of a vehicle: it builds the model, which then plays its own sounds. */
type Build = (sound: (sound: RideSound) => void) => Steps<VehicleModel>;
export type LateCode = Readonly<Record<LateVehicleId, () => Promise<Build>>>;

const CODE: LateCode = {
  bus: async () => (await import("./busRide")).buildBusRide,
  bicycle: async () => (await import("./bicycleRide")).buildBicycleRide,
};

/** The names of the guards. */
const NAMES: Readonly<Record<LateVehicleId, string>> = { bus: "school bus", bicycle: "bicycle" };

export interface LateOptions {
  readonly page: Parameters<typeof whenIdle>[0];
  readonly part: (name: string, options: PartOptions) => Part;
  readonly missing: (text: string) => void;
  /** The tests bring code of their own. */
  readonly code?: LateCode;
}

export interface LateHandlers {
  /** Gets each new model and answers when its shaders are built. */
  readonly finished: (id: LateVehicleId, model: VehicleModel) => Promise<unknown>;
  readonly sound: (sound: RideSound) => void;
  /** The vehicle is off after an error. Its model is freed right after this. */
  readonly lost: (id: LateVehicleId) => void;
}

function createLateVehicle(
  id: LateVehicleId,
  { page, part, missing, code = CODE }: LateOptions,
  { finished, sound, lost }: LateHandlers,
) {
  const name = NAMES[id];
  let model: VehicleModel | undefined;
  let ready = false;
  let making: Promise<boolean> | undefined;
  /** The player waits for it: the steps follow each other. Else each one waits for idle time. */
  let hurried = false;
  let hurry: () => void = () => undefined;
  const asked = new Promise<void>((done) => (hurry = done));
  const guard = part(name, {
    off() {
      ready = false;
      lost(id);
      // The picture that the paint reflects is that of all vehicles: it goes to the card once more.
      if (model) takeAway(model.root);
      model = undefined;
    },
  });
  const later = createLater({
    load: code[id],
    failed: (error) => {
      missing(`The ${name} does not load: ${messageOf(error)}`);
    },
  });
  const pause = () =>
    hurried ? nextTurn() : Promise.race([asked, new Promise<void>((done) => whenIdle(page, done))]);

  async function make(): Promise<boolean> {
    await later.ahead();
    if (!later.now) return false;
    try {
      const steps = later.now(sound);
      let step = steps.next();
      while (!step.done) {
        await pause();
        step = steps.next();
      }
      model = step.value;
      await finished(id, guard.wrap(model, {}));
      ready = guard.on;
    } catch (error) {
      guard.fail(error);
    }
    return ready;
  }

  return {
    get ready() {
      return ready;
    },
    /** Loads and builds it; false when that failed. The next call after a failed load tries again. */
    async get(waits: boolean): Promise<boolean> {
      if (!guard.on) return false;
      if (waits) {
        hurried = true;
        hurry();
      }
      making ??= make();
      const there = await making;
      if (!there) making = undefined;
      return there;
    },
  };
}

export function createLateVehicles(options: LateOptions, handlers: LateHandlers) {
  const late = {
    bus: createLateVehicle("bus", options, handlers),
    bicycle: createLateVehicle("bicycle", options, handlers),
  };
  return {
    /** The late vehicle with this id; undefined for one of the start. */
    of: (id: string) => (Object.hasOwn(late, id) ? late[id as LateVehicleId] : undefined),
    /** Both, one after the other, in the idle time. */
    async ahead(): Promise<void> {
      for (const vehicle of Object.values(late)) await vehicle.get(false);
    },
  };
}
export type LateVehicles = ReturnType<typeof createLateVehicles>;
