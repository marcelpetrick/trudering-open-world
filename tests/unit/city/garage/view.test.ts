// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-105: the camera behind a tank that stands before the garage, for one player and in the race.
import { describe, expect, it } from "vitest";
import {
  CHASE_BASE_FOV,
  updateChaseCamera,
  type ChaseCameraState,
} from "../../../../src/car/camera";
import { tank } from "../../../../src/car/spec";
import { GARAGE, HOUSE, placeAt, seenFromHouse, TANK_OUT } from "../../../../src/city/garage/site";
import { beforeGarage } from "../../../../src/city/garage/view";
import { STEP } from "../../../../src/game/walker";
import { CITY_RACE_RULES } from "../../../../src/modes/cityRace/rules";
import { LENS_HEIGHT } from "../../../../src/street/furniture";
import { fovIn } from "../../../../src/views/list";
import { stacked, WHOLE, type Rectangle } from "../../../../src/views/view";

const FRONT = HOUSE.length / 2;
/** The door box and the edge of the roof end here, and the eye needs some room before them (m). */
const CLEAR = FRONT + 0.4 + 0.35;
const EDGE = HOUSE.width / 2 + 0.25;
/** The street ends here (m from the middle of the house). */
const FAR_KERB = 27.75;
/** The lower edge of the lamp, and how far from the house its head ends (src/city/garage/model.ts). */
const LAMP = { low: LENS_HEIGHT, end: FRONT + 1.4 + 0.28 };
const views = [
  ["one player", tank, WHOLE],
  ["the race", CITY_RACE_RULES.chase(tank), stacked(2)[0] as Rectangle],
] as const;

const carAt = (along: number, across = 0, turn = 0, speed = 0) => ({
  ...{ ...placeAt(along, across), heading: GARAGE.heading + turn, speed, steerAngle: 0 },
});
type Car = ReturnType<typeof carAt>;
type View = Pick<ChaseCameraState, "position" | "lookAt">;

/** The eye seen from the house. */
const eyeOf = ({ position }: View) => ({ ...seenFromHouse(position), y: position.y });
/** How far down the camera looks (rad). */
const pitch = ({ position: from, lookAt: to }: View) =>
  Math.atan2(from.y - to.y, Math.hypot(to.x - from.x, to.z - from.z));
