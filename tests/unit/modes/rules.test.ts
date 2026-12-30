// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import { ACTION_IDS, SEATS } from "../../../src/game/actionTable";
import { createMode, FREE_ROAM } from "../../../src/modes/rules";
import { CITY_RACE_RULES } from "../../../src/modes/cityRace/rules";

it("REQ-104 the mode of now is one object, so who holds it follows a change", () => {
  const mode = createMode();
  const { rules } = mode;
  expect([rules, mode.paused]).toEqual([FREE_ROAM, false]);
  mode.enter(CITY_RACE_RULES);
  expect(rules).toEqual(CITY_RACE_RULES);
  expect(FREE_ROAM.police).toBe(true);
});

it("REQ-100, REQ-104 the world stands still while the police ask, and in a pause", () => {
  let asks = false;
  const mode = createMode(() => asks);
  expect(mode.still).toBe(false);
  mode.paused = true;
  expect(mode.still).toBe(true);
  mode.paused = false;
  asks = true;
  expect(mode.still).toBe(true);
  expect(createMode().still).toBe(false);
});

it("REQ-104 one player in the open city may do everything", () => {
  const { seats, actions, chase, ...rest } = FREE_ROAM;
  expect(rest).toEqual({
    ...{ repair: true, newCarAfterWreck: true, question: true, boostInVehicle: false },
    ...{ clearsCars: true, races: true, police: true },
  });
  // The camera is that of the vehicle.
  expect(chase(redHatchback)).toBe(redHatchback);
  expect([...seats]).toEqual(SEATS);
  expect([...actions]).toEqual(ACTION_IDS);
});
