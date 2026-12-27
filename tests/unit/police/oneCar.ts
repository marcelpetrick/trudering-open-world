// SPDX-License-Identifier: GPL-3.0-or-later
import type { PoliceDriver } from "../../../src/police/drive";
import type { Squad } from "../../../src/police/squad";

/** A squad of a single car, for the tests of the rules that do not depend on the number of cars. */
export const oneCar = (
  driver: Pick<PoliceDriver, "step">,
): Pick<Squad, "step" | "begin" | "leave" | "beaten"> => ({
  step: (phase, view) => [driver.step(phase, view)],
  begin: () => undefined,
  leave: () => undefined,
  beaten: false,
});
