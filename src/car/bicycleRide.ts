// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * The bicycle as the game rides it (REQ-093): its model with the rules of pedal.ts, the grey cat on
 * the rack, and the figure of the player on the saddle.
 */
import { Vector3 } from "three";
import type { RideSound } from "../audio/rideSound";
import { createRiderCat, restingRiderCat, stepRiderCat } from "../cats/rider";
import { poseCharacter } from "../character";
import { createFigurePose } from "../character/pose";
import { buildBicycle, type BicycleModel } from "./bicycle";
import { barTurn, bumpHop, restingPedal, rideInput, ridePose, shownLean, stepPedal } from "./pedal";
import { CAR_STEP_SECONDS, type CarInput } from "./physics";

/** Nobody rides: a called bicycle comes by itself (REQ-071). */
const NOBODY: CarInput = { throttle: 0, steer: 0, brake: false, handbrake: false };

/** `calm`: the player wants less motion. */
export function bicycleRide(
  model: BicycleModel,
  sound: (sound: RideSound) => void,
  calm: () => boolean,
): BicycleModel {
  const cat = createRiderCat();
  model.cat.add(cat.mesh);
  let mood = restingRiderCat;
  let pedal = restingPedal;
  let seconds = 0;
  /** The wish for the step that runs now, and the speed (m/s) before it. */
  let wished = { input: NOBODY, before: 0 };
  let rung = false;
  /** How fast (m/s) the rack went up in the last picture. */
  let rising = 0;
  let [lean, bar] = [0, 0];
  const pose = createFigurePose();
  const scale = new Vector3();

  return {
    ...model,
    wish(input, speed) {
      wished = { input, before: speed };
      return rideInput(pedal, input);
    },
    ride(car) {
      const next = stepPedal(pedal, car, wished.input, wished.before, CAR_STEP_SECONDS);
      if (next.bump > pedal.bump) sound("bump");
      pedal = next;
      wished = { input: NOBODY, before: 0 };
      seconds += CAR_STEP_SECONDS;
    },
    place(car, groundAt, dt) {
      lean = shownLean(pedal, car.speed, seconds, calm());
      bar = barTurn(pedal, car.tyres?.roadSteer ?? car.steerAngle);
      model.pose({ crank: pedal.crank, lean, hop: bumpHop(pedal), bar });
      model.place(car, groundAt, dt);
      if (dt > 0) {
        const { heaveRate = 0 } = model.motion.body;
        const lift = calm() ? 0 : (heaveRate - rising) / dt;
        mood = stepRiderCat(mood, { lift, ring: rung, bump: pedal.bump > 0 }, dt);
        rising = heaveRate;
        rung = false;
      }
      cat.show(mood, lean);
    },
    mount(figure) {
      const { group } = figure;
      model.frame.updateWorldMatrix(true, false);
      model.frame.matrixWorld.decompose(group.position, group.quaternion, scale);
      poseCharacter(figure, ridePose(pedal, lean, bar, pose));
    },
    ring() {
      model.ring();
      rung = true;
    },
    repair() {
      model.repair();
      pedal = restingPedal;
      mood = restingRiderCat;
      rising = 0;
    },
  };
}

/** Builds it in small steps (lateVehicles.ts). */
export function* buildBicycleRide(
  sound: (sound: RideSound) => void,
): Generator<undefined, BicycleModel> {
  const model = yield* buildBicycle();
  yield;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  return bicycleRide(model, sound, () => still.matches);
}
