// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: the other player is solid: their vehicle always, their figure when they are on foot.
import { expect, it } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import { othersOf } from "../../../src/game/others";
import { RADIUS } from "../../../src/game/walker";
import { DRIVING, flatPerson } from "../players/people";

it("names the vehicle of the other one, and their figure only on foot", () => {
  const [me, other] = [flatPerson(0).person, flatPerson(1).person];
  other.play.session = {
    ...other.play.session,
    car: { ...other.play.car, x: 7, z: 9, heading: 1, speed: 3 },
  };
  const vehicle = {
    ...{ x: 7, z: 9, heading: 1, speed: 3 },
    ...{ halfLength: redHatchback.length / 2, halfWidth: redHatchback.width / 2 },
  };
  const figure = { x: 20, z: 5, heading: 0, speed: 0, halfLength: RADIUS, halfWidth: RADIUS };
  expect(othersOf([me, other], me)).toEqual([vehicle, figure]);
  other.play.mode = DRIVING;
  expect(othersOf([me, other], me)).toEqual([vehicle]);
  expect(othersOf([me], me)).toEqual([]);
});
