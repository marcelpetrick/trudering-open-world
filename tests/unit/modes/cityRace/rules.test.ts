// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-104: what the city race allows. A new vehicle, seat or action has to be decided here.
import { expect, it } from "vitest";
import { redHatchback, VEHICLES } from "../../../../src/car/spec";
import { ACTION_IDS, SEATS } from "../../../../src/game/actionTable";
import { CITY_RACE_RULES } from "../../../../src/modes/cityRace/rules";

it("has no repair, no new car after a wreck and no question of the police", () => {
  const { repair, newCarAfterWreck, question } = CITY_RACE_RULES;
  expect([repair, newCarAfterWreck, question]).toEqual([false, false, false]);
});

it("has the police (REQ-104) but no other race, and nobody's vehicle goes away", () => {
  const { police, races, clearsCars } = CITY_RACE_RULES;
  expect([police, races, clearsCars]).toEqual([true, false, false]);
});

it("keeps the sky and the arrow in half a picture: the camera is farther away and looks higher", () => {
  const { maxSpeed, camera } = CITY_RACE_RULES.chase(redHatchback);
  const { distance, height, target, rate } = redHatchback.camera;
  expect([maxSpeed, camera.rate]).toEqual([redHatchback.maxSpeed, rate]);
  expect(camera.distance).toBeGreaterThan(distance);
  expect(camera.height).toBeLessThan(height);
  expect(camera.target).toBeGreaterThan(target);
});

it("keeps the charge of the boost in the vehicle (design, section 11, correction 3)", () => {
  expect(CITY_RACE_RULES.boostInVehicle).toBe(true);
});

it("is run on foot and in every vehicle, and nowhere else", () => {
  const { seats } = CITY_RACE_RULES;
  expect([...seats].sort()).toEqual(["walk", ...VEHICLES.map(({ id }) => id)].sort());
  expect(SEATS.filter((seat) => !seats.has(seat))).toEqual(["pogo", "chute", "inside", "fly"]);
});

it("has the keys that the owner lists, and no others", () => {
  const { actions } = CITY_RACE_RULES;
  expect(ACTION_IDS.filter((id) => actions.has(id))).toEqual([
    ...["move", "turn", "run", "boost", "handbrake", "fire", "enter", "use", "sound"],
  ]);
});
