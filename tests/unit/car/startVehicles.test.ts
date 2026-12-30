// SPDX-License-Identifier: GPL-3.0-or-later
// REQ-073: the start code has the model of the red car only; the others come from lateVehicles.ts.
import { expect, it } from "vitest";
import { redHatchback } from "../../../src/car/spec";
import { buildStartVehicle, START_VEHICLES } from "../../../src/car/startVehicles";
import { allSteps } from "../../../src/car/vehicleModel";

it("builds the red car", () => {
  expect(START_VEHICLES).toEqual(["hatchback"]);
  expect(allSteps(buildStartVehicle("hatchback")).spec).toBe(redHatchback);
});

it.each(["buggy", "tank", "bus", "bicycle"] as const)("has no %s, and says so", (id) => {
  expect(() => buildStartVehicle(id)).toThrow(`The vehicle "${id}" has not loaded`);
});
