// SPDX-License-Identifier: GPL-3.0-or-later
import type { PoliceDriver } from "../../../src/police/drive";
import type { ChaseSquad } from "../../../src/police/patrol";

/** A squad of a single car, for the tests of the rules that do not depend on the number of cars. */
export const oneCar = (driver: Pick<PoliceDriver, "step">): ChaseSquad => ({
  step: (phase, view) => [driver.step(phase, view)],
  begin: () => undefined,
  leave: () => undefined,
  stall: () => undefined,
  wanted: 1,
});