/** The way from the eye to the middle of the tank passes the house. */
function seesTank(view: View, car: Car) {
  const [eye, at] = [seenFromHouse(view.position), seenFromHouse(car)];
  if (eye.along >= CLEAR) return true;
  const share = (at.along - CLEAR) / (at.along - eye.along);
  return Math.abs(at.across + (eye.across - at.across) * share) > EDGE;
}
const apart = (a: View["position"], b: View["position"]) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe.each(views)("REQ-105 the view of the garage tank, %s", (_, spec, part) => {
  const still = (car: Car) => updateChaseCamera(car, 0, 0, undefined, spec);
  /** From the middle of the picture to its edge (rad). */
  const half = ((fovIn(CHASE_BASE_FOV, part) / 2) * Math.PI) / 180;
  /** The eye is under the lamp, and the lamp is over the picture; or the lamp is behind the eye. */
  function lampIsAway(view: View) {
    const { along, y } = eyeOf(view);
    if (along >= LAMP.end) return true;
    return LAMP.low - y > 0.35 && Math.atan2(LAMP.low - y, LAMP.end - along) > half - pitch(view);
  }

  it("stood in or behind the house, and stands before its door and under the lamp now", () => {
    const car = carAt(TANK_OUT);
    const raw = still(car);
    expect(eyeOf(raw).along).toBeLessThan(FRONT);
    const view = beforeGarage(raw, car);
    const eye = eyeOf(view);
    expect(eye.along).toBeCloseTo(6.3, 9);
    expect(eye.across).toBeCloseTo(0, 9);
    expect(lampIsAway(view)).toBe(true);
    // From the turret to the far kerb of the street all is in the picture.
    const down = (along: number, y: number) => Math.atan2(eye.y - y, along - eye.along);
    expect(down(TANK_OUT, tank.height) - pitch(view)).toBeLessThan(half);
    expect(pitch(view) - down(FAR_KERB, 0)).toBeLessThan(half);
    // The house is behind the lower edge of the picture.
    expect(pitch(view) + half).toBeLessThan(Math.PI / 2);
    expect(view.fov).toBe(raw.fov);
  });

  it("goes over to the usual view on the way to the street, without a jump, a wall or the lamp", () => {
    let car = carAt(TANK_OUT);
    let raw = still(car);
    let view = beforeGarage(raw, car);
    let along = TANK_OUT;
    let speed = 0;
    while (along < 40) {
      speed = Math.min(tank.maxSpeed, speed + 3 * STEP);
      along += speed * STEP;
      car = carAt(along, 0, 0, speed);
      raw = updateChaseCamera(car, 0, STEP, raw, spec);
      const next = beforeGarage(raw, car);
      // Never faster than the tank itself, and a little for its way down.
      expect(apart(next.position, view.position)).toBeLessThan(1.2 * speed * STEP + 0.01);
      expect(eyeOf(next).along).toBeGreaterThanOrEqual(CLEAR);
      expect(lampIsAway(next)).toBe(true);
      view = next;
    }
    expect(view).toBe(raw);
  });

  it.each([0.66, -0.66])(
    "does not jump either when the tank turns on the spot, %d rad/s",
    (rate) => {
      let car = carAt(TANK_OUT);
      let raw = still(car);
      let view = beforeGarage(raw, car);
      for (let turn = 0; Math.abs(turn) < Math.PI; turn += rate * STEP) {
        car = carAt(TANK_OUT, 0, turn);
        raw = updateChaseCamera(car, 0, STEP, raw, spec);
        const next = beforeGarage(raw, car);
        expect(apart(next.position, view.position)).toBeLessThan(0.5);
        expect(apart(next.lookAt, view.lookAt)).toBeLessThan(0.3);
        expect(seesTank(next, car), `turned ${turn}`).toBe(true);
        view = next;
      }
      expect(view).toBe(raw);
    },
  );

  it("stays out of the house while the tank rolls back to the door", () => {
    // From here on the tank is in the doorway.
    const doorway = FRONT + tank.length / 2;
    for (let along = TANK_OUT; along >= doorway; along -= 0.05) {
      const view = beforeGarage(still(carAt(along)), carAt(along));
      expect(eyeOf(view).along, `${along}`).toBeGreaterThanOrEqual(CLEAR);
      expect(lampIsAway(view)).toBe(true);
    }
  });

  it("goes back to the usual view when the tank rolls back into the garage", () => {
    let raw = still(carAt(TANK_OUT));
    let view = beforeGarage(raw, carAt(TANK_OUT));
    for (let along = TANK_OUT; along > 0; along -= 0.02) {
      const car = carAt(along);
      raw = still(car);
      const next = beforeGarage(raw, car);
      expect(apart(next.position, view.position)).toBeLessThan(0.2);
      view = next;
    }
    expect(view).toBe(raw);
  });

  it("changes nothing at any other place", () => {
    const places = [
      // In the house, behind it, beside it, on the street, and before the house with the bow to it.
      ...[carAt(0), carAt(-12), carAt(3, 9), carAt(3, -9), carAt(-2, 5, 1), carAt(30)],
      ...[carAt(TANK_OUT, 0, Math.PI), carAt(TANK_OUT, 0, Math.PI / 2), carAt(24, 0, Math.PI / 2)],
      ...[carAt(TANK_OUT, 20), carAt(500, 300)],
    ];
    for (const car of places) {
      const raw = still(car);
      expect(beforeGarage(raw, car)).toBe(raw);
    }
  });
});
